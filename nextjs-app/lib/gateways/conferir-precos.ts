import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayName } from '@/lib/gateways'
import { montarAdapter } from './montar-adapter'
import { logWebhookFailure } from './webhook-failure-log'

/**
 * Troca de plano com a resposta perdida deixa a operadora com um preço e o banco com outro.
 * Uma vez por dia os dois são comparados. Só avisa: qual dos dois vale depende do caso.
 */
export async function conferirPrecos(supabase: ReturnType<typeof createAdminClient>, settings: Record<string, string>): Promise<number> {
  const { data, error } = await supabase.from('subscriptions')
    .select('id, user_id, gateway, gateway_subscription_id, price')
    .eq('status', 'active').not('gateway_subscription_id', 'is', null).not('promo_first_cycle_pending', 'is', true).limit(1000)
  if (error) {
    console.error('[ConferirPrecos] assinaturas não lidas:', error.message)
    return 0
  }
  let diferentes = 0
  for (const s of data || []) {
    // Rede fora ou assinatura sem preço legível: tenta de novo amanhã.
    const naOperadora = await montarAdapter(settings, s.gateway as GatewayName)?.getSubscriptionPrice?.(s.gateway_subscription_id!).catch(() => null)
    if (naOperadora == null || Math.abs(naOperadora - Number(s.price)) <= 0.01) continue
    diferentes++
    await logWebhookFailure(supabase, s.gateway, 'conferencia_diaria', 'price_mismatch', { subscriptionId: s.id, userId: s.user_id, noBanco: s.price, naOperadora })
  }
  return diferentes
}
