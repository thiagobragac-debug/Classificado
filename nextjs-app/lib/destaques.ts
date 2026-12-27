import type { createAdminClient } from '@/lib/supabase-admin'

/**
 * O plano caiu e o destaque ficou: apaga os destaques que passam do limite do plano
 * atual (os mais antigos primeiro). Só olha quem já assinou -- os destaques que a
 * administração deu a quem nunca assinou não são assunto desta rotina.
 */
export async function recolherDestaques(supabase: ReturnType<typeof createAdminClient>): Promise<number> {
  const { data: ads, error } = await supabase
    .from('ads').select('id, user_id').eq('featured', true).order('created_at', { ascending: false }).limit(1000)
  if (error) throw new Error(`falha ao ler destaques: ${error.message}`)
  const donos = [...new Set((ads || []).map(a => a.user_id).filter(Boolean))]
  if (donos.length === 0) return 0

  const [assinantes, planos] = await Promise.all([
    supabase.from('subscriptions').select('user_id').in('user_id', donos).not('current_period_end', 'is', null).limit(1000),
    supabase.from('plans').select('id, price, is_active, highlight_count').order('sort_order'),
  ])
  const e1 = assinantes.error || planos.error
  if (e1) throw new Error(`falha ao ler assinaturas: ${e1.message}`)
  const ids = [...new Set((assinantes.data || []).map(s => s.user_id))]
  if (ids.length === 0) return 0
  const { data: secrets, error: e2 } = await supabase.from('user_secrets').select('id, plan_id').in('id', ids)
  if (e2) throw new Error(`falha ao ler planos: ${e2.message}`)

  const gratis = planos.data?.find(p => p.is_active && Number(p.price) === 0)
  let recolhidos = 0
  for (const s of secrets || []) {
    const plano = planos.data?.find(p => String(p.id) === String(s.plan_id)) || gratis
    if (typeof plano?.highlight_count !== 'number') continue
    const sobra = (ads || []).filter(a => a.user_id === s.id).slice(plano.highlight_count).map(a => a.id)
    if (sobra.length === 0) continue
    const { error: e } = await supabase.from('ads').update({ featured: false }).in('id', sobra)
    if (e) console.error(`[Destaques] Falha ao recolher os de ${s.id}:`, e.message)
    else recolhidos += sobra.length
  }
  return recolhidos
}
