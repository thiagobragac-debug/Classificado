import type { GatewayName, WebhookEvent } from '@/lib/gateways'
import type { createAdminClient } from '@/lib/supabase-admin'
import { logWebhookFailure } from './webhook-failure-log'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { comNovaTentativa } from './com-nova-tentativa'
import type { AssinaturaRow } from './aplicar-evento'

// Assinatura cancelada ou cobrança recusada: tira o plano, se nada mais recente o sustenta.

export async function encerrarAcesso({ supabase, gateway, event, sub, effectiveType }: {
  supabase: ReturnType<typeof createAdminClient>
  gateway: GatewayName
  event: WebhookEvent
  sub: AssinaturaRow
  effectiveType: WebhookEvent['type']
}): Promise<void> {
  // Sub é encontrado pelo gateway_subscription_id do evento — no cancelamento real de uma assinatura
  // ANTIGA durante uma troca entre gateways diferentes (fallback "cancela e cria nova" logo acima em
  // checkout/route.ts), esse ID nunca muda de linha, mas o usuário já pode ter uma assinatura NOVA e
  // ativa por cima. Se este webhook de cancelamento chegar atrasado (comum: o gateway confirma o
  // cancelamento de forma assíncrona), o downgrade abaixo sobrescreveria o entitlement da assinatura
  // nova com 'free', mesmo o cliente pagando em dia. Descarta se já existe uma assinatura mais recente
  // pra este usuário. Tentativa abandonada não conta; a pendente conta, porque pode estar sendo
  // ativada neste instante e o rebaixamento passaria por cima dela.
  const { data: maisRecentes, error: maisRecentesErr } = await comNovaTentativa(() => supabase
    .from('subscriptions')
    .select('id, status, current_period_end')
    .eq('user_id', sub.user_id)
    .neq('id', sub.id)
    .neq('status', 'switch_applied')
    .gt('created_at', sub.created_at)
    .limit(20))
  if (maisRecentesErr) {
    // Sem saber se há outra assinatura paga, não tira o plano de ninguém: a
    // rotina diária rebaixa quem venceu mesmo.
    console.error(`[Webhook:${gateway}] Não deu para conferir se a sub ${sub.id} foi substituída -- plano preservado:`, maisRecentesErr.message)
    await logWebhookFailure(supabase, gateway, event.type, 'downgrade_skipped_read_failed', { subscriptionId: sub.id })
    return
  }
  const subMaisRecente = (maisRecentes || []).find((r: { id: string; current_period_end?: string | null; status?: string }) => r.current_period_end || r.status === 'pending')

  if (subMaisRecente) {
    console.warn(`[Webhook:${gateway}] Descartando downgrade de ${effectiveType} pra sub ${sub.id} — usuário ${sub.user_id} já tem a assinatura mais recente ${subMaisRecente.id} (provavelmente substituída por uma troca de plano)`)
    return
  }

  // Assinatura que nunca chegou a valer (sem período nenhum) não concedeu
  // plano: a falha ou o cancelamento dela não pode tirar o plano que o
  // cliente tem por outra assinatura ainda paga (ex.: troca de plano cuja
  // primeira cobrança foi recusada).
  if (!sub.current_period_end && (sub.status === 'pending' || sub.status === 'expired')) {
    console.info(`[Webhook:${gateway}] ${effectiveType} em sub ${sub.id}, que nunca foi ativada -- plano atual do usuário preservado.`)
    return
  }

  // Logic for cancellation/failure: DO NOT downgrade immediately if they still have paid days left.
  let downgradeNow = true
  if (sub.current_period_end) {
    if (new Date(sub.current_period_end) > new Date()) {
      downgradeNow = false
    }
  }

  // Falha antiga que chegou depois de a pessoa cancelar: o perfil segue como cancelado.
  if (effectiveType === 'payment.failed' && sub.status === 'cancelled') return

  const statusToSet = effectiveType === 'subscription.cancelled' ? 'cancelled' : 'past_due'

  const profileUpdate: { subscription_status: string; plan_expires_at?: null } = { subscription_status: statusToSet }
  if (downgradeNow) {
    profileUpdate.plan_expires_at = null
  }

  const { error: profErr2 } = await comNovaTentativa(() => supabase
    .from('profiles')
    .update(profileUpdate)
    .eq('id', sub.user_id))
  if (profErr2) console.error(`[Webhook:${gateway}] Failed to reset profiles:`, profErr2.message)

  if (downgradeNow) {
    // Also reset user_secrets.plan and plan_id so PainelClient shows free and RLS is blocked
    const { error: secErr3 } = await comNovaTentativa(() => supabase.from('user_secrets').update({ plan: 'free', plan_id: null }).eq('id', sub.user_id))
    if (secErr3) {
      console.error(`[Webhook:${gateway}] Plano vencido NÃO rebaixado (sub ${sub.id}):`, secErr3.message)
      await logWebhookFailure(supabase, gateway, event.type, 'entitlement_update_failed', { subscriptionId: sub.id })
    }
    // Este rebaixamento nunca agendava o prazo de graça dos anúncios excedentes (só
    // enforce_plan_expiration agenda, e ele exige plan<>'free' e plan_expires_at preenchido --
    // justamente o que acabou de ser zerado aqui). Resultado: 5 anúncios ativos num plano Grátis de 3,
    // para sempre.
    await reavaliarCotaAnuncios(supabase, sub.user_id, 'GRATIS')
  }
}
