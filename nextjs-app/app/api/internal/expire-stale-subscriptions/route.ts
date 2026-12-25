import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import {
  stripeAdapter,
  mercadoPagoAdapter,
  pagarmeAdapter,
  asaasAdapter,
  GatewayAdapter,
  GatewayName,
} from '@/lib/gateways'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'

// Quantos dias para trás a rotina ainda confere compras que nunca foram ativadas.
const DIAS_CONFERENCIA = 7

// BUG CORRIGIDO (validação do zero, rodada 6): a função SQL
// expire_stale_pending_subscriptions() (supabase/migrations/
// 20260826130000_correcoes_revisao_fixes_4a_rodada.sql, rodando via pg_cron
// a cada 5 minutos) só faz UPDATE subscriptions SET status='expired' pra
// linhas 'pending' com mais de 15 minutos — nunca cancela nada de verdade no
// gateway. Se o pending na verdade virou uma assinatura recorrente real (ex.:
// Stripe processou o pagamento mas o webhook de confirmação nunca chegou —
// achado relacionado: todos os 4 secrets de webhook estão vazios em
// produção), o cliente continua sendo cobrado pra sempre mesmo com a linha
// local marcada como "expired"; e se ele tentar de novo, /api/checkout pode
// criar uma SEGUNDA assinatura real em paralelo sem cancelar a primeira.
//
// Uma função SQL/plpgsql rodando via pg_cron não consegue chamar os SDKs de
// gateway (código TypeScript) diretamente. Esta rota faz a parte que
// realmente precisa rodar em Node: busca as 'pending' velhas, cancela de
// verdade no gateway certo quando existir um gateway_subscription_id, e só
// depois marca como 'expired' localmente. A função SQL original continua
// rodando como está (ver comentário lá) — ela já cumpre o propósito
// original dela (impedir que a conta fique travada pra sempre tentando
// assinar de novo), e serve de rede de segurança caso esta rota deixe de
// rodar por qualquer motivo. Esta rota é o mecanismo REAL de limpeza;
// precisa ser agendada externamente (Vercel Cron — ver vercel.json na raiz
// do projeto) apontando pra cá.
//
// Autenticação: Vercel Cron manda 'Authorization: Bearer <CRON_SECRET>'
// quando CRON_SECRET está configurado nas variáveis de ambiente do projeto
// (padrão documentado da Vercel). Fail-closed: sem CRON_SECRET configurado,
// a rota rejeita TODA chamada — isso cancela assinaturas de verdade em
// gateways de pagamento, não pode ficar aberta por engano.
//
// Vercel Cron Jobs disparam via GET (não POST) — ver vercel.json.
//
// 2026-12-25: esta rota cancelava sem perguntar ao gateway se a cobrança já tinha
// sido paga -- webhook perdido = cliente que pagou perdia a assinatura. E, como
// ela roda 1x por dia e a função SQL expira os 'pending' em 60 min, na prática
// quase nenhuma linha chegava aqui: o cliente seguia cobrado todo mês, sem plano.
// Agora ela confere também as 'expired' recentes que nunca foram ativadas e:
//   pago         -> ativa, pelo mesmo caminho do webhook (sem ciclo em dobro);
//   não pago     -> cancela no gateway, como antes;
//   sem certeza  -> não cancela nada, registra e tenta de novo no dia seguinte.
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[ExpireStaleSubscriptions] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  const authHeader = req.headers.get('authorization')
  // Comparação em tempo constante (auditoria de segurança, 2026-08-30) — mesma
  // função já usada pra assinatura de webhook de pagamento (lib/gateways/
  // signature.ts), reaproveitada aqui pelo mesmo motivo: `!==` vaza quantos
  // bytes iniciais do segredo o chamador acertou pelo tempo de resposta.
  if (!assinaturaConfere(`Bearer ${cronSecret}`, authHeader)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const settings = await getSettings(supabase)

  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  const inicioConferencia = new Date(Date.now() - DIAS_CONFERENCIA * 86400000).toISOString()
  const colunas = 'id, gateway, gateway_subscription_id, status'
  const [pendentes, expiradas] = await Promise.all([
    supabase.from('subscriptions').select(colunas).eq('status', 'pending').lt('created_at', fifteenMinAgo),
    supabase.from('subscriptions').select(colunas).eq('status', 'expired')
      .is('current_period_end', null)
      .not('gateway_subscription_id', 'is', null)
      .gt('created_at', inicioConferencia),
  ])
  const fetchErr = pendentes.error || expiradas.error
  const staleRows = [...(pendentes.data || []), ...(expiradas.data || [])]

  if (fetchErr) {
    console.error('[ExpireStaleSubscriptions] Falha ao buscar assinaturas pendentes:', fetchErr.message)
    return NextResponse.json({ error: 'Falha ao buscar assinaturas pendentes.' }, { status: 500 })
  }

  const results: Array<{ id: string; gatewayCancelled: boolean; ativada?: boolean; error?: string }> = []

  const montarAdapter = (nome: GatewayName): GatewayAdapter | null => {
    switch (nome) {
      case 'stripe': return settings['stripe_secret_key'] ? stripeAdapter(settings['stripe_secret_key']) : null
      case 'mercadopago': return settings['mp_access_token'] ? mercadoPagoAdapter(settings['mp_access_token']) : null
      case 'pagarme': return settings['pagarme_api_key'] ? pagarmeAdapter(settings['pagarme_api_key']) : null
      case 'asaas': return settings['asaas_api_key'] ? asaasAdapter(settings['asaas_api_key'], (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox') : null
      default: return null
    }
  }

  for (const sub of staleRows) {
    const gatewayName = sub.gateway as GatewayName
    const adapter = sub.gateway_subscription_id ? montarAdapter(gatewayName) : null

    // Antes de cancelar qualquer coisa: o cliente pagou?
    if (sub.gateway_subscription_id) {
      let duvida: string | null = null
      if (!adapter) {
        duvida = `Gateway '${gatewayName}' sem credenciais configuradas`
      } else {
        try {
          const r = await adapter.consultarPagamento(sub.gateway_subscription_id)
          if (r.situacao === 'pago') {
            const resposta = await aplicarEventoPagamento({
              supabase, gateway: gatewayName, adapter,
              event: { type: 'subscription.activated', eventId: '', paymentId: r.paymentId, gatewaySubscriptionId: sub.gateway_subscription_id, raw: null },
            })
            const corpo = await resposta.json().catch(() => ({}))
            const ativada = resposta.ok && !corpo.ignored
            if (ativada) {
              console.warn(`[ExpireStaleSubscriptions] ${sub.id}: pagamento confirmado no gateway sem webhook -- plano ativado.`)
              await logWebhookFailure(supabase, gatewayName, 'subscription.activated', 'activated_by_reconciliation', { subscriptionId: sub.id })
            }
            results.push({ id: sub.id, gatewayCancelled: false, ativada, ...(resposta.ok ? {} : { error: 'Falha ao ativar assinatura paga.' }) })
            continue
          }
          if (r.situacao === 'desconhecido') duvida = r.motivo
        } catch (err: any) {
          duvida = err?.message || String(err)
        }
      }
      if (duvida) {
        console.warn(`[ExpireStaleSubscriptions] ${sub.id}: não deu para confirmar se foi paga (${duvida}) -- nada cancelado.`)
        await logWebhookFailure(supabase, gatewayName, undefined, 'payment_status_unknown', { subscriptionId: sub.id })
        results.push({ id: sub.id, gatewayCancelled: false, error: duvida })
        continue
      }
    }

    // BUG CORRIGIDO (retomada da verificação independente, 2ª rodada de
    // revisão adversarial): sem uma reivindicação atômica aqui, um webhook
    // de ativação podia commitar depois do SELECT acima mas antes deste
    // ponto do loop — a assinatura já estaria 'active' de verdade no banco,
    // mas esta rota cancelava ela mesmo assim no gateway (a condição
    // .eq('status','pending') só protegia a ESCRITA local final, não a
    // CHAMADA ao gateway, que já tinha disparado incondicionalmente).
    // Reproduzido ao vivo: com uma corrida forçada, o código antigo chamava
    // adapter.cancelSubscription() de verdade contra o gateway numa
    // assinatura que o banco já mostrava 'active'. Agora a reivindicação é o
    // próprio UPDATE final, feito ANTES do gateway: se 0 linhas forem
    // afetadas, a linha não está mais 'pending' (provável ativação
    // concorrente) e pulamos sem cancelar nada.
    const { data: claimedRows, error: claimErr } = await supabase
      .from('subscriptions')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', sub.id)
      .eq('status', sub.status)
      .is('current_period_end', null)
      .select('id')

    if (claimErr) {
      console.error(`[ExpireStaleSubscriptions] Falha ao reivindicar ${sub.id}:`, claimErr.message)
      results.push({ id: sub.id, gatewayCancelled: false, error: claimErr.message })
      continue
    }
    if (!claimedRows || claimedRows.length === 0) {
      console.info(`[ExpireStaleSubscriptions] ${sub.id} não está mais 'pending' — pulando (provável ativação concorrente).`)
      continue
    }

    let gatewayCancelled = false
    let errorMsg: string | undefined

    if (sub.gateway_subscription_id) {
      try {
        if (adapter) {
          await adapter.cancelSubscription(sub.gateway_subscription_id)
          gatewayCancelled = true
        }
      } catch (err: any) {
        errorMsg = err.message
        console.error(`[ExpireStaleSubscriptions] Falha ao cancelar ${sub.id} no gateway ${gatewayName}:`, err.message)
      }
    } else {
      // Nunca chegou a existir de verdade no gateway (ex.: caiu antes da
      // chamada de criação) — nada a cancelar remotamente.
      gatewayCancelled = true
    }

    // A linha já foi marcada 'expired' pela reivindicação atômica acima,
    // antes da chamada ao gateway — uma falha ali fica registrada em
    // errorMsg pra acompanhamento manual, mas não deve deixar a conta
    // travada pra sempre (mesmo propósito original da função SQL).
    results.push({ id: sub.id, gatewayCancelled, error: errorMsg })
  }

  return NextResponse.json({ processed: results.length, results })
}
