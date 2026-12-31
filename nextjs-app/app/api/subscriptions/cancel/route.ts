import { NextResponse } from 'next/server'
import { avisarCliente } from '@/lib/emails/subscription-emails'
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
import { travarCobranca } from '@/lib/gateways/trava-de-cobranca'
import { cancelarPendente } from '@/lib/contas/cancelar-pendente'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { DIAS_CANCELAR_VENCIDA } from '@/lib/contas/assinatura-vencida'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'

// Toda resposta desta rota (erro/sucesso) era hardcoded, a maioria em português e algumas em inglês —
// nunca lia tc_lang. BillingTab.tsx e PricingClientUI.tsx exibem data.message/data.error direto num
// alert/toast, então o texto cru sempre aparecia pro usuário final. Mesmo padrão já aplicado em
// checkout/*.
const ERRORS = {
  pt: {
    missingAuth: 'Cabeçalho de autorização ausente.',
    unauthorized: 'Não autorizado.',
    tooManyAttempts: 'Muitas tentativas. Aguarde um momento.',
    fetchSubError: 'Erro ao buscar assinatura.',
    emAndamento: 'Já há uma operação em andamento no seu plano. Aguarde um minuto, confira o seu painel e tente de novo.',
    noActiveSub: 'Nenhuma assinatura ativa encontrada.',
    stripeNotConfigured: 'Stripe não configurado.',
    mpNotConfigured: 'Mercado Pago não configurado.',
    pagarmeNotConfigured: 'Pagar.me não configurado.',
    asaasNotConfigured: 'Asaas não configurado.',
    gatewayNotSupported: (gatewayName: string) => `Gateway '${gatewayName}' não suportado.`,
    cancelFailed: 'Não foi possível cancelar a assinatura no momento. Tente novamente ou contate o suporte.',
    cancelSuccess: 'Assinatura cancelada com sucesso.',
    internal: 'Erro ao cancelar assinatura.',
  },
  es: {
    missingAuth: 'Falta el encabezado de autorización.',
    unauthorized: 'No autorizado.',
    tooManyAttempts: 'Demasiados intentos. Espera un momento.',
    fetchSubError: 'Error al buscar la suscripción.',
    emAndamento: 'Ya hay una operación en curso en tu plan. Espera un minuto, revisa tu panel e inténtalo de nuevo.',
    noActiveSub: 'No se encontró ninguna suscripción activa.',
    stripeNotConfigured: 'Stripe no está configurado.',
    mpNotConfigured: 'Mercado Pago no está configurado.',
    pagarmeNotConfigured: 'Pagar.me no está configurado.',
    asaasNotConfigured: 'Asaas no está configurado.',
    gatewayNotSupported: (gatewayName: string) => `Gateway '${gatewayName}' no compatible.`,
    cancelFailed: 'No se pudo cancelar la suscripción en este momento. Inténtalo de nuevo o contacta al soporte.',
    cancelSuccess: 'Suscripción cancelada con éxito.',
    internal: 'Error al cancelar la suscripción.',
  },
} as const

/**
 * POST /api/subscriptions/cancel
 *
 * Cancels the user active subscription at the gateway and marks it cancelled locally.
 * Auth: Bearer token in Authorization header.
 */
