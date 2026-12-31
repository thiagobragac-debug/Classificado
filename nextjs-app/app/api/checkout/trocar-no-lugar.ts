import { NextResponse } from 'next/server'
import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter, GatewayPlan } from '@/lib/gateways'
import { reavaliarCotaAnuncios } from '@/lib/gateways/ad-quota-grace'
import { comNovaTentativa } from '@/lib/gateways/com-nova-tentativa'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { enviarSemBloquear, montarEmailConfirmacao } from '@/lib/emails/subscription-emails'
import { MINIMO_DA_DIFERENCA, nivelDoPlano } from '@/lib/pricing/diferenca-de-plano'
import type { ERRORS } from './textos'

interface Troca {
  supabase: ReturnType<typeof createAdminClient>
  adapter: GatewayAdapter
  gatewayName: string
  gatewayPlan: GatewayPlan
  user: { id: string; email?: string }
  plan: { id: string; name: string }
  cycle: 'monthly' | 'annual'
  currency: string
  lang: 'pt' | 'es'
  checkoutId: string
  tx: (typeof ERRORS)['pt' | 'es']
  /** A assinatura que muda de plano. */
  existingActiveSub: { id: string; status: string; plan: string; billing_cycle: string; gateway_subscription_id: string | null; current_period_end: string | null }
  /** A linha criada só para travar cliques repetidos. */
  phantomSub: { id: string }
  appliedCoupon: { id: string } | null
  finalPrice: number
  prorate: boolean
  pagoNoCiclo: number
  cobraDiferenca: boolean
  diferenca: number
}

const destinoDe = (plano: string, ciclo: string) => `${plano}|${ciclo}`

/** Diferenças que saíram do cartão sem o plano mudar: a resposta se perdeu, ou o servidor caiu no meio. */
async function pagasSemAplicar({ supabase, adapter, existingActiveSub }: Pick<Troca, 'supabase' | 'adapter' | 'existingActiveSub'>) {
  const pagas = await adapter.diferencasPagas?.(existingActiveSub.gateway_subscription_id!) ?? []
  // Se a assinatura já está no plano comprado, aquele pagamento valeu.
  const suspeitas = pagas.filter(p => p.destino !== destinoDe(existingActiveSub.plan, existingActiveSub.billing_cycle))
  if (!suspeitas.length) return []
  const { data, error } = await supabase.from('subscriptions').select('id').in('id', suspeitas.map(p => p.chave)).eq('status', 'switch_applied')
  if (error) throw new Error(`falha ao conferir as diferenças já usadas: ${error.message}`)
  const usadas = new Set((data || []).map((l: { id: string }) => l.id))
  return suspeitas.filter(p => !usadas.has(p.chave))
}

