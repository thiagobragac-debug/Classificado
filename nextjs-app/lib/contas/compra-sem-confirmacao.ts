import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter } from '@/lib/gateways'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'

export interface CompraSemConfirmacao { id: string; status: string; gateway: string; gateway_subscription_id: string | null; created_at: string }

/**
 * Encerra, no gateway e aqui, uma compra que nunca chegou a valer, de conta bloqueada,
 * em exclusão ou cancelada antes da confirmação. Se ela foi paga, a equipe é avisada para devolver. Sem certeza, LANÇA.
 * Devolve se havia o que encerrar.
 */
export async function encerrarSemConfirmacao(admin: ReturnType<typeof createAdminClient>, adapter: GatewayAdapter, s: CompraSemConfirmacao, motivo = 'blocked_purchase_to_refund'): Promise<boolean> {
  // Sem o id, a resposta da compra se perdeu: ela pode existir no gateway.
  const id = s.gateway_subscription_id || await adapter.localizarAssinatura?.(s.id, s.created_at) || null
  let situacao = 'nao_pago'
  if (id) {
    situacao = await adapter.consultarPagamento(id).then(r => r.situacao, () => 'desconhecido')
    await adapter.cancelSubscription(id)
  }
  // cancel_at_period_end=false: um aviso de pagamento atrasado não religa o plano (aplicar-evento.ts).
  const { error } = await admin.from('subscriptions').update({
    status: 'cancelled', cancel_at_period_end: false, promo_first_cycle_pending: false, promo_full_price: null,
    ...(id ? { gateway_subscription_id: id } : {}), updated_at: new Date().toISOString(),
  }).eq('id', s.id).eq('status', s.status)
  if (error) throw new Error(error.message)
  if (situacao === 'pago' || situacao === 'desconhecido') {
    await logWebhookFailure(admin, s.gateway, undefined, motivo, { subscriptionId: s.id, gatewaySubscriptionId: id, situacao })
  }
  return !!id && (s.status === 'pending' || situacao !== 'nao_pago')
}
