import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import {
  stripeAdapter,
  mercadoPagoAdapter,
  pagarmeAdapter,
  asaasAdapter,
  GatewayAdapter,
  GatewayName,
} from '@/lib/gateways'
import { idNaOperadora, precisaProcurar } from '@/lib/gateways/id-na-operadora'
import { cancelarPendente } from '@/lib/contas/cancelar-pendente'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'

// BUG CRÍTICO CORRIGIDO (teste completo do site, 2026-08-24): o botão
// "Cancelar" de app/(admin)/admin/assinaturas/page.tsx fazia só
// `subscriptions.update({status: 'canceled'})` direto do cliente — nunca
// cancelava de verdade no gateway (continuaria cobrando/renovando lá) nem
// tocava profiles/user_secrets, então o usuário mantinha o plano pago ativo
// indefinidamente mesmo com a assinatura "cancelada" no admin. Esta rota
// espelha a lógica real de /api/subscriptions/cancel (usada pelo próprio
// usuário), só que autenticada como admin e agindo sobre a assinatura de
// QUALQUER usuário. Chamar o gateway exige a secret key — por isso não dá
// para fazer isso direto do cliente, só de uma rota de servidor.
async function exigirAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }), supabase: null }

  const { data: caller } = await supabase
    .from('user_secrets')
    .select('is_admin')
    .eq('id', user.id)
    .single()

  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) {
    return { erro: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }), supabase: null }
  }
  return { erro: null, supabase }
}

