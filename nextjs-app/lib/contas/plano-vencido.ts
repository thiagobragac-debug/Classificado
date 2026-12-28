import type { createAdminClient } from '@/lib/supabase-admin'

// A cobrança da renovação sai no dia do vencimento, e o aviso do gateway pode levar
// horas. Mesma margem para a visita ao painel e para a rotina diária.
export const MARGEM_VENCIMENTO_MS = 24 * 60 * 60 * 1000

/** Rebaixa quem abriu o painel com o plano vencido, sem atropelar uma renovação em curso. */
export async function rebaixarSeVencido(supabase: ReturnType<typeof createAdminClient>, userId: string): Promise<{ error: { message: string } | null }> {
  const { data: perfil, error } = await supabase
    .from('profiles').select('plan_expires_at, subscription_status').eq('id', userId).maybeSingle()
  if (error) return { error }
  if (!perfil?.plan_expires_at) return { error: null }
  const vencidoHa = Date.now() - new Date(perfil.plan_expires_at).getTime()
  if (vencidoHa <= 0) return { error: null }
  // Quem cancelou não tem renovação a esperar.
  if (perfil.subscription_status !== 'cancelled' && vencidoHa < MARGEM_VENCIMENTO_MS) return { error: null }
  // Assinatura já renovada com a data do perfil atrasada: reconciliar-plano.ts acerta.
  const { data: emDia, error: e } = await supabase
    .from('subscriptions').select('id').eq('user_id', userId).eq('status', 'active')
    .gt('current_period_end', new Date().toISOString()).limit(1).maybeSingle()
  if (e) return { error: e }
  if (emDia) return { error: null }
  return supabase.rpc('enforce_plan_expiration', { p_user_id: userId })
}