export async function POST(req: Request) {
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  let soltarTrava: (() => Promise<void>) | null = null
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return NextResponse.json({ error: tx.missingAuth }, { status: 401 })
    }
    const token = authHeader.replace('Bearer ', '')

    const supabase = createAdminClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) {
      return NextResponse.json({ error: tx.unauthorized }, { status: 401 })
    }

    // Esta rota não tinha rate limit, diferente dos demais irmãos de checkout/subscriptions.
    const permitido = await dentroDoLimiteFallback({
      bucket: `subscriptions_cancel_${user.id}`,
      limit: 10,
      logPrefix: 'subscriptions-cancel',
    })
    if (!permitido) {
      return NextResponse.json({ error: tx.tooManyAttempts }, { status: 429 })
    }

    soltarTrava = await travarCobranca(supabase, user.id)
    if (!soltarTrava) return NextResponse.json({ error: tx.emAndamento }, { status: 409 })

    // Incluir 'pending' puro (sem checar gateway_subscription_id) tinha um bug MAIS GRAVE do que o que
    // resolvia — reproduzido ao vivo. Todo checkout em voo grava um LOCK FANTASMA nesta mesma tabela
    // (app/api/checkout/route.ts, status:'pending', gateway_subscription_id null, created_at=agora —
    // ver comentário lá). Uma assinatura 'pending' só é elegível aqui se JÁ tiver
    // gateway_subscription_id — ou seja, se realmente chegou a existir no gateway e só está esperando
    // o webhook de confirmação, não se é um lock ainda em voo ou órfão de um checkout que nunca
    // completou.
    //
    // BUG CORRIGIDO #2 (2ª rodada de revisão adversarial, achado
    // independente confirmado): mesmo excluindo o lock fantasma, uma única
    // query com `ORDER BY created_at DESC LIMIT 1` ainda tinha prioridade
    // errada — durante a janela de troca de plano nativa (cancelar-e-recriar,
    // app/api/checkout/route.ts), existe um estado transitório real de uma
    // linha 'pending' COM gateway_subscription_id (já criada no gateway, mas
    // ainda não confirmada pelo webhook) que é MAIS RECENTE que a assinatura
    // 'active' de verdade. Isso fazia o cancelamento escolher a linha
    // transitória em vez da assinatura ativa. A prioridade correta é por
    // classe de status (active/past_due sempre vence), não por recência —
    // por isso duas buscas sequenciais em vez de uma só com .or()+.order().
    let sub: { id: string; gateway: string; gateway_subscription_id: string | null; status: string; billing_cycle: string; plan: string; user_id: string; current_period_end: string | null; price: number | null; created_at: string } | null = null
    {
      const { data: ativa, error: ativaError } = await supabase
        .from('subscriptions')
        .select('id, user_id, gateway, gateway_subscription_id, status, billing_cycle, plan, current_period_end, price, created_at')
        .eq('user_id', user.id)
        .in('status', ['active', 'past_due'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (ativaError) {
        console.error('[Cancel Subscription] Failed to fetch subscription:', ativaError.message)
        return NextResponse.json({ error: tx.fetchSubError }, { status: 500 })
      }

      if (ativa) {
        sub = ativa
      } else {
        const { data: pendente, error: pendenteError } = await supabase
          .from('subscriptions')
          .select('id, user_id, gateway, gateway_subscription_id, status, billing_cycle, plan, current_period_end, price, created_at')
          .eq('user_id', user.id)
          .eq('status', 'pending')
          .not('gateway_subscription_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (pendenteError) {
          console.error('[Cancel Subscription] Failed to fetch subscription:', pendenteError.message)
          return NextResponse.json({ error: tx.fetchSubError }, { status: 500 })
        }
        sub = pendente
        // Plano vencido sem ter sido cancelado: o gateway ainda pode cobrar, e o
        // cliente precisa conseguir parar (mesma regra do botão em BillingTab).
        if (!sub) {
          const { data: vencida, error: vencidaError } = await supabase
            .from('subscriptions')
            .select('id, user_id, gateway, gateway_subscription_id, status, billing_cycle, plan, current_period_end, price, created_at')
            .eq('user_id', user.id)
            .eq('status', 'expired')
            .not('cancel_at_period_end', 'is', true)
            .not('gateway_subscription_id', 'is', null)
            .gt('current_period_end', new Date(Date.now() - DIAS_CANCELAR_VENCIDA * 86400000).toISOString())
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (vencidaError) {
            console.error('[Cancel Subscription] Failed to fetch subscription:', vencidaError.message)
            return NextResponse.json({ error: tx.fetchSubError }, { status: 500 })
          }
          sub = vencida
        }
      }
    }

    if (!sub) {
      return NextResponse.json({ error: tx.noActiveSub }, { status: 404 })
    }

    // Assinaturas criadas via cupom de 100% de desconto nunca têm gateway_subscription_id (não existe
    // cobrança nenhuma pra cancelar num gateway) — isso bloqueava o autocancelamento delas pra sempre
    // com "Contate o suporte". Sem gateway associado, o cancelamento é só local — pula direto pro
    // UPDATE abaixo.
    let idCancelado = sub.gateway_subscription_id
    if (sub.gateway_subscription_id || precisaProcurar(sub)) {
      const settings = await getSettings(supabase)
      let adapter: GatewayAdapter

      const gatewayName = sub.gateway as GatewayName
      switch (gatewayName) {
        case 'stripe':
          if (!settings['stripe_secret_key']) return NextResponse.json({ error: tx.stripeNotConfigured }, { status: 503 })
          adapter = stripeAdapter(settings['stripe_secret_key'])
          break
        case 'mercadopago':
          if (!settings['mp_access_token']) return NextResponse.json({ error: tx.mpNotConfigured }, { status: 503 })
          adapter = mercadoPagoAdapter(settings['mp_access_token'])
          break
        case 'pagarme':
          if (!settings['pagarme_api_key']) return NextResponse.json({ error: tx.pagarmeNotConfigured }, { status: 503 })
          adapter = pagarmeAdapter(settings['pagarme_api_key'])
          break
        case 'asaas':
          if (!settings['asaas_api_key']) return NextResponse.json({ error: tx.asaasNotConfigured }, { status: 503 })
          adapter = asaasAdapter(settings['asaas_api_key'], (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox')
          break
        default:
          return NextResponse.json({ error: tx.gatewayNotSupported(gatewayName) }, { status: 400 })
      }

      try {
        if (sub.status === 'pending') {
          const paga = await cancelarPendente(supabase, adapter, sub)
          if (!paga) return NextResponse.json({ success: true, message: tx.cancelSuccess })
          sub = paga
        }
        idCancelado = await idNaOperadora(adapter, sub)
        if (idCancelado) await adapter.cancelSubscription(idCancelado)
      } catch (gatewayErr) {
        // O corpo cru do erro do gateway (ex.: request_log_url e account id da Stripe) vazava pro
        // cliente via o catch externo — mesma classe já corrigida em checkout/route.ts, replicada
        // aqui.
        console.error('[Cancel Subscription] Gateway error:', (gatewayErr as Error).message)
        return NextResponse.json({ error: tx.cancelFailed }, { status: 502 })
      }
    }

    // --- Update local DB --- O UPDATE não checava se o status ainda era o mesmo lido no SELECT do
    // topo — uma troca de plano concorrente (app/api/checkout/route.ts) podia ter mudado a linha nesse
    // meio-tempo. Condicionar com .eq('status', sub.status) fecha essa janela TOCTOU: se zero linhas
    // forem afetadas, o gateway já foi cancelado de verdade (não faz sentido dizer que a operação
    // falhou), mas o estado local pode precisar de revisão manual — loga como erro real.
    const now = new Date().toISOString()
    const gravarCancelamento = () => supabase
      .from('subscriptions')
      .update({
        status: 'cancelled',
        gateway_subscription_id: idCancelado,
        cancel_at_period_end: true,
        // BUG MÉDIO Sem isto, reativar esta assinatura (admin/subscriptions/reactivate) dentro do 1o
        // ciclo promocional herdava promo_first_cycle_pending=true e promo_full_price -- o reajuste
        // automático então tentava cobrar o preço cheio de uma assinatura que o cliente nunca soube
        // que estava "pendente", num momento arbitrário no futuro.
        promo_first_cycle_pending: false,
        promo_full_price: null,
        updated_at: now,
      })
      .eq('id', sub.id)
      .eq('status', sub.status)
      .select('id')
    let { data: cancelResult, error: cancelErr } = await gravarCancelamento()
    if (cancelErr) ({ data: cancelResult, error: cancelErr } = await gravarCancelamento())
    // O gateway já parou de cobrar, mas aqui o plano seguiria "ativo". Repetir é
    // seguro: cancelar de novo no gateway é tratado como sucesso.
    if (cancelErr) {
      console.error(`[Cancel Subscription] ${sub.id} cancelada no gateway, mas o banco não gravou:`, cancelErr.message)
      await logWebhookFailure(supabase, sub.gateway || 'site', 'subscription.cancelled', 'cancel_not_saved', { subscriptionId: sub.id })
      return NextResponse.json({ error: tx.cancelFailed }, { status: 503 })
    }

    if (!cancelResult || cancelResult.length === 0) {
      // A guarda detectava a corrida (0 linhas afetadas) mas o código seguia escrevendo
      // profiles.subscription_status='cancelled' de qualquer jeito, incondicionalmente, alguns
      // milissegundos depois. Detectar a corrida sem impedir a escrita seguinte não protege nada —
      // agora, se o cancelamento no gateway já aconteceu de verdade mas o UPDATE local não pegou a
      // linha esperada, ainda respondemos sucesso (o gateway já foi cancelado, não tem como dizer
      // "falhou" pro usuário), mas SEM sobrescrever profiles/user_secrets — o estado real da
      // assinatura (o que quer que outra operação concorrente tenha gravado) prevalece, e fica só o
      // log para revisão manual.
      console.error(`[Cancel Subscription] Assinatura ${sub.id} já cancelada no gateway, mas o status local mudou entre a leitura e a escrita (esperado '${sub.status}') — revisão manual necessária, profiles NÃO sobrescrito.`)
      return NextResponse.json({ success: true, message: tx.cancelSuccess })
    }

    // Do NOT downgrade plan to 'free' yet. The user has paid for the current period.
    // The dynamic expiry check will downgrade them when plan_expires_at is reached.
    await supabase.from('profiles').update({ subscription_status: 'cancelled' }).eq('id', user.id)
    if (sub.status !== 'pending') await avisarCliente(supabase, sub, 'cancelada')

    return NextResponse.json({ success: true, message: tx.cancelSuccess })

  } catch (err) {
    console.error('[Cancel Subscription] Error:', err)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  } finally {
    await soltarTrava?.()
  }
}
