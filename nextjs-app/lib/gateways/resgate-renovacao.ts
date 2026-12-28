import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'

export { montarAdapter }

const DIA = 86400000
// Alcança também quem já foi rebaixado (a visita ao /painel rebaixa sem margem).
const DIAS_RESGATE = 10
// A renovação pode ser cobrada pouco antes da virada do período local.
const FOLGA_ANTES = 3 * DIA
// Sem resposta do gateway, o plano fica no máximo este tempo além do vencimento.
const DIAS_NA_DUVIDA = 4
const LOTE_MAX = 200

/** A assinatura já não existe no gateway: fecha aqui também, sem mexer no período pago. */
export async function encerrarLocalmente(supabase: ReturnType<typeof createAdminClient>, id: string) {
  const { error } = await supabase
    .from('subscriptions')
    .update({ status: 'expired', cancel_at_period_end: true, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'past_due')
  if (error) console.error(`[Assinatura encerrada] ${id}: não gravou:`, error.message)
}

/**
 * Renovação PAGA cujo aviso (webhook) nunca chegou (2026-12-25): o plano caía no
 * vencimento e o gateway seguia cobrando todo mês. Antes de rebaixar, pergunta ao
 * gateway; o pagamento encontrado é aplicado pelo MESMO caminho do webhook, e a
 * trava por paymentId impede somar o ciclo duas vezes.
 *
 * Devolve os usuários que NÃO devem ser rebaixados agora por falta de resposta.
 */
export async function resgatarRenovacoes(
  supabase: ReturnType<typeof createAdminClient>,
  settings: Record<string, string>,
): Promise<{ resgatadas: number; emDuvida: number; poupar: Set<string> }> {
  const saida = { resgatadas: 0, emDuvida: 0, poupar: new Set<string>() }
  const agora = Date.now()
  const { data: vencidas, error } = await supabase
    .from('subscriptions')
    .select('id, user_id, gateway, gateway_subscription_id, current_period_end, status')
    .in('status', ['active', 'past_due', 'expired'])
    .not('gateway_subscription_id', 'is', null)
    .lt('current_period_end', new Date(agora).toISOString())
    .gt('current_period_end', new Date(agora - DIAS_RESGATE * DIA).toISOString())
    .order('current_period_end', { ascending: false })
    .limit(LOTE_MAX)
  if (error) throw new Error(`falha ao buscar assinaturas vencidas: ${error.message}`)

  for (const sub of vencidas || []) {
    const gateway = sub.gateway as GatewayName
    const fim = new Date(sub.current_period_end).getTime()
    let duvida: string | null = null
    let renovada = false
    try {
      const adapter = montarAdapter(settings, gateway)
      if (!adapter) throw new Error(`Gateway '${gateway}' sem credenciais configuradas`)
      const r = await adapter.consultarPagamento(sub.gateway_subscription_id)
      if (r.situacao === 'desconhecido') duvida = r.motivo
      if (r.situacao === 'agendada') duvida = 'primeira cobrança ainda não feita pelo gateway'
      if (r.situacao === 'pago' && !r.pagamentos) duvida = 'pagamento sem data confiável'
      if (r.situacao === 'pago') {
        // Só o pagamento DESTA virada: um antigo não renova nada.
        const novo = (r.pagamentos || [])
          .filter(p => new Date(p.em).getTime() >= fim - FOLGA_ANTES)
          .sort((x, y) => new Date(y.em).getTime() - new Date(x.em).getTime())[0]
        if (novo) {
          renovada = true
          const resposta = await aplicarEventoPagamento({
            supabase, gateway, adapter,
            event: { type: 'subscription.activated', eventId: '', paymentId: novo.id, gatewaySubscriptionId: sub.gateway_subscription_id, raw: null },
          })
          const corpo = await resposta.json().catch(() => ({}))
          if (!resposta.ok) duvida = 'falha ao aplicar a renovação paga'
          else if (!corpo.ignored) {
            saida.resgatadas++
            console.warn(`[ResgateRenovacao] ${sub.id}: renovação paga no gateway sem webhook -- plano renovado.`)
            await logWebhookFailure(supabase, gateway, 'subscription.renewed', 'renewed_by_reconciliation', { subscriptionId: sub.id })
          }
        }
      }
      // A operadora desistiu e encerrou, e o aviso se perdeu: sem isto a assinatura
      // seguia "em atraso" por semanas, oferecendo trocar um cartão que não resolve.
      if (sub.status === 'past_due' && !renovada && !duvida && (await adapter.consultarCobranca?.(sub.gateway_subscription_id))?.encerrada) {
        await encerrarLocalmente(supabase, sub.id)
      }
    } catch (err) {
      duvida = err instanceof Error ? err.message : String(err)
    }
    if (duvida) {
      saida.emDuvida++
      console.warn(`[ResgateRenovacao] ${sub.id}: não deu para confirmar a renovação (${duvida}).`)
      await logWebhookFailure(supabase, gateway, undefined, 'renewal_status_unknown', { subscriptionId: sub.id })
      if (fim > agora - DIAS_NA_DUVIDA * DIA) saida.poupar.add(sub.user_id)
    }
  }
  return saida
}
