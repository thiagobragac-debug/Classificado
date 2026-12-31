import { getSettings, type createAdminClient } from '@/lib/supabase-admin'
import { avisarCliente } from '@/lib/emails/subscription-emails'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { vencidaAindaCobravel } from '@/lib/contas/assinatura-vencida'
import { encerrarSemConfirmacao } from '@/lib/contas/compra-sem-confirmacao'

/** Por quantos dias a rotina diária ainda pode achar paga, e ativar, uma compra sem confirmação. */
export const DIAS_CONFERENCIA = 7

/**
 * Cancela, no gateway e aqui, tudo o que ainda pode cobrar o cartão destas pessoas.
 * Usado ao bloquear uma conta: quem está bloqueado não consegue entrar para cancelar.
 * O período já pago é mantido, para o caso de um desbloqueio.
 * Devolve as assinaturas que NÃO puderam ser canceladas.
 */
export async function pararCobranca(admin: ReturnType<typeof createAdminClient>, userIds: string[]): Promise<{ canceladas: number; falhas: string[] }> {
  const { data, error } = await admin
    .from('subscriptions')
    .select('id, user_id, plan, status, gateway, gateway_subscription_id, cancel_at_period_end, current_period_end, created_at')
    .in('user_id', userIds)
    .in('status', ['active', 'past_due', 'pending', 'expired'])
  if (error) throw new Error(`assinaturas não lidas: ${error.message}`)

  const nuncaValeu = (s: { status: string; current_period_end: string | null }) => !s.current_period_end && (s.status === 'pending' || s.status === 'expired')
  const subs = (data ?? []).filter(s =>
    (nuncaValeu(s) && new Date(s.created_at).getTime() > Date.now() - DIAS_CONFERENCIA * 86400000) ||
    s.status === 'active' || s.status === 'past_due' || (s.status === 'pending' && s.gateway_subscription_id) || vencidaAindaCobravel(s))
  if (!subs.length) return { canceladas: 0, falhas: [] }

  const settings = await getSettings(admin)
  const falhas: string[] = []
  let canceladas = 0
  for (const s of subs) {
    try {
      if (nuncaValeu(s)) {
        const adapter = montarAdapter(settings, s.gateway)
        if (!adapter) throw new Error(`gateway '${s.gateway}' sem credenciais`)
        if (await encerrarSemConfirmacao(admin, adapter, s)) canceladas++
        continue
      }
      if (s.gateway_subscription_id) {
        const adapter = montarAdapter(settings, s.gateway)
        if (!adapter) throw new Error(`gateway '${s.gateway}' sem credenciais`)
        await adapter.cancelSubscription(s.gateway_subscription_id)
      }
      const { error: e } = await admin.from('subscriptions').update({
        status: 'cancelled', cancel_at_period_end: true, promo_first_cycle_pending: false, promo_full_price: null, updated_at: new Date().toISOString(),
      }).eq('id', s.id).eq('status', s.status)
      if (e) throw new Error(e.message)
      if (s.status !== 'pending') {
        await admin.from('profiles').update({ subscription_status: 'cancelled' }).eq('id', s.user_id)
        await avisarCliente(admin, s, 'cancelada')
      }
      canceladas++
    } catch (err) {
      console.error(`[parar-cobranca] assinatura ${s.id} segue podendo cobrar:`, err instanceof Error ? err.message : err)
      await logWebhookFailure(admin, s.gateway || 'site', 'user.blocked', 'block_cancel_failed', { subscriptionId: s.id })
      falhas.push(s.id)
    }
  }
  return { canceladas, falhas }
}