//
// Quando dá pra trocar a MESMA assinatura na Stripe (gateway atual e
// antigo são os dois Stripe), usa o suporte nativo de proration dela —
// é o único gateway com essa API pronta. Upgrade cobra a diferença
// proporcional agora (proration_behavior=always_invoice), downgrade só
// aplica o preço novo na próxima fatura, sem cobrar nem creditar nada
// agora (proration_behavior=none) — o `prorate` abaixo é essa decisão,
// baseada em qual preço é maior.
//
// Pros demais gateways (sem essa API) ou troca entre gateways
// diferentes, cai no caminho antigo: cancela a assinatura anterior e
// cria uma nova.
//
// BUG CORRIGIDO (validação do zero, 4ª rodada): um cupom de 100% off
// aplicado numa troca nativa entrava aqui com finalPrice=0 e
// proration_behavior=always_invoice (upgrade) gravava unit_amount=0
// como preço RECORRENTE PERMANENTE da assinatura na Stripe — sem
// nenhum mecanismo de restaurar o preço depois. Confirmado ao vivo.
// Excluir finalPrice<=0 daqui empurra pro caminho de baixo (cancela a
// assinatura antiga de verdade + bypass local), que é o mesmo
// tratamento que uma assinatura nova com cupom 100% já recebe.
// BUG CORRIGIDO (validação do zero, rodada 6): Mercado Pago, Pagar.me e
// Asaas ganharam updateSubscriptionPlan nesta rodada, mas nenhum deles
// tem conceito de proração (não dá pra cobrar a diferença de upgrade na
// hora como a Stripe faz) — por isso só entram aqui em DOWNGRADE
// (!prorate). Upgrade nessas 3 gateways continua no fallback de
// cancelar+recriar abaixo, que já cobra o preço cheio na hora (mesmo
// comportamento de sempre, não piorou nem melhorou nesta rodada).
// A decisão (trocaNoLugar, acima) vem de lib/gateways/index.ts, fonte única.
//
// BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
// uma assinatura Stripe (e o item de preço dela) fica travada na moeda da
// 1ª cobrança — a API rejeita de verdade um items[0][price_data][currency]
// diferente do já estabelecido ("The price specified only supports `brl`.
// This doesn't match the expected currency: `usd`."), confirmado ao vivo
// trocando PRO/USD -> Premium/BRL numa assinatura Stripe já existente.
// gatewaySuportaTrocaNativa não olhava pra moeda — todo cliente
// internacional trocando entre um plano com price_usd cadastrado e um
// sem (ou entre dois com price_usd em moedas diferentes) caía num 502
// determinístico ("Não foi possível trocar de plano"), preso pra sempre
// nessa combinação até um admin igualar a moeda dos dois planos: mesmo
// erro em toda nova tentativa, sem fallback. Quando a moeda muda, isto
// não é mais "atualizar a mesma assinatura" — é uma assinatura NOVA (que
// o fallback de cancelar-e-criar abaixo já sabe fazer, criando Customer/
// Product novos na moeda certa), então basta excluir esse caso da
// elegibilidade nativa em vez de tentar e falhar.
export async function trocarNoLugar({
  supabase, adapter, gatewayName, gatewayPlan, user, plan, cycle, currency, lang, checkoutId, tx,
  existingActiveSub, phantomSub, appliedCoupon, finalPrice, prorate, pagoNoCiclo, cobraDiferenca, diferenca,
}: Troca): Promise<NextResponse> {
  try {
    if (appliedCoupon) {
      const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
      if (rpcErr || success === false) {
        await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
        return NextResponse.json({ error: tx.couponLimitReachedRace }, { status: 400 })
      }
    }

    // BUG CORRIGIDO (validação de 2026-08-26): checkoutId (UUID que o
    // CheckoutModal gera por abertura do modal) como nonce de
    // idempotência — ver comentário em lib/gateways/types.ts.
    const idNoGateway = existingActiveSub.gateway_subscription_id!
    // O que uma tentativa anterior já cobrou é descontado desta. Sem conseguir conferir, nada é cobrado.
    let aproveitadas = diferenca > 0 ? await pagasSemAplicar({ supabase, adapter, existingActiveSub }) : []
    const jaPago = aproveitadas.reduce((t, p) => t + p.valor, 0)
    const falta = Math.round((diferenca - jaPago) * 100) / 100
    const cobrarAgora = falta >= MINIMO_DA_DIFERENCA ? falta : 0
    if (cobrarAgora > 0) {
      try {
        await adapter.cobrarDiferenca!(idNoGateway, cobrarAgora, `Diferença para o plano ${plan.name}`, checkoutId, destinoDe(plan.name, cycle))
      } catch (err) {
        if ((err as { declined?: boolean } | undefined)?.declined === true) throw err
        // Resposta perdida: o cartão pode ter sido cobrado. Quem sabe é a operadora.
        const agora = await pagasSemAplicar({ supabase, adapter, existingActiveSub }).catch(() => [])
        if (!agora.some(p => p.chave === checkoutId)) {
          await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_difference_unconfirmed', { subscriptionId: existingActiveSub.id })
          throw err
        }
        aproveitadas = agora
      }
    }
    const trocarPreco = () => adapter.updateSubscriptionPlan!(idNoGateway, gatewayPlan, prorate, checkoutId)
    // Depois de cobrar a diferença não dá para voltar atrás: o plano é liberado mesmo que
    // o preço das próximas cobranças não tenha mudado, e a equipe é avisada.
    const switchResult: { currentPeriodEnd?: string } = !cobraDiferenca ? await trocarPreco() : await trocarPreco().catch(trocarPreco).catch(async (err: unknown) => {
      if (diferenca <= 0) throw err
      console.error(`[Checkout] Diferença cobrada, mas o preço da sub ${existingActiveSub.id} não mudou no gateway:`, (err as Error | undefined)?.message || err)
      await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_price_update_failed', { subscriptionId: existingActiveSub.id })
      return {}
    })

    // BUG CORRIGIDO (validação do zero, rodada 6): condiciona o UPDATE ao
    // status ainda ser o mesmo lido no topo desta requisição — fecha a
    // mesma janela TOCTOU já corrigida em /api/subscriptions/cancel (um
    // cancel concorrente rodando entre a leitura de existingActiveSub no
    // topo desta requisição e este ponto). A chamada ao gateway já
    // aconteceu (não dá pra desfazer de forma simples), então zero
    // linhas afetadas aqui só vira um log — precisa de revisão manual,
    // não bloqueia a resposta de sucesso pro usuário.
    // BUG CORRIGIDO (achado ao vivo, varredura de segurança/
    // confiabilidade, 2026-09-24): hardcoded pra 'active' — desde que
    // existingActiveSub passou a incluir 'past_due' (mesma correção,
    // ver comentário acima), esse guard sempre achava 0 linhas quando a
    // assinatura original era 'past_due' (nunca virou 'active' antes),
    // disparando o log de "revisão manual" numa condição normal, não
    // numa corrida real. Usa o status realmente lido, não um literal.
    const { data: switchUpdateResult, error: gravarErr } = await comNovaTentativa(() => supabase.from('subscriptions').update({
      plan: plan.name,
      price: finalPrice,
      currency,
      billing_cycle: cycle,
      // Só a subida cobra agora; na descida o ciclo atual foi pago pelo preço antigo.
      paid_price: prorate ? finalPrice : pagoNoCiclo,
      // BUG CORRIGIDO (validação do zero, 3ª rodada): current_period_end
      // nunca era atualizado aqui — ficava com o valor da assinatura
      // anterior à troca, o que é especialmente errado numa troca de
      // CICLO (mensal↔anual), que a Stripe realinha de verdade.
      ...(switchResult.currentPeriodEnd ? { current_period_end: switchResult.currentPeriodEnd } : {}),
      // BUG CRÍTICO CORRIGIDO (revisão adversarial, 27/set/2026): sem
      // isto, uma troca de plano nativa (upgrade/downgrade) dentro do 1o
      // ciclo promocional do plano ANTIGO herdava promo_first_cycle_
      // pending=true e promo_full_price do plano antigo — o webhook/cron
      // de reajuste então reprecificava o plano NOVO com o preço cheio
      // do plano ANTIGO, pra sempre (ex.: troca PRO->Premium com o
      // desconto do PRO ainda pendente fazia o Premium ser reajustado
      // pro preço cheio do PRO). A promoção nunca se aplica a uma troca
      // de plano (promoAtiva já exige !isPlanSwitch, ver linha 315) —
      // qualquer promoção pendente do plano antigo é encerrada aqui.
      promo_first_cycle_pending: false,
      promo_full_price: null,
      updated_at: new Date().toISOString(),
    }).eq('id', existingActiveSub.id).eq('status', existingActiveSub.status).select('id'))

    // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): a
    // guarda abaixo detectava a corrida (0 linhas afetadas — outra
    // operação, ex. um cancelamento concorrente, já mudou o status dessa
    // assinatura) mas o bloco de sincronização de downgrade rodava
    // incondicionalmente mesmo assim, sobrescrevendo profiles/
    // user_secrets por cima do que a outra operação acabou de gravar.
    // Detectar a corrida sem impedir a escrita seguinte não protegia
    // nada — reproduzido em cenário de downgrade concorrente com
    // cancelamento. Guarda agora bloqueia o bloco de entitlement inteiro.
    const trocaAplicadaComSeguranca = !!switchUpdateResult && switchUpdateResult.length > 0
    // Sem a gravação, a compra NÃO é marcada como usada e o cliente não ouve que deu certo: a
    // nova tentativa encontra a diferença já paga (pagasSemAplicar) e não a cobra outra vez.
    if (!trocaAplicadaComSeguranca) {
      await logWebhookFailure(supabase, gatewayName, 'checkout', 'entitlement_update_failed', { subscriptionId: existingActiveSub.id, plano: plan.name, valor: cobrarAgora })
      throw new Error(`troca feita na operadora, mas não gravada na assinatura ${existingActiveSub.id}: ${gravarErr?.message ?? 'o status mudou no meio da troca'}`)
    }

    // Quando o plano novo passa a valer (regra do dono, 30/12/2026):
    // - descer: só na renovação, que lê subscriptions.plan. Até lá vale o que foi pago;
    // - subir na Stripe: quando o aviso da fatura da diferença chega (plan_changed);
    // - subir na Pagar.me: agora, porque a diferença acabou de ser paga.
    if (cobraDiferenca) {
      const liberar = () => supabase.from('user_secrets').update({ plan: nivelDoPlano(plan.name), plan_id: plan.id }).eq('id', user.id)
      await supabase.from('profiles').update({
        subscription_status: 'active',
        plan_expires_at: switchResult.currentPeriodEnd || existingActiveSub.current_period_end || null,
      }).eq('id', user.id)
      let { error: liberarErr } = await liberar()
      if (liberarErr) ({ error: liberarErr } = await liberar())
      if (liberarErr) {
        console.error(`[Checkout] Diferença paga, mas o plano não foi liberado para a sub ${existingActiveSub.id}:`, liberarErr.message)
        await logWebhookFailure(supabase, gatewayName, 'checkout', 'entitlement_update_failed', { subscriptionId: existingActiveSub.id })
      }
      await reavaliarCotaAnuncios(supabase, user.id, plan.id)
      if (diferenca > 0 && user.email) {
        const fim = switchResult.currentPeriodEnd || existingActiveSub.current_period_end
        await enviarSemBloquear(user.email, montarEmailConfirmacao({
          plano: plan.name, ciclo: cycle, valorPago: jaPago + cobrarAgora, moeda: currency,
          proximaCobranca: fim ? new Date(fim) : null, idioma: lang,
        }), `diferença de plano da assinatura ${existingActiveSub.id}`)
      }
    }

    // BUG CORRIGIDO (validação do zero, 4ª rodada — CRÍTICO): este
    // bloco fazia DELETE do lock aqui, reabrindo a PK checkoutId pra um
    // INSERT futuro. Um retry genuíno com o MESMO checkoutId depois do
    // sucesso (ex.: resposta perdida por timeout, exatamente o cenário
    // que motivou o design deste lock) passava pelo INSERT sem
    // conflito, achava existingActiveSub.plan já igual ao alvo
    // (isPlanSwitch=false) e caía em createSubscription — que SEMPRE
    // cria Customer+Subscription novos e cobra na hora. Confirmado ao
    // vivo, 3x de forma independente: segunda assinatura Stripe real
    // criada e cobrada, assinatura original ficando ativa em paralelo.
    // Marcar como status terminal (em vez de apagar) mantém a PK
    // ocupada pra sempre — um retry com o mesmo checkoutId esbarra de
    // novo no 23505, como deveria.
    const { error: marcaErr } = await comNovaTentativa(() => supabase.from('subscriptions').update({
      status: 'switch_applied',
      updated_at: new Date().toISOString(),
    }).eq('id', phantomSub.id))
    if (marcaErr) await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_difference_not_marked', { subscriptionId: existingActiveSub.id })
    // Uma tentativa antiga pode ter cobrado mais do que falta hoje (o ciclo andou): a sobra é do cliente.
    const sobra = Math.round((aproveitadas.reduce((t, p) => t + p.valor, 0) - diferenca) * 100) / 100
    if (diferenca > 0 && sobra >= MINIMO_DA_DIFERENCA) {
      await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_difference_excess', { subscriptionId: existingActiveSub.id, valor: sobra })
    }
    // As cobranças de tentativas anteriores também ficam usadas: não descontam de novo na próxima subida.
    const outras = aproveitadas.filter(p => p.chave !== checkoutId)
    if (outras.length) {
      const { error } = await supabase.from('subscriptions').upsert(outras.map(p => ({
        id: p.chave, user_id: user.id, plan: plan.name, gateway: gatewayName, billing_cycle: cycle, status: 'switch_applied',
        current_period_start: new Date().toISOString(), price: finalPrice, currency, updated_at: new Date().toISOString(),
      })))
      if (error) {
        console.error(`[Checkout] Diferença anterior aproveitada, mas não marcada como usada (sub ${existingActiveSub.id}):`, error.message)
        await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_difference_not_marked', { subscriptionId: existingActiveSub.id })
      }
    }

    return NextResponse.json({
      success: true,
      checkoutUrl: null,
      gateway: gatewayName,
      sessionId: null,
      planSwitch: true,
      prorated: prorate,
    })
  } catch (switchErr) {
    if (appliedCoupon) {
      await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
    }
    await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
    // BUG CORRIGIDO (validação de 2026-08-26): switchErr.message tinha
    // o corpo cru da resposta de erro da Stripe concatenado direto no
    // JSON devolvido ao cliente — incluía request_log_url (link do
    // dashboard interno da Stripe) e o account ID do merchant. Loga o
    // detalhe completo só no servidor; devolve mensagem genérica.
    console.error('[Checkout] Failed to switch plan on existing subscription:', (switchErr as Error).message)
    // Recusa definitiva (ex.: fatura de proração recusada): 402, pro
    // modal rotacionar o checkoutId (a nonce de idempotência do update é
    // derivada dele). Falha ambígua (rede/5xx) continua 502.
    if ((switchErr as { declined?: boolean } | undefined)?.declined === true) {
      return NextResponse.json({ error: tx.planSwitchDeclined }, { status: 402 })
    }
    return NextResponse.json({ error: tx.planSwitchFailed }, { status: 502 })
  }
}
