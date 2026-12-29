import { getSettings, type createAdminClient } from '@/lib/supabase-admin'
import { avisarCliente } from '@/lib/emails/subscription-emails'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { vencidaAindaCobravel } from '@/lib/contas/assinatura-vencida'

/**
 * Cancela, no gateway e aqui, tudo o que ainda pode cobrar o cartão destas pessoas.
 * Usado ao bloquear uma conta: quem está bloqueado não consegue entrar para cancelar.
 * O período já pago é mantido, para o caso de um desbloqueio.
 * Devolve as assinaturas que NÃO puderam ser canceladas.
 */
export async function pararCobranca(admin: ReturnType<typeof createAdminClient>, userIds: string[]): Promise<{ canceladas: number; falhas: string[] }> {
  const { data, error } = await admin
    .from('subscriptions')
    .select('id, user_id, plan, status, gateway, gateway_subscription_id, cancel_at_period_end, current_period_end')
    .in('user_id', userIds)
    .in('status', ['active', 'past_due', 'pending', 'expired'])
  if (error) throw new Error(`assinaturas não lidas: ${error.message}`)

  const subs = (data ?? []).filter(s =>
    s.status === 'active' || s.status === 'past_due' || (s.status === 'pending' && s.gateway_subscription_id) || vencidaAindaCobravel(s))
  if (!subs.length) return { canceladas: 0, falhas: [] }

  const settings = await getSettings(admin)
  const falhas: string[] = []
  for (const s of subs) {
    try {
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
    } catch (err) {
      console.error(`[parar-cobranca] assinatura ${s.id} segue podendo cobrar:`, err instanceof Error ? err.message : err)
      await logWebhookFailure(admin, s.gateway || 'site', 'user.blocked', 'block_cancel_failed', { subscriptionId: s.id })
      falhas.push(s.id)
    }
  }
  return { canceladas: subs.length - falhas.length, falhas }
}
