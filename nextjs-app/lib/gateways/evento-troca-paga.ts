import type { GatewayName, GatewayAdapter, WebhookEvent } from '@/lib/gateways'
import type { createAdminClient } from '@/lib/supabase-admin'
import { logWebhookFailure } from './webhook-failure-log'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { comNovaTentativa } from './com-nova-tentativa'
import type { AssinaturaRow } from './aplicar-evento'

// BUG CORRIGIDO (validação de 2026-08-26, 3ª rodada): troca nativa de
// plano (upgrade com pro-rata) agora só concede o entitlement do plano
// novo QUANDO a fatura de proração é confirmada paga — não mais na hora
// em que a chamada de update à Stripe retorna 200 (isso só garante que
// o PREÇO mudou, não que o cliente pagou a diferença). Usa
// event.metadata.plan_id (gravado em updateSubscriptionPlan) em vez de
// casar por nome, que é mais frágil.
export async function aplicarTrocaPaga({ supabase, gateway, adapter, event, sub, now, eventKey }: {
  supabase: ReturnType<typeof createAdminClient>
  gateway: GatewayName
  adapter: GatewayAdapter
  event: WebhookEvent
  sub: AssinaturaRow
  now: Date
  eventKey: string | null
}): Promise<void> {
  // BUG CORRIGIDO (validação do zero, 4ª rodada): a Stripe não garante
  // ordem de entrega de webhook. Duas trocas de plano rápidas geram
  // duas faturas de proração pagas em sequência — se os dois eventos
  // chegarem fora de ordem, "o último PROCESSADO" (não o
  // cronologicamente mais recente) vencia, aplicando o plano ERRADO.
  // Reproduzido de forma determinística.
  //
  // BUG CORRIGIDO (validação do zero, revisão do fix acima): comparar
  // sub.plan_changed_event_created_at (lido no TOPO desta requisição)
  // e só DEPOIS escrever é um TOCTOU — duas entregas HTTP verdadeiramente
  // concorrentes pro mesmo evento podiam ler o mesmo valor antigo antes
  // de qualquer uma escrever, e a mais lenta venceria mesmo sendo mais
  // antiga. A "reivindicação" (claim) abaixo é um UPDATE ATÔMICO com a
  // condição de ordem embutida no próprio WHERE — o Postgres serializa
  // duas escritas concorrentes na mesma linha, então só uma pode
  // vencer a condição por vez.
  const eventCreatedAt = event.eventCreatedAt ?? 0
  // Lido ANTES da reivindicação: se falhar, o aviso é desfeito e o reenvio da
  // Stripe tenta de novo (depois dela, o reenvio seria descartado).
  const vigente = event.metadata?.plan_id && sub.gateway_subscription_id
    ? await adapter.lerAssinatura?.(sub.gateway_subscription_id)
    : null
  const { data: claimed, error: claimErr } = await supabase
    .from('subscriptions')
    .update({ plan_changed_event_created_at: eventCreatedAt })
    .eq('id', sub.id)
    .or(`plan_changed_event_created_at.is.null,plan_changed_event_created_at.lt.${eventCreatedAt}`)
    .select('id, status')

  // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): o
  // erro do próprio UPDATE atômico nunca era checado — se ele falhasse
  // (timeout, RLS, etc.), `claimed` vinha vazio e caía no ramo "descartar
  // por fora de ordem", que loga um warn e segue até responder 200 —
  // perdendo o evento de entitlement pra sempre em silêncio, exatamente
  // o problema que o catch externo desta rota já trata (linha ~388) mas
  // que nunca chegava até lá porque o erro era engolido aqui antes.
  if (claimErr) {
    console.error(`[Webhook:${gateway}] Falha no claim atômico de plan_changed para sub ${sub.id}:`, claimErr.message)
    // BUG CORRIGIDO (retomada da verificação independente, 2ª rodada de
    // revisão adversarial): o INSERT de idempotência (acima, "só marca
    // como processado quando já sabemos que DÁ pra processar") já tinha
    // comitado sozinho antes deste throw — cada chamada Supabase/PostgREST
    // é sua própria transação. Um reenvio real do gateway pro MESMO
    // eventId batia primeiro na checagem de duplicata do topo desta rota
    // e respondia "já processado" sem nunca tentar o claim de novo,
    // perdendo o entitlement de troca de plano pra sempre já na 1ª
    // retentativa. Apaga a linha de idempotência antes de relançar, pra
    // um retry genuíno do gateway poder reprocessar o evento do zero.
    // BUG CORRIGIDO (re-auditoria, 2026-08-30): a linha de idempotência é
    // gravada com `id = eventKey` (namespaced por gateway, ver topo desta
    // função), mas este rollback ainda apagava por `event.eventId` cru —
    // nunca encontrava a linha (DELETE sem match não gera erro), então o
    // registro "fantasma" permanecia. Um retry genuíno do gateway batia
    // na checagem de duplicata do topo, era descartado como "já
    // processado", e o entitlement da troca de plano se perdia pra
    // sempre em silêncio — exatamente o bug que este rollback existe
    // pra evitar.
    if (eventKey) {
      const { error: rollbackErr } = await supabase.from('webhook_events').delete().eq('id', eventKey)
      if (rollbackErr) console.error(`[Webhook:${gateway}] Failed to roll back idempotency row for event ${event.eventId}:`, rollbackErr.message)
    }
    throw new Error('Failed to claim plan_changed event: ' + claimErr.message)
  }

  // BUG CORRIGIDO (validação do zero, rodada 6): o claim atômico acima só
  // resolvia a ordem entre dois webhooks de plan_changed — mas não olhava
  // pro status ATUAL da assinatura. Um webhook de troca de plano atrasado
  // (ex: chegando depois de um /api/subscriptions/cancel real, entre a
  // leitura de `sub` no topo desta requisição e este ponto) reativava o
  // profiles.subscription_status pra 'active' incondicionalmente,
  // revertendo silenciosamente um cancelamento de verdade.
  //
  // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): a
  // correção acima só excluía o status 'cancelled' — qualquer OUTRO
  // status não-ativo ('past_due', 'expired', 'pending', todos valores
  // reais que subscriptions.status assume) ainda caía no `else` e
  // recebia o entitlement indevidamente (ex: um evento atrasado
  // reativando uma assinatura que já foi marcada 'past_due' por uma
  // renovação recusada, ou 'expired' pelo cron). A checagem precisa ser
  // POSITIVA (só concede se o status capturado no claim for 'active'),
  // não negativa — claimed[0].status vem do próprio UPDATE atômico,
  // então reflete o status real da linha no exato instante do claim, não
  // a leitura desatualizada de `sub`.
  const claimedStatus = claimed?.[0]?.status
  if (!claimed || claimed.length === 0) {
    console.warn(`[Webhook:${gateway}] Discarding out-of-order plan_changed event for sub ${sub.id} (event=${eventCreatedAt}, last applied=${sub.plan_changed_event_created_at})`)
  } else if (claimedStatus !== 'active') {
    console.warn(`[Webhook:${gateway}] Discarding plan_changed entitlement grant for sub ${sub.id} — status at claim time was '${claimedStatus}', not 'active'`)
  } else {
    const planId = event.metadata?.plan_id
    if (planId) {
      const { data: planRow } = await supabase.from('plans').select('id, name').eq('id', planId).maybeSingle()
      if (planRow) {
        let planEnum = 'free'
        if (planRow.name.toLowerCase().includes('premium')) planEnum = 'premium'
        else if (planRow.name.toLowerCase().includes('pro')) planEnum = 'pro'

        // BUG CORRIGIDO (validação do zero, rodada 6, revisão
        // adversarial): entre o claim atômico acima e este ponto existe
        // um round-trip extra (o SELECT em plans logo acima) — não é uma
        // transação, cada chamada Supabase/PostgREST comita sozinha.
        // Nessa janela (curta, mas real e não-zero), um cancelamento
        // genuíno concorrente podia commitar e ser revertido por esta
        // escrita incondicional, exatamente a mesma classe de bug que
        // claimedStatus já tentava fechar, só que reaberta pelo atraso
        // do round-trip. Revalida o status fresco (não o claim antigo)
        // imediatamente antes de escrever — estreita a janela ao mínimo
        // possível em vez de confiar num valor capturado alguns
        // milissegundos atrás.
        const { data: statusFresco } = await supabase
          .from('subscriptions')
          .select('status, current_period_end')
          .eq('id', sub.id)
          .maybeSingle()

        if (statusFresco?.status !== 'active') {
          console.warn(`[Webhook:${gateway}] Descartando concessão de entitlement de plan_changed pra sub ${sub.id} — status mudou pra '${statusFresco?.status}' entre o claim e a escrita`)
        } else {
          // BUG CORRIGIDO (validação do zero, 4ª rodada): plan_expires_at
          // nunca era tocado aqui — ficava preso na data da assinatura
          // ANTERIOR à troca. enforce_plan_expiration() (chamada em toda
          // visita a /painel) rebaixava pra Grátis um assinante pago em
          // dia assim que essa data velha vencesse. sub.current_period_end
          // já é atualizado corretamente por app/api/checkout/route.ts no
          // momento da troca (agora que o bug do campo errado da Stripe
          // também foi corrigido).
          // O aviso pode chegar antes de o checkout gravar o período novo
          // (mensal -> anual): vale a data mais distante entre a linha
          // relida agora e a da própria fatura.
          const fimDoPlano = [statusFresco.current_period_end, event.periodEnd]
            .filter((d): d is string => !!d)
            .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || null
          await supabase.from('profiles').update({
            subscription_status: 'active',
            plan_expires_at: fimDoPlano,
          }).eq('id', sub.user_id)
          const { error: secErr2 } = await supabase
            .from('user_secrets')
            .update({ plan: planEnum, plan_id: planRow.id })
            .eq('id', sub.user_id)
          if (secErr2) console.warn(`[Webhook:${gateway}] Could not update user_secrets on plan_changed (non-critical):`, secErr2.message)
          // O checkout grava a troca na assinatura, menos quando a resposta da
          // Stripe se perdeu: a linha ficava no plano antigo e a renovação, já
          // paga pelo preço novo, devolvia o cliente ao plano antigo.
          if (vigente && vigente.planId === planRow.id) {
            const { error: linhaErr } = await comNovaTentativa(() => supabase.from('subscriptions').update({
              plan: planRow.name, price: vigente.preco, paid_price: vigente.preco, currency: vigente.moeda, billing_cycle: vigente.ciclo,
              ...(vigente.fimDoPeriodo ? { current_period_end: vigente.fimDoPeriodo } : {}),
              promo_first_cycle_pending: false, promo_full_price: null, updated_at: now.toISOString(),
            }).eq('id', sub.id).eq('status', 'active'))
            if (linhaErr) {
              console.error(`[Webhook:${gateway}] Troca de plano paga, mas não gravada na sub ${sub.id}:`, linhaErr.message)
              await logWebhookFailure(supabase, gateway, event.type, 'subscription_update_failed', { subscriptionId: sub.id })
            }
          }
          await reavaliarCotaAnuncios(supabase, sub.user_id, planRow.id)
        }
      } else {
        console.warn(`[Webhook:${gateway}] plan_changed event references unknown plan_id ${planId}`)
      }
    } else {
      console.warn(`[Webhook:${gateway}] plan_changed event without plan_id in metadata — cannot grant entitlement`)
    }
  }
}
