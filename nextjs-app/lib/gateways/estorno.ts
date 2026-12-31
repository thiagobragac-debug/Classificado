import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import type { GatewayAdapter, GatewayName, WebhookEvent } from '@/lib/gateways'
import { avisarCliente } from '@/lib/emails/subscription-emails'
import { somarCiclo } from '@/lib/datas/somar-meses'
import { logWebhookFailure } from './webhook-failure-log'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { montarAdapter } from './montar-adapter'
import { emCredito } from './credito'
import { comNovaTentativa } from './com-nova-tentativa'

/** Campos da linha de `subscriptions` usados aqui. */
export interface AssinaturaEstornada {
  id: string
  user_id: string
  plan: string
  status: string
  gateway: GatewayName
  gateway_subscription_id: string | null
  billing_cycle: 'monthly' | 'annual'
  current_period_end: string | null
  cancel_at_period_end?: boolean | null
  created_at: string
  /** Quando a Stripe confirmou a última troca de plano paga (segundos). */
  plan_changed_event_created_at?: number | string | null
}

async function encerrarQuemUsaOsDias({ supabase, sub, tipo }: { supabase: ReturnType<typeof createAdminClient>; sub: AssinaturaEstornada; tipo: string }): Promise<string[]> {
  const encerradas: string[] = []
  let origem = sub.id
  const settings = await getSettings(supabase)
  for (let i = 0; i < 20; i++) {
    const { data: usa, error } = await supabase.from('subscriptions').select('*').eq('credit_from', origem).limit(1).maybeSingle()
    if (error) throw new Error(`falha ao buscar quem usa os dias da sub ${origem}: ${error.message}`)
    if (!usa || !emCredito(usa)) break // já foi cobrada por conta própria
    if (usa.gateway_subscription_id && usa.status !== 'cancelled') {
      const a = montarAdapter(settings, usa.gateway)
      if (!a) throw new Error(`Gateway '${usa.gateway}' sem credenciais configuradas`)
      try {
        await a.cancelSubscription(usa.gateway_subscription_id)
      } catch (err) {
        console.error(`[Webhook:${usa.gateway}] Falha ao parar a cobrança da sub ${usa.id}, paga com dias estornados:`, (err as Error | undefined)?.message || err)
        await logWebhookFailure(supabase, usa.gateway, tipo, 'refund_cancel_failed', { subscriptionId: usa.id })
      }
    }
    const fim = new Date().toISOString()
    const { error: e } = await supabase.from('subscriptions')
      .update({ status: 'cancelled', cancel_at_period_end: false, updated_at: fim, ...(usa.current_period_end > fim ? { current_period_end: fim } : {}) })
      .eq('id', usa.id)
    if (e) throw new Error(`falha ao encerrar a sub ${usa.id}: ${e.message}`)
    encerradas.push(usa.id)
    origem = usa.id
  }
  return encerradas
}

/** Houve diferença de plano paga no ciclo estornado? Na dúvida, sim: é só um aviso para a equipe conferir. */
async function temDiferencaPaga(adapter: GatewayAdapter, sub: AssinaturaEstornada, gateway: string): Promise<boolean> {
  if (!sub.gateway_subscription_id || sub.gateway !== gateway || !sub.current_period_end) return false
  const inicio = somarCiclo(new Date(sub.current_period_end), sub.billing_cycle, -1).getTime() - 86400000
  if (Number(sub.plan_changed_event_created_at || 0) * 1000 > inicio) return true
  try {
    return (await adapter.diferencasPagas?.(sub.gateway_subscription_id) ?? []).some(d => !d.em || new Date(d.em).getTime() > inicio)
  } catch {
    return true
  }
}

/**
 * Dinheiro devolvido (estorno total ou contestação): encerra o plano na hora e a
 * cobrança recorrente no gateway.
 */
