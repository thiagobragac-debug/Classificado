import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayName } from './types'

/**
 * Quem ainda tem tempo pago continua na moeda e no meio de pagamento em que pagou. O país vem
 * do IP: em viagem, na fronteira ou com VPN ele muda, e a troca de plano cobrava em outra moeda
 * e jogava fora os dias já pagos (não há câmbio entre as duas).
 * Lança em erro de banco: quem chama não pode cobrar sem saber.
 */
export async function moedaDaCompra(supabase: ReturnType<typeof createAdminClient>, userId: string, alvo: {
  gatewayName: GatewayName
  isNational: boolean
  plan: { price_usd: number | string | null }
}): Promise<{ gatewayName: GatewayName; isNational: boolean; useUsd: boolean; semPrecoNaMoeda?: boolean }> {
  const temUsd = alvo.plan.price_usd !== null && alvo.plan.price_usd !== undefined
  const useUsd = alvo.gatewayName === 'stripe' && !alvo.isNational && temUsd
  const { data, error } = await supabase
    .from('subscriptions')
    .select('status, gateway, currency, cancel_at_period_end')
    .eq('user_id', userId)
    .in('status', ['active', 'past_due', 'cancelled'])
    .gt('current_period_end', new Date().toISOString())
    .not('gateway_subscription_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw new Error(`falha ao ler a moeda da assinatura: ${error.message}`)
  // Cancelada com cancel_at_period_end=false foi substituída ou estornada: nada a preservar.
  const vigente = (data || []).find((s: { status: string; cancel_at_period_end: boolean | null }) => s.status !== 'cancelled')
    || (data || []).find((s: { cancel_at_period_end: boolean | null }) => s.cancel_at_period_end === true)
  const moeda = vigente?.currency || 'BRL'
  if (!vigente || moeda === (useUsd ? 'USD' : 'BRL')) return { gatewayName: alvo.gatewayName, isNational: alvo.isNational, useUsd }
  return {
    gatewayName: vigente.gateway as GatewayName,
    isNational: moeda === 'BRL',
    useUsd: moeda === 'USD',
    ...(moeda === 'USD' && !temUsd ? { semPrecoNaMoeda: true } : {}),
  }
}
