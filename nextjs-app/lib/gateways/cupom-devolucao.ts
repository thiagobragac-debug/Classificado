import type { createAdminClient } from '@/lib/supabase-admin'

type Supabase = ReturnType<typeof createAdminClient>

/**
 * Devolve a vaga do cupom presa a uma compra que não foi paga. Apagar a linha do
 * uso é o que decide quem devolve: duas chamadas ao mesmo tempo não descontam duas
 * vezes. Nunca lança: uma vaga presa não pode impedir uma compra.
 */
async function devolver(supabase: Supabase, compras: string[]): Promise<number> {
  let n = 0
  for (const compra of compras) {
    const { data, error } = await supabase.from('coupon_redemptions').delete().eq('subscription_id', compra).select('coupon_id')
    if (error) { console.error('[Cupom] Falha ao devolver a vaga:', error.message); continue }
    for (const r of data || []) {
      const { error: e } = await supabase.rpc('revert_coupon_usage', { p_coupon_id: r.coupon_id })
      if (e) console.error(`[Cupom] Vaga do cupom ${r.coupon_id} não devolvida (ajuste manual):`, e.message)
      else n++
    }
  }
  return n
}

/** Compra conferida no gateway: não foi paga. */
export async function devolverCupomDaCompra(supabase: Supabase, subscriptionId: string): Promise<number> {
  try { return await devolver(supabase, [subscriptionId]) } catch (err) {
    console.error('[Cupom] Falha ao devolver a vaga:', err instanceof Error ? err.message : err)
    return 0
  }
}

/**
 * Compras encerradas sem pagamento. Com `userId`, as daquele cliente (antes de ele
 * tentar de novo); sem, as de todos (rotina diária). A que chegou a existir no
 * gateway só entra depois de conferida lá: ver devolverCupomDaCompra.
 */
export async function devolverCuponsSemPagamento(supabase: Supabase, userId?: string): Promise<number> {
  try {
    let q = supabase.from('coupon_redemptions').select('subscription_id')
    q = userId ? q.eq('user_id', userId) : q.lt('created_at', new Date(Date.now() - 86400000).toISOString())
    const { data: usos, error } = await q.order('created_at', { ascending: false }).limit(500)
    if (error) throw new Error(error.message)
    const ids = (usos || []).map((u: { subscription_id: string }) => u.subscription_id)
    if (ids.length === 0) return 0
    const { data: subs, error: e } = await supabase
      .from('subscriptions')
      .select('id, status, current_period_end, gateway_subscription_id')
      .in('id', ids)
      .in('status', ['expired', 'cancelled'])
      .is('current_period_end', null)
      .is('gateway_subscription_id', null)
    if (e) throw new Error(e.message)
    return await devolver(supabase, (subs || []).map((s: { id: string }) => s.id))
  } catch (err) {
    console.error('[Cupom] Falha ao procurar vagas presas:', err instanceof Error ? err.message : err)
    return 0
  }
}
