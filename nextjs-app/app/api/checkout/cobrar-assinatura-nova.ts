import { NextResponse } from 'next/server'
import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter, GatewayPlan, GatewayUser, PaymentData } from '@/lib/gateways'
import { ativarPorCredito, type Credito } from '@/lib/gateways/credito'
import { comNovaTentativa } from '@/lib/gateways/com-nova-tentativa'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import type { ERRORS } from './textos'

/** Assinatura nova: gasta o cupom, cobra no gateway e só então encerra a anterior. */
export async function cobrarAssinaturaNova({ supabase, adapter, gatewayName, gatewayPlan, gatewayUser, paymentData, user, phantomSub, appliedCoupon, credito, tx, finalizarCancelamentoAntigo }: {
  supabase: ReturnType<typeof createAdminClient>
  adapter: GatewayAdapter
  gatewayName: string
  gatewayPlan: GatewayPlan
  gatewayUser: GatewayUser
  paymentData: PaymentData
  user: { id: string }
  phantomSub: { id: string }
  appliedCoupon: { id: string } | null
  credito: Credito | null
  tx: (typeof ERRORS)['pt' | 'es']
  finalizarCancelamentoAntigo: () => Promise<void>
}): Promise<NextResponse> {
  // --- Atomic Coupon Lock Before Gateway ---
  if (appliedCoupon) {
    const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
    if (rpcErr || success === false) {
      // Rollback lock
      await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
      return NextResponse.json({ error: tx.couponLimitReachedRace }, { status: 400 })
    }
  }

  // --- Call gateway ---
  let result
  try {
    result = await adapter.createSubscription({ ...gatewayPlan, ...(credito ? { primeiraCobranca: credito.ate.toISOString() } : {}) }, gatewayUser, paymentData, phantomSub.id)
  } catch (gatewayError) {
    // F12 (auditoria 12/out/2026): só uma recusa DEFINITIVA (o gateway respondeu e
    // rejeitou) apaga a linha-âncora. Num erro AMBÍGUO (timeout/5xx/rede) o
    // gateway pode ter criado e COBRADO a assinatura mesmo sem resposta: apagar a
    // linha deixava o webhook sem onde casar (404 por dias), o cliente cobrado
    // todo mês sem plano e sem linha para o reaper cancelar. Mantém 'pending':
    // o webhook (externalReference = id desta linha) ativa se houve cobrança, e
    // o reaper expira/cancela se não houve. O cupom é devolvido como antes.
    if ((gatewayError as { declined?: boolean } | undefined)?.declined === true) {
      await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
    } else {
      // Com dias já pagos nada é cobrado agora: devolve os dias para o cliente
      // tentar de novo. Se a assinatura tiver nascido no gateway, o primeiro
      // pagamento dela é tratado como o de uma assinatura substituída.
      if (credito) await supabase.from('subscriptions').update({ credit_from: null }).eq('id', phantomSub.id)
      // O uso do cupom fica preso a esta linha: se a cobrança aconteceu, ele
      // foi gasto; se a linha expirar sem pagamento, volta a valer sozinho
      // (coupon_used_by_user).
      console.error(`[Checkout] Erro AMBÍGUO no gateway -- mantendo a linha ${phantomSub.id} 'pending' para o webhook/reaper (pode ter havido cobrança).`)
    }
    if (appliedCoupon && (gatewayError as { declined?: boolean } | undefined)?.declined === true) {
      await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
    }
    // BUG CORRIGIDO (validação do zero, 3ª rodada): antes este catch dava
    // `throw gatewayError`, que caía no catch externo lá embaixo e
    // devolvia gatewayError.message CRU pro cliente — mesma classe de
    // vazamento já corrigida no bloco de troca de plano, mas nunca
    // replicada aqui (o caminho de assinatura nova). Loga o detalhe
    // completo só no servidor; devolve mensagem genérica.
    console.error('[Checkout] Gateway error creating subscription:', (gatewayError as Error).message)
    // Recusa DEFINITIVA (o gateway respondeu e rejeitou): 402 -- o modal gera
    // um checkoutId novo, porque as chaves de idempotência são por checkoutId e
    // o mesmo id devolveria a recusa em cache. Falha ambígua (rede/5xx) segue 502
    // e MANTÉM o checkoutId, para a retentativa não cobrar duas vezes.
    if ((gatewayError as { declined?: boolean } | undefined)?.declined === true) {
      return NextResponse.json({ error: tx.paymentDeclined }, { status: 402 })
    }
    return NextResponse.json({ error: tx.paymentProcessingFailed }, { status: 502 })
  }

  // --- Update pending subscription with real gateway details ---
  const { error: updateError } = await comNovaTentativa(() => supabase.from('subscriptions').update({
    gateway_subscription_id: result.gatewaySubscriptionId || result.sessionId || null,
    gateway_customer_id: result.gatewayCustomerId || null,
  }).eq('id', phantomSub.id))

  if (updateError) {
    console.error('[Checkout] Failed to update subscription with gateway details:', updateError.message)
    await logWebhookFailure(supabase, gatewayName, 'checkout', 'gateway_id_not_saved', { subscriptionId: phantomSub.id, gatewaySubscriptionId: result.gatewaySubscriptionId || result.sessionId })
  }

  // Nada foi cobrado, então nenhum aviso de pagamento virá: o plano é liberado aqui.
  // Se falhar, a rotina diária libera (expire-stale-subscriptions).
  if (credito) {
    try {
      if (!(await ativarPorCredito(supabase, phantomSub.id))) throw new Error('linha não estava pendente')
    } catch (err) {
      console.error(`[Checkout] Assinatura ${phantomSub.id} criada com dias já pagos, mas o plano ainda não foi liberado:`, (err as Error | undefined)?.message || err)
      await logWebhookFailure(supabase, gatewayName, undefined, 'credit_activation_failed', { subscriptionId: phantomSub.id })
    }
  }

  await finalizarCancelamentoAntigo()

  return NextResponse.json({
    success: true,
    ...(credito ? { diasExtras: credito.dias, primeiraCobranca: credito.ate.toISOString() } : {}),
    checkoutUrl: result.checkoutUrl || null,
    gateway: gatewayName,
    sessionId: result.sessionId || null,
  })
}
