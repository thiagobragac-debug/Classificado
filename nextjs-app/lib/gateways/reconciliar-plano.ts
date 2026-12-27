import type { createAdminClient } from '@/lib/supabase-admin'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { logWebhookFailure } from './webhook-failure-log'

const NIVEL: Record<string, number> = { free: 0, pro: 1, premium: 2 }
const HORA = 3600000

/**
 * Quem está com a assinatura paga e em dia tem de estar com o plano liberado. O
 * servidor pode cair entre gravar a assinatura e liberar o plano, e o reenvio do
 * gateway é descartado como repetido. Só devolve o que foi pago: nunca rebaixa.
 */
export async function reconciliarPlanos(supabase: ReturnType<typeof createAdminClient>): Promise<{ corrigidos: number; falhas: number }> {
  const saida = { corrigidos: 0, falhas: 0 }
  const agora = Date.now()
  const { data: subs, error } = await supabase
    .from('subscriptions')
    .select('id, user_id, plan, gateway, current_period_end')
    .eq('status', 'active')
    .gt('current_period_end', new Date(agora).toISOString())
    // Mexida há pouco: o caminho normal pode estar no meio do trabalho.
    .lt('updated_at', new Date(agora - HORA).toISOString())
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(`falha ao ler assinaturas ativas: ${error.message}`)

  const vistos = new Set<string>()
  const atuais = (subs || []).filter(s => !vistos.has(s.user_id) && vistos.add(s.user_id))
  for (let i = 0; i < atuais.length; i += 100) {
    const grupo = atuais.slice(i, i + 100)
    const ids = grupo.map(s => s.user_id)
    const [secrets, perfis] = await Promise.all([
      supabase.from('user_secrets').select('id, plan').in('id', ids),
      supabase.from('profiles').select('id, plan_expires_at').in('id', ids),
    ])
    const e = secrets.error || perfis.error
    if (e) throw new Error(`falha ao ler planos: ${e.message}`)
    for (const s of grupo) {
      const nome = String(s.plan).toLowerCase()
      const pago = nome.includes('premium') ? 'premium' : nome.includes('pro') ? 'pro' : 'free'
      const sec = secrets.data?.find(x => x.id === s.user_id)
      const perfil = perfis.data?.find(x => x.id === s.user_id)
      if (!sec || !perfil || pago === 'free') continue
      const semPlano = (NIVEL[sec.plan || 'free'] ?? 0) < NIVEL[pago]
      const fim = new Date(s.current_period_end!).getTime()
      const dataVelha = !perfil.plan_expires_at || new Date(perfil.plan_expires_at).getTime() < fim - 24 * HORA
      if (!semPlano && !dataVelha) continue

      const { data: plano } = await supabase.from('plans').select('id').eq('name', s.plan).maybeSingle()
      const a = await supabase.from('profiles').update({ subscription_status: 'active', plan_expires_at: s.current_period_end }).eq('id', s.user_id)
      const b = semPlano
        ? await supabase.from('user_secrets').update({ plan: pago, plan_id: plano?.id || null }).eq('id', s.user_id)
        : { error: null }
      const falha = a.error || b.error
      if (falha) saida.falhas++
      else saida.corrigidos++
      console.error(`[ReconciliarPlano] ${s.id}: assinatura em dia sem o plano liberado -- ${falha ? `não corrigido: ${falha.message}` : 'corrigido'}.`)
      await logWebhookFailure(supabase, s.gateway, undefined, falha ? 'entitlement_update_failed' : 'entitlement_restored_by_reconciliation', { subscriptionId: s.id })
      if (!falha && semPlano) await reavaliarCotaAnuncios(supabase, s.user_id, plano?.id)
    }
  }
  return saida
}
