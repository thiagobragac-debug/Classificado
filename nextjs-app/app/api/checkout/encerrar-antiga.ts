import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter } from '@/lib/gateways'
import { idNaOperadora } from '@/lib/gateways/id-na-operadora'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'

// Chamada ao gateway (ou local) da assinatura NOVA já teve sucesso quando
// isto é chamado — cancela a antiga só agora. Nunca lança: uma falha aqui
// é logada pra revisão manual, mas não desfaz a assinatura nova (que já
// está paga/ativa).
//
// Assinatura vencida aqui dentro pode continuar viva no gateway (o vencimento
// local não a cancela, porque um pagamento atrasado ainda pode salvá-la). Quem
// assina de novo não pode acabar cobrado pelas duas.
export async function encerrarAntiga({ supabase, settings, gatewayName, userId, phantomSub, substituida, oldAdapter }: {
  supabase: ReturnType<typeof createAdminClient>
  settings: Record<string, string>
  gatewayName: string
  userId: string
  phantomSub: { id: string }
  /** null = compra nova, sem assinatura anterior a encerrar. */
  substituida: { id: string; status: string; gateway_subscription_id: string | null; price?: number | string | null; created_at: string } | null
  oldAdapter: GatewayAdapter | null
}): Promise<void> {
  const encerrarVencidasNoGateway = async () => {
    try {
      const { data: vencidas, error } = await supabase
        .from('subscriptions')
        .select('id, gateway, gateway_subscription_id')
        .eq('user_id', userId)
        .eq('status', 'expired')
        .neq('id', phantomSub.id)
        .not('gateway_subscription_id', 'is', null)
        .not('current_period_end', 'is', null)
      if (error) throw error
      for (const v of vencidas || []) {
        const a = montarAdapter(settings, v.gateway)
        if (!a) throw new Error(`Gateway '${v.gateway}' sem credenciais configuradas`)
        await a.cancelSubscription(v.gateway_subscription_id!)
        await supabase.from('subscriptions')
          .update({ status: 'cancelled', cancel_at_period_end: false, updated_at: new Date().toISOString() })
          .eq('id', v.id).eq('status', 'expired')
      }
    } catch (err) {
      console.error('[Checkout] Falha ao encerrar no gateway uma assinatura vencida (a rotina diária tenta de novo):', (err as Error | undefined)?.message || err)
      await logWebhookFailure(supabase, gatewayName, 'checkout', 'replaced_subscription_cancel_failed', { subscriptionId: phantomSub.id })
    }
  }

  await encerrarVencidasNoGateway()
  if (!substituida) return
  try {
    if (oldAdapter) {
      const id = await idNaOperadora(oldAdapter, substituida)
      if (id) await oldAdapter.cancelSubscription(id)
    }
    // BUG CORRIGIDO (achado ao vivo, varredura de segurança/
    // confiabilidade, 2026-09-24): mesmo motivo do guard em
    // updateSubscriptionPlan acima — usa o status realmente lido no
    // topo da requisição, não o literal 'active', pra não confundir uma
    // assinatura antiga 'past_due' (caso normal, agora suportado) com
    // uma corrida real.
    const { data: cancelOldResult } = await supabase.from('subscriptions').update({
      status: 'cancelled',
      cancel_at_period_end: false,
      // BUG MÉDIO CORRIGIDO (revisão adversarial, 27/set/2026): mesma
      // razão do fix acima na troca nativa -- sem isto, uma reativação
      // futura desta linha (endpoint admin/subscriptions/reactivate)
      // herdaria promo_first_cycle_pending=true e um promo_full_price
      // referente a um plano que nem é mais o dela, disparando reajuste
      // pro preço errado indefinidamente.
      promo_first_cycle_pending: false,
      promo_full_price: null,
      updated_at: new Date().toISOString(),
    }).eq('id', substituida.id).eq('status', substituida.status).select('id')
    if (!cancelOldResult || cancelOldResult.length === 0) {
      console.error(`[Checkout] Assinatura nova criada, mas a antiga ${substituida.id} não estava mais 'active' na hora de cancelar — revisão manual necessária.`)
    }
  } catch (cancelErr) {
    console.error('[Checkout] Assinatura nova criada com sucesso, mas falha ao cancelar a antiga no gateway (a rotina diária tenta de novo):', (cancelErr as Error).message)
    await logWebhookFailure(supabase, gatewayName, 'checkout', 'replaced_subscription_cancel_failed', { subscriptionId: substituida.id })
  }
}
