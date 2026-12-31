import { NextResponse } from 'next/server'
import type { createAdminClient } from '@/lib/supabase-admin'
import type { Credito } from '@/lib/gateways/credito'
import { promoEmCursoComDocumento } from '@/lib/pricing/promo-elegibilidade'
import type { ERRORS } from './textos'

/** Grava a linha que impede a mesma compra de ser cobrada duas vezes. Devolve a linha, ou a recusa. */
export async function travarCompra({ supabase, user, plan, cycle, gatewayName, checkoutId, finalPrice, fullPrice, currency, docHash, credito, promoVenceu, tx }: {
  supabase: ReturnType<typeof createAdminClient>
  user: { id: string }
  plan: { name: string }
  cycle: 'monthly' | 'annual'
  gatewayName: string
  checkoutId: string
  finalPrice: number
  fullPrice: number
  currency: string
  docHash: string | null
  credito: Credito | null
  promoVenceu: boolean
  tx: (typeof ERRORS)['pt' | 'es']
}): Promise<{ id: string } | NextResponse> {
  // --- Idempotency: prevent double checkout (e.g., double-click or page refresh) ---
  // Strict 15 seconds block for the EXACT SAME PLAN AND CYCLE to prevent double charges on gateway
  //
  // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
  // esta checagem não filtrava por status — uma linha 'cancelled' (deixada
  // por um upgrade/downgrade anterior) ou 'switch_applied' (marcador
  // terminal de uma troca nativa já aplicada, ver comentário mais abaixo)
  // ainda contava, bloqueando com 429 um downgrade legítimo de volta pro
  // MESMO plano que o usuário tinha há poucos segundos — reproduzido ao
  // vivo (upgrade PRO->Premium seguido de downgrade Premium->PRO 9s
  // depois). As duas são estados terminais, nunca vão virar uma cobrança
  // em andamento — só 'pending'/'active'/'past_due' representam de fato
  // "já existe uma tentativa recente pra este plano+ciclo".
  const fifteenSecsAgo = new Date(Date.now() - 15 * 1000).toISOString()
  const { data: existingRecent } = await supabase
    .from('subscriptions')
    .select('id, gateway_subscription_id, status, created_at')
    .eq('user_id', user.id)
    .eq('plan', plan.name)
    .eq('billing_cycle', cycle)
    .not('status', 'in', '(cancelled,switch_applied)')
    .gte('created_at', fifteenSecsAgo)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existingRecent) {
    return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
  }

  // --- IMMEDIATE LOCK: Insert phantom subscription to block concurrent/retried clicks ---
  // BUG CORRIGIDO (validação do zero, 3ª rodada): este lock (id=checkoutId,
  // PRIMARY KEY) era inserido só depois de ~250 linhas de lógica de
  // negócio — incluindo a troca nativa de plano na Stripe e o
  // cancelamento real da assinatura anterior, ambos COM efeito colateral
  // real no gateway. Reenviar o mesmo checkoutId (retry de rede, duplo
  // clique antes do botão desabilitar, etc.) executava esse cancelamento/
  // troca de novo antes de finalmente esbarrar no 23505 do INSERT. Agora
  // o lock é adquirido ANTES de qualquer ação que mexa no gateway — uma
  // 2ª chamada com o mesmo checkoutId é barrada aqui, sem chegar perto de
  // cancelar ou trocar nada.
  const { data: phantomSub, error: insertError } = await supabase.from('subscriptions').insert({
    id: checkoutId,
    user_id: user.id,
    plan: plan.name,
    gateway: gatewayName,
    billing_cycle: cycle,
    status: 'pending',
    current_period_start: new Date().toISOString(),
    price: finalPrice,
    currency,
    ...(docHash ? { payer_doc_hash: docHash } : {}),
    ...(credito
      ? { credit_from: credito.origem, credit_days: credito.dias, credit_value: credito.valor, credit_until: credito.ate.toISOString() }
      : {}),
    // promoVenceu só é true quando !isPlanSwitch (promoAtiva já exclui
    // troca de plano) -- ver lib/pricing/first-cycle-promo.ts. fullPrice
    // (não basePrice) é o snapshot correto do preço CHEIO a restaurar
    // depois do 1o ciclo -- nunca recalculado a partir de `plans` depois
    // (o plano pode mudar de preço entre isto e a renovação). BUG
    // CORRIGIDO (revisão adversarial, 27/set/2026): gravava `basePrice`
    // aqui, que já podia estar reduzido por promotional_price -- a
    // reconciliação pós-1o-ciclo reverteria pro preço promocional
    // permanente em vez do preço cheio real do plano.
    //
    // F08 (auditoria 12/out/2026): as colunas promo_* só entram no INSERT
    // quando a promoção de fato venceu. Assim um checkout SEM promoção (flag
    // desligada, cupom maior, plano não elegível, troca de plano) nunca depende
    // da migration 20260927150000 ter sido aplicada -- os defaults do banco
    // (false/null) já valem. Rollout: aplicar as migrations ANTES de ligar a flag.
    ...(promoVenceu
      ? {
          promo_first_cycle_pending: true,
          // Arredondado a centavos: no ciclo anual (×0.8×12) fullPrice carrega
          // ruído de ponto flutuante (758.4000000000001) que iria parar no banco
          // e, depois do reajuste, em subscriptions.price.
          promo_full_price: Math.round(fullPrice * 100) / 100,
        }
      : {}),
  }).select('id').single()

  if (insertError) {
    // F08: só a violação de unicidade (23505 = mesmo checkoutId já tem lock) é
    // "processamento em andamento". Qualquer outro erro (coluna inexistente,
    // RLS, banco fora) era mascarado como 429 enganoso -- agora é 500 com log.
    if (insertError.code === '23505') {
      console.error('[Checkout] Failed to create lock record (Double-Charge Blocked):', insertError.message)
      return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
    }
    console.error('[Checkout] Falha INESPERADA ao criar o lock da assinatura (não é duplicidade):', insertError.code, insertError.message)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }

  // Duas compras ao mesmo tempo com o mesmo CPF: nenhuma via a outra na conferência acima.
  // Agora que esta já está gravada, pelo menos uma das duas enxerga a outra e recua.
  if (promoVenceu && docHash && await promoEmCursoComDocumento(supabase, docHash, checkoutId)) {
    await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
    return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
  }

  return phantomSub
}