export async function POST(request: Request) {
  try {
    // BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/
    // RLS, 2026-09-24): ver comentário em lib/seguranca/csrf-origin.ts — rota que
    // cancela a assinatura de QUALQUER usuário chamando o gateway real.
    if (isForbiddenOrigin(request)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { erro, supabase } = await exigirAdmin()
    if (erro) return erro

    const { subscriptionId } = await request.json()
    if (!subscriptionId) {
      return NextResponse.json({ error: 'subscriptionId é obrigatório' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: lida, error: subError } = await admin
      .from('subscriptions')
      .select('id, user_id, gateway, gateway_subscription_id, status, price, created_at')
      .eq('id', subscriptionId)
      .maybeSingle()

    if (subError) return NextResponse.json({ error: subError.message }, { status: 500 })
    if (!lida) return NextResponse.json({ error: 'Assinatura não encontrada' }, { status: 404 })
    let sub = lida

    if (sub.status === 'cancelled') {
      return NextResponse.json({ success: true, message: 'Assinatura já estava cancelada.' })
    }

    // Cancela de verdade no gateway antes de mexer no nosso banco — se isso
    // falhar, a ação inteira falha (melhor um admin ver o erro e tentar de
    // novo do que achar que cancelou enquanto o gateway continua cobrando).
    let idCancelado: string | null = sub.gateway_subscription_id
    if (sub.gateway_subscription_id || precisaProcurar(sub)) {
      const settings = await getSettings(admin)
      let adapter: GatewayAdapter
      const gatewayName = sub.gateway as GatewayName
      switch (gatewayName) {
        case 'stripe':
          if (!settings['stripe_secret_key']) return NextResponse.json({ error: 'Stripe não configurado.' }, { status: 503 })
          adapter = stripeAdapter(settings['stripe_secret_key'])
          break
        case 'mercadopago':
          if (!settings['mp_access_token']) return NextResponse.json({ error: 'Mercado Pago não configurado.' }, { status: 503 })
          adapter = mercadoPagoAdapter(settings['mp_access_token'])
          break
        case 'pagarme':
          if (!settings['pagarme_api_key']) return NextResponse.json({ error: 'Pagar.me não configurado.' }, { status: 503 })
          adapter = pagarmeAdapter(settings['pagarme_api_key'])
          break
        case 'asaas':
          if (!settings['asaas_api_key']) return NextResponse.json({ error: 'Asaas não configurado.' }, { status: 503 })
          adapter = asaasAdapter(settings['asaas_api_key'], (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox')
          break
        default:
          return NextResponse.json({ error: `Gateway '${gatewayName}' não suportado.` }, { status: 400 })
      }
      try {
        if (sub.status === 'pending') {
          const paga = await cancelarPendente(admin, adapter, sub)
          if (!paga) {
            if (supabase) await logAdminAction(supabase, 'subscription_cancel', 'subscription', sub.id, { userId: sub.user_id, gateway: sub.gateway })
            return NextResponse.json({ success: true })
          }
          sub = paga
        }
        idCancelado = await idNaOperadora(adapter, sub)
        if (idCancelado) await adapter.cancelSubscription(idCancelado)
      } catch (gatewayErr) {
        // BUG CORRIGIDO (validação do zero, rodada 6): mesma classe de bug já
        // corrigida em /api/subscriptions/cancel — o erro cru do gateway (ex.:
        // request_log_url e account id da Stripe) vazava pro admin via o
        // catch externo desta função, que devolve err.message direto.
        console.error('[Admin Cancel Subscription] Gateway error:', (gatewayErr as Error).message)
        return NextResponse.json({ error: 'Não foi possível cancelar a assinatura no momento. Tente novamente ou contate o suporte.' }, { status: 502 })
      }
    }

    // BUG CORRIGIDO (validação do zero, rodada 6): mesma race TOCTOU do
    // /api/subscriptions/cancel — condiciona o UPDATE ao status ainda ser o
    // mesmo lido no SELECT do topo, fechando a janela de corrida com uma
    // troca de plano concorrente em app/api/checkout/route.ts.
    const now = new Date().toISOString()
    const { data: cancelResult, error: cancelError } = await admin
      .from('subscriptions')
      .update({
        status: 'cancelled',
        gateway_subscription_id: idCancelado,
        cancel_at_period_end: true,
        // BUG MÉDIO CORRIGIDO (revisão adversarial, 27/set/2026): mesmo fix
        // de /api/subscriptions/cancel -- sem isto, reativar esta assinatura
        // herdaria um promo_first_cycle_pending/promo_full_price obsoletos.
        promo_first_cycle_pending: false,
        promo_full_price: null,
        updated_at: now,
      })
      .eq('id', sub.id)
      .eq('status', sub.status)
      .select('id')

    // BUG CORRIGIDO (revisão de 2026-12-24): `error` era descartado. Uma falha
    // real do UPDATE (coluna ausente, banco fora) caía no ramo abaixo, tratada
    // como "outra requisição já mudou o status", e a rota respondia sucesso:
    // cobrança já cancelada no gateway, assinatura local ainda ativa, e o
    // admin vendo "Assinatura cancelada".
    if (cancelError) {
      console.error(`[Admin Cancel Subscription] Assinatura ${sub.id}: falha ao gravar o cancelamento local:`, cancelError.message)
      return NextResponse.json(
        { error: 'A cobrança foi cancelada no gateway, mas não foi possível atualizar a assinatura aqui. Tente de novo em instantes.' },
        { status: 500 },
      )
    }

    if (!cancelResult || cancelResult.length === 0) {
      // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): a
      // guarda detectava a corrida (0 linhas afetadas) mas o código seguia
      // escrevendo profiles.subscription_status='cancelled' incondicionalmente
      // de qualquer jeito — detectar sem impedir a escrita seguinte não
      // protegia nada. Mesma correção de /api/subscriptions/cancel.
      //
      // BUG CORRIGIDO (aplicação de todos os achados de baixa prioridade
      // pendentes): esta mensagem de log dizia "já cancelada no gateway"
      // incondicionalmente, mas a chamada ao gateway só acontece acima
      // quando `sub.gateway_subscription_id` existe (linha ~67) — uma
      // assinatura sem gateway (ex.: cupom de 100%) nunca teve gateway
      // nenhum pra cancelar, então afirmar isso é enganoso pra quem lê o
      // log tentando diagnosticar o que realmente aconteceu.
      const contextoGateway = sub.gateway_subscription_id
        ? 'já cancelada no gateway'
        : 'sem gateway associado (nada a cancelar remotamente)'
      console.error(`[Admin Cancel Subscription] Assinatura ${sub.id} (${contextoGateway}), mas o status local mudou entre a leitura e a escrita (esperado '${sub.status}') — revisão manual necessária, profiles NÃO sobrescrito.`)
      return NextResponse.json({ success: true })
    }

    // Não derruba o plano na hora — o usuário já pagou o período corrente.
    // enforce_plan_expiration() (chamada em app/(public)/painel/page.tsx)
    // faz o downgrade de verdade quando plan_expires_at vencer, mesma lógica
    // já usada em /api/subscriptions/cancel.
    // O cliente pode ter outra assinatura valendo (a cancelada era a antiga): o perfil segue o plano em uso.
    const { data: outra, error: outraErr } = await admin.from('subscriptions').select('id')
      .eq('user_id', sub.user_id).neq('id', sub.id).in('status', ['active', 'past_due']).limit(1).maybeSingle()
    if (!outra && !outraErr) await admin.from('profiles').update({ subscription_status: 'cancelled' }).eq('id', sub.user_id)

    // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
    // ver lib/seguranca/admin-audit.ts — nenhuma ação admin registrava quem fez o quê.
    if (supabase) await logAdminAction(supabase, 'subscription_cancel', 'subscription', sub.id, { userId: sub.user_id, gateway: sub.gateway })

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[Admin Cancel Subscription] Error:', err)
    return NextResponse.json({ error: (err as Error).message || 'Erro ao cancelar assinatura.' }, { status: 500 })
  }
}