export async function encerrarPorEstorno({ supabase, gateway, adapter, event, sub, desfazerMarcas, aoAlterar }: {
  supabase: ReturnType<typeof createAdminClient>
  gateway: GatewayName
  adapter: GatewayAdapter
  event: WebhookEvent
  sub: AssinaturaEstornada
  desfazerMarcas: () => Promise<void>
  aoAlterar: () => void
}): Promise<NextResponse> {
  // Estorno de um ciclo que já passou (cortesia, por exemplo) não tira o ciclo
  // atual, que continua pago. 7 dias de folga: a renovação pode ser cobrada
  // pouco antes da virada, e somar/subtrair um mês não volta ao mesmo dia no fim
  // do mês. Sem a data do pagamento, considera o ciclo atual.
  if (event.paidAt && sub.current_period_end) {
    const inicio = somarCiclo(new Date(sub.current_period_end), sub.billing_cycle, -1)
    if (new Date(event.paidAt).getTime() < inicio.getTime() - 7 * 86400000) {
      console.info(`[Webhook:${gateway}] Estorno de ciclo anterior na sub ${sub.id} -- plano atual preservado.`)
      // A assinatura segue cobrando um cartão cujo dono está contestando: alguém precisa decidir.
      if (event.contestacao) await logWebhookFailure(supabase, gateway, event.type, 'chargeback_past_cycle', { subscriptionId: sub.id, userId: sub.user_id, pagoEm: event.paidAt })
      return NextResponse.json({ received: true, handled: true, ignored: 'refund_of_past_cycle', eventType: event.type })
    }
  }

  // O aviso do gateway chega depois de uma desistência já tratada na hora: refaz o
  // encerramento (é o conserto, se algo falhou no meio), mas não manda outro e-mail.
  const jaEncerrada = sub.status === 'cancelled' && sub.cancel_at_period_end === false && !!sub.current_period_end && new Date(sub.current_period_end) <= new Date()

  // Os dias pagos com este dinheiro podem estar em uso em outra assinatura, ainda
  // sem cobrança própria: sem o pagamento, ela também termina.
  const encerradas = await encerrarQuemUsaOsDias({ supabase, sub, tipo: event.type })

  const agora = new Date().toISOString()
  const jaValeu = !!sub.current_period_end
  // cancel_at_period_end=false = encerrada de imediato: um pagamento atrasado
  // desta assinatura não a ressuscita (ver a guarda em aplicarEventoPagamento).
  const { error } = await supabase.from('subscriptions').update({
    status: 'cancelled',
    cancel_at_period_end: false,
    updated_at: agora,
    ...(jaValeu && new Date(sub.current_period_end!) > new Date() ? { current_period_end: agora } : {}),
  }).eq('id', sub.id)
  if (error) {
    console.error(`[Webhook:${gateway}] Falha ao encerrar a sub ${sub.id} por estorno:`, error.message)
    await desfazerMarcas()
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
  aoAlterar()

  if (sub.gateway_subscription_id && sub.gateway === gateway) {
    try {
      await adapter.cancelSubscription(sub.gateway_subscription_id)
    } catch (err) {
      console.error(`[Webhook:${gateway}] Falha ao parar a cobrança da sub ${sub.id} estornada:`, (err as Error | undefined)?.message || err)
      await logWebhookFailure(supabase, gateway, event.type, 'refund_cancel_failed', { subscriptionId: sub.id })
    }
  }

  // Quem subiu de plano pagou a diferença à parte, e ela não volta junto com a mensalidade. Na desistência
  // em 7 dias as duas são devolvidas.
  if (!event.desistencia && !jaEncerrada && await temDiferencaPaga(adapter, sub, gateway)) {
    await logWebhookFailure(supabase, gateway, event.type, 'plan_difference_to_refund', { subscriptionId: sub.id, userId: sub.user_id })
  }

  // O plano só cai se vinha DESTA assinatura: não se ela nunca valeu, nem se o
  // cliente já tem outra mais nova (troca de plano).
  const { data: maisNovas, error: maisNovasErr } = await comNovaTentativa(() => supabase
    .from('subscriptions')
    .select('id')
    .eq('user_id', sub.user_id)
    .neq('id', sub.id)
    .neq('status', 'switch_applied')
    .not('current_period_end', 'is', null)
    .gt('created_at', sub.created_at)
    .limit(50))
  if (maisNovasErr) {
    console.error(`[Webhook:${gateway}] Estorno aplicado na sub ${sub.id}, mas não deu para conferir se há outra paga -- plano preservado:`, maisNovasErr.message)
    await logWebhookFailure(supabase, gateway, event.type, 'entitlement_update_failed', { subscriptionId: sub.id })
    return NextResponse.json({ received: true, handled: true, eventType: event.type })
  }
  const maisNova = (maisNovas || []).find((r: { id: string }) => !encerradas.includes(r.id))
  if (jaValeu && !maisNova) {
    const { error: e1 } = await comNovaTentativa(() => supabase.from('user_secrets').update({ plan: 'free', plan_id: null }).eq('id', sub.user_id))
    const { error: e2 } = await comNovaTentativa(() => supabase.from('profiles').update({ subscription_status: 'cancelled', plan_expires_at: null }).eq('id', sub.user_id))
    if (e1 || e2) {
      console.error(`[Webhook:${gateway}] Estorno aplicado, mas o plano do usuário não caiu (sub ${sub.id}):`, (e1 || e2)?.message)
      await logWebhookFailure(supabase, gateway, event.type, 'entitlement_update_failed', { subscriptionId: sub.id })
    }
    await reavaliarCotaAnuncios(supabase, sub.user_id, 'GRATIS')
    if (!jaEncerrada) await avisarCliente(supabase, sub, event.desistencia ? 'desistencia' : 'estorno')
  }
  return NextResponse.json({ received: true, handled: true, eventType: event.type })
}
