import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter, GatewayName } from '@/lib/gateways'
import { conferirCompra } from '@/lib/gateways/compra-anterior'
import { encerrarSemConfirmacao } from './compra-sem-confirmacao'

interface Pendente { id: string; user_id: string; status: string; gateway: string; gateway_subscription_id: string | null; created_at: string }

/**
 * Cancelar uma compra que ainda não foi confirmada: o cartão pode já ter sido cobrado.
 * Paga -> o plano é liberado e o cancelamento segue o caminho normal (acesso até o fim do
 * período): devolve a assinatura relida. Não paga, ou sem resposta certa -> encerra aqui e na
 * operadora, avisa a equipe se houver o que devolver, e devolve null. Lança se não encerrar.
 */
export async function cancelarPendente<T extends Pendente>(supabase: ReturnType<typeof createAdminClient>, adapter: GatewayAdapter, sub: T): Promise<T | null> {
  const { estado } = await conferirCompra(supabase, sub.gateway as GatewayName, adapter, sub)
  const { data: agora, error } = await supabase.from('subscriptions')
    .select('status, gateway_subscription_id, current_period_end').eq('id', sub.id).maybeSingle()
  if (error) throw new Error(`falha ao reler a assinatura: ${error.message}`)
  if (agora?.status === 'active') return { ...sub, ...agora }
  if (estado !== 'ignorada' && agora?.status === 'pending') {
    await encerrarSemConfirmacao(supabase, adapter, { ...sub, ...agora }, 'cancelled_purchase_to_refund')
  }
  return null
}
