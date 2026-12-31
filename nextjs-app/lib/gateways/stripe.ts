import crypto from 'crypto'
import { GatewayAdapter, WebhookEvent, GatewayDeclinedError, recusadoPeloGateway } from './types'
import { assinaturaConfere, timestampRecente } from './signature'

interface LinhaStripe { amount?: number; proration?: boolean; period?: { end?: number }; parent?: { subscription_item_details?: { proration?: boolean }; invoice_item_details?: { proration?: boolean } } }

/** Campos da fatura usados aqui. */
interface FaturaStripe {
  lines?: { data?: LinhaStripe[] }
  parent?: { subscription_details?: { subscription?: string; metadata?: { subscription_id?: string } } }
  subscription?: string
  billing_reason?: string
  status_transitions?: { paid_at?: number }
  created?: number
}
type FaturaPaga = FaturaStripe & { id: string; amount_paid?: number }

// Fatura de troca de plano: a linha do plano novo termina no fim do período novo.
function fimDoPeriodoDaFatura(fatura: FaturaStripe | null | undefined): string | undefined {
  const fins = (fatura?.lines?.data || []).map((l: { period?: { end?: number } }) => Number(l?.period?.end)).filter((n: number) => n > 0)
  return fins.length ? new Date(Math.max(...fins) * 1000).toISOString() : undefined
}

// Mudar de mensal para anual abre um ciclo novo e o cobra inteiro na fatura da troca; subir de
// plano no mesmo ciclo só cobra a diferença (toda linha é proração).
const ehProporcional = (l: LinhaStripe) => l.proration ?? l.parent?.subscription_item_details?.proration ?? l.parent?.invoice_item_details?.proration
const cobraCicloNovo = (f: FaturaStripe) => (f.lines?.data || []).some(l => Number(l.amount) > 0 && ehProporcional(l) === false)

export function stripeAdapter(secretKey: string): GatewayAdapter {
  // Desde a API 'basil' a cobrança não aponta mais para a fatura: o caminho é
  // payment_intent -> invoice_payments -> invoice. Falha de rede/5xx lança, para a
  // Stripe reenviar o evento em vez de perdê-lo.
  const lerStripe = async (caminho: string) => {
    const r = await fetch(`https://api.stripe.com/v1/${caminho}`, { headers: { 'Authorization': `Bearer ${secretKey}` } })
    if (r.status === 404) return null
    if (!r.ok) throw new Error(`Stripe: falha ao ler ${caminho.split('?')[0]} (HTTP ${r.status})`)
    return r.json()
  }
  const faturaDoPagamento = async (paymentIntent: unknown): Promise<FaturaStripe | null> => {
    const pi = typeof paymentIntent === 'string' ? paymentIntent : (paymentIntent as { id?: string } | null | undefined)?.id
    if (!pi) return null
    const q = new URLSearchParams({ 'payment[type]': 'payment_intent', 'payment[payment_intent]': pi, limit: '1' })
    const lista = await lerStripe(`invoice_payments?${q}`)
    const inv = lista?.data?.[0]?.invoice
    const id = typeof inv === 'string' ? inv : inv?.id
    return id ? lerStripe(`invoices/${id}`) : null
  }

  return {
    name: 'stripe',
    adiaPrimeiraCobranca: true,
    async createSubscription(plan, user, paymentData, subscriptionId) {
      if (paymentData.method !== 'card' || !paymentData.gatewayToken) {
        throw new Error('Stripe integration here requires a valid payment method token.')
      }

      // 1. Get PaymentMethod ID (from Stripe Elements confirmSetup)
      const pmId = paymentData.gatewayToken

      // 2. Create Customer
      // Idempotency-Key em toda chamada de criação, não só na última do fluxo
      // (achado de auditoria contra a doc de idempotência da Stripe): sem ela,
      // uma conexão que cai entre a Stripe criar o Customer e a resposta
      // chegar aqui faria o app tentar de novo e falhar, porque o PaymentMethod
      // já ficou anexado ao Customer da tentativa anterior.
      //
      // As chaves são estáveis por checkoutId (retentativa AMBÍGUA -- rede
      // caiu depois de a Stripe cobrar -- devolve a assinatura já criada em
      // vez de cobrar de novo). Depois de uma recusa DEFINITIVA a rota
      // responde 402 e o modal gera um checkoutId novo (ver
      // GatewayDeclinedError em types.ts).
      const custIdempotencyKey = `stripe_cust_${subscriptionId}`

      const custParams = new URLSearchParams()
      if (user.email) custParams.append('email', user.email)
      custParams.append('name', user.name || 'User')
      custParams.append('payment_method', pmId)
      custParams.append('invoice_settings[default_payment_method]', pmId)

      const custRes = await fetch('https://api.stripe.com/v1/customers', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': custIdempotencyKey,
        },
        body: custParams.toString()
      })
      if (!custRes.ok) {
        const detalhe = `Stripe erro ao criar cliente: ${await custRes.text()}`
        throw recusadoPeloGateway(custRes.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      const customer = await custRes.json()

      // 3. Create a Product for this subscription's price_data.
      //
      // BUG CRÍTICO CORRIGIDO: o código enviava
      // items[0][price_data][product_data][name], mas price_data.product_data
      // não existe na API de Subscriptions — só em Checkout Sessions. O único
      // campo que a Subscriptions API aceita ali é price_data.product
      // (obrigatório), o ID de um Product já existente. Sem ele, TODO
      // POST /v1/subscriptions falhava por parâmetro obrigatório ausente —
      // nenhuma assinatura via Stripe conseguia ser criada.
      //
      // Um Product não pode ser pré-criado por plano porque o preço final
      // varia por checkout (cupom de desconto é aplicado em
      // app/api/checkout/route.ts antes de chegar aqui) — então criamos um
      // Product dedicado por assinatura, com o mesmo Idempotency-Key do
      // checkout para não duplicar em caso de retry.
      const prodParams = new URLSearchParams()
      prodParams.append('name', plan.name)
      const prodRes = await fetch('https://api.stripe.com/v1/products', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `stripe_prod_${subscriptionId}`,
        },
        body: prodParams.toString()
      })
      if (!prodRes.ok) {
        throw new Error(`Stripe erro ao criar produto: ${await prodRes.text()}`)
      }
      const product = await prodRes.json()

      // 4. Create Subscription
      const subParams = new URLSearchParams()
      subParams.append('customer', customer.id)
      // BUG CORRIGIDO (achado ao vivo, 2026-09-01): moeda vinha hardcoded em
      // 'brl' — todo cliente internacional era cobrado em Real, convertido
      // pela bandeira do cartão dele na taxa/spread dela, sem preço
      // "nativo" nenhum. plan.currency vem de app/api/checkout/route.ts,
      // que escolhe price_usd (cadastrado no admin, ver
      // app/(admin)/admin/planos/page.tsx) quando o gateway é Stripe e o
      // usuário é internacional; cai pra 'brl' quando price_usd não está
      // configurado (comportamento antigo preservado).
      subParams.append('items[0][price_data][currency]', (plan.currency || 'brl').toLowerCase())
      subParams.append('items[0][price_data][product]', product.id)
      subParams.append('items[0][price_data][recurring][interval]', plan.billingCycle === 'annual' ? 'year' : 'month')
      const priceInCents = Math.round(plan.price * 100)
      subParams.append('items[0][price_data][unit_amount]', priceInCents.toString())

      subParams.append('metadata[user_id]', user.id)
      subParams.append('metadata[plan_id]', plan.id)
      subParams.append('metadata[billing_cycle]', plan.billingCycle)
      subParams.append('metadata[subscription_id]', subscriptionId)
      // BUG CRÍTICO CORRIGIDO (achado ao vivo, 03/out/2026): sem isto o
      // padrão da Stripe é allow_incomplete -- um cartão que anexa mas é
      // recusado na 1ª cobrança (ou que exige 3DS) devolvia HTTP 200 com a
      // assinatura 'incomplete', e o checkout respondia sucesso a um cliente
      // que nunca pagou (linha local 'pending' para sempre, cupom gasto).
      // error_if_incomplete faz a Stripe responder 402 e NÃO criar a
      // assinatura quando a 1ª fatura não pode ser paga.
      subParams.append('payment_behavior', 'error_if_incomplete')
      if (plan.primeiraCobranca) subParams.append('trial_end', String(Math.floor(new Date(plan.primeiraCobranca).getTime() / 1000)))

      // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
      // a chave era `user+plano+token`, sem nenhum identificador por
      // TENTATIVA — diferente de Customer/Product logo acima, que já usam
      // `subscriptionId` (o checkoutId, único por abertura do modal/retry
      // genuíno da mesma tentativa). Reassinar o MESMO plano com o mesmo
      // PaymentMethod depois de cancelar (ou o fallback de troca de
      // gateway/moeda escolhendo de novo um plano já tentado antes) reusava
      // essa mesma chave: se os parâmetros da nova tentativa divergiam
      // (moeda, por ex.), a Stripe recusava com idempotency_error;
      // reproduzido ao vivo. Se fossem idênticos, a Stripe devolveria a
      // resposta em CACHE da tentativa anterior — risco pior, de mascarar
      // uma cobrança nova como sucesso sem cobrar de verdade. Mesma classe
      // de bug já corrigida em updateSubscriptionPlan (nonce por tentativa
      // via checkoutId) — nunca replicada aqui. `subscriptionId` sozinho já
      // é suficiente: um retry genuíno da MESMA tentativa (conexão caiu,
      // client reenvia) reusa o mesmo checkoutId e continua idempotente; uma
      // tentativa nova sempre tem um checkoutId novo.
      const idempotencyKey = `stripe_sub_${subscriptionId}`

      const response = await fetch('https://api.stripe.com/v1/subscriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey
        },
        body: subParams.toString()
      })

      if (!response.ok) {
        const detalhe = `Stripe erro na assinatura: ${await response.text()}`
        // 4xx (inclui 402 card_error do error_if_incomplete): recusa definitiva.
        throw recusadoPeloGateway(response.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }

      const subscription = await response.json()

      // Rede de segurança além do error_if_incomplete: nunca tratar uma
      // assinatura que não nasceu paga como sucesso.
      if (['incomplete', 'incomplete_expired', 'unpaid', 'past_due'].includes(subscription.status)) {
        try {
          await fetch(`https://api.stripe.com/v1/subscriptions/${subscription.id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${secretKey}` } })
        } catch { /* melhor esforço */ }
        throw new GatewayDeclinedError(`Stripe: primeira cobrança não confirmada (status=${subscription.status})`)
      }

      return { checkoutUrl: '', sessionId: subscription.id, gatewaySubscriptionId: subscription.id, gatewayCustomerId: customer.id }
    },
    
    // Consulta a fatura que a troca geraria (create_preview não cria nada). É só para a tela:
    // qualquer falha devolve null e ela avisa da cobrança sem dizer o valor.
    async previsaoDaTroca(gatewaySubscriptionId, plan) {
      try {
        const opcoes = { headers: { 'Authorization': `Bearer ${secretKey}` }, signal: AbortSignal.timeout(5000) }
        const s = await fetch(`https://api.stripe.com/v1/subscriptions/${gatewaySubscriptionId}`, opcoes)
        const item = s.ok ? (await s.json()).items?.data?.[0] : null
        const produto = item?.price?.product
        if (!item?.id || !produto) return null
        const p = new URLSearchParams({
          subscription: gatewaySubscriptionId,
          'subscription_details[items][0][id]': item.id,
          'subscription_details[items][0][price_data][currency]': (plan.currency || 'brl').toLowerCase(),
          'subscription_details[items][0][price_data][product]': typeof produto === 'string' ? produto : produto.id,
          'subscription_details[items][0][price_data][recurring][interval]': plan.billingCycle === 'annual' ? 'year' : 'month',
          'subscription_details[items][0][price_data][unit_amount]': Math.round(plan.price * 100).toString(),
          'subscription_details[proration_behavior]': 'always_invoice',
        })
        const r = await fetch('https://api.stripe.com/v1/invoices/create_preview', {
          ...opcoes, method: 'POST', headers: { ...opcoes.headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: p.toString(),
        })
        const valor = r.ok ? (await r.json()).amount_due : null
        return typeof valor === 'number' ? valor / 100 : null
      } catch {
        return null
      }
    },

    async updateSubscriptionPlan(gatewaySubscriptionId, plan, prorate, idempotencyNonce) {
      // 1. Busca a assinatura real pra achar o item a trocar (subscriptions
      // têm 1 item só neste app, mas a API sempre exige o id do item).
      const getRes = await fetch(`https://api.stripe.com/v1/subscriptions/${gatewaySubscriptionId}`, {
        headers: { 'Authorization': `Bearer ${secretKey}` }
      })
      if (!getRes.ok) {
        throw new Error(`Stripe erro ao buscar assinatura: ${await getRes.text()}`)
      }
      const existingSub = await getRes.json()
      const itemId = existingSub.items?.data?.[0]?.id
      if (!itemId) {
        throw new Error('Stripe: assinatura existente sem item — não é possível trocar o preço.')
      }

      // 2. Cria um Product novo pro plano novo (preço final varia por
      // cupom, mesma razão de createSubscription não reaproveitar Products).
      const prodParams = new URLSearchParams()
      prodParams.append('name', plan.name)
      const prodRes = await fetch('https://api.stripe.com/v1/products', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `stripe_prod_update_${idempotencyNonce}`,
        },
        body: prodParams.toString()
      })
      if (!prodRes.ok) {
        throw new Error(`Stripe erro ao criar produto: ${await prodRes.text()}`)
      }
      const product = await prodRes.json()

      // 3. Atualiza a assinatura existente com o preço novo no MESMO item —
      // troca de plano continua sendo 1 assinatura só na Stripe, não duas.
      // proration_behavior é o que decide upgrade (cobra agora) vs
      // downgrade (só na próxima fatura) — documentado na interface.
      const updateParams = new URLSearchParams()
      updateParams.append('items[0][id]', itemId)
      updateParams.append('items[0][price_data][currency]', (plan.currency || 'brl').toLowerCase())
      updateParams.append('items[0][price_data][product]', product.id)
      updateParams.append('items[0][price_data][recurring][interval]', plan.billingCycle === 'annual' ? 'year' : 'month')
      updateParams.append('items[0][price_data][unit_amount]', Math.round(plan.price * 100).toString())
      updateParams.append('proration_behavior', prorate ? 'always_invoice' : 'none')
      // Achado pela revisão adversarial (03/out/2026): sem payment_behavior o
      // padrão é allow_incomplete -- um upgrade cuja fatura de proração é
      // recusada voltava HTTP 200 (assinatura past_due já com o preço novo) e
      // o checkout gravava a troca como sucesso. error_if_incomplete faz a
      // Stripe responder 402 e NÃO aplicar a mudança.
      if (prorate) updateParams.append('payment_behavior', 'error_if_incomplete')
      updateParams.append('metadata[plan_id]', plan.id)
      // BUG CORRIGIDO (validação de 2026-08-26, 3ª rodada): faltava sincronizar
      // metadata[billing_cycle] aqui — createSubscription já grava isso na
      // criação, mas trocar de ciclo (mensal↔anual) via update deixava o
      // metadata da Stripe com o valor da criação original.
      updateParams.append('metadata[billing_cycle]', plan.billingCycle)

      const updateRes = await fetch(`https://api.stripe.com/v1/subscriptions/${gatewaySubscriptionId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `stripe_sub_update_${idempotencyNonce}`,
        },
        body: updateParams.toString()
      })
      if (!updateRes.ok) {
        // 4xx (inclui a fatura de proração recusada, 402) é definitivo: o
        // cliente rotaciona o checkoutId, senão a nonce de idempotência acima
        // devolveria a mesma recusa em cache a cada nova tentativa.
        const detalhe = `Stripe erro ao trocar plano da assinatura: ${await updateRes.text()}`
        throw recusadoPeloGateway(updateRes.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      const updated = await updateRes.json()
      // BUG CORRIGIDO (validação do zero, 4ª rodada): a "correção" da 3ª
      // rodada lia updated.current_period_end (nível raiz do objeto
      // Subscription) — mas nesta versão de API da Stripe (a mesma migração
      // "basil e além" que este arquivo já trata para invoice.subscription
      // em validateWebhook) esse campo não existe mais na raiz, só em
      // items.data[0].current_period_end. Confirmado ao vivo, 5x de forma
      // independente: o campo lido era sempre undefined, current_period_end
      // nunca sincronizava de verdade — a correção era um no-op silencioso.
      const currentPeriodEndRaw = updated.items?.data?.[0]?.current_period_end
      const currentPeriodEnd = currentPeriodEndRaw
        ? new Date(currentPeriodEndRaw * 1000).toISOString()
        : undefined
      return { gatewaySubscriptionId: updated.id, currentPeriodEnd }
    },

    // F13: valor recorrente vigente do item (centavos -> unidade principal).
    async getSubscriptionPrice(gatewaySubscriptionId) {
      const r = await fetch(`https://api.stripe.com/v1/subscriptions/${gatewaySubscriptionId}`, { headers: { 'Authorization': `Bearer ${secretKey}` } })
      if (!r.ok) return null
      const s = await r.json()
      const cents = s.items?.data?.[0]?.price?.unit_amount
      return typeof cents === 'number' ? cents / 100 : null
    },

    async validateWebhook(body, headers, secret) {
      const sigHeader = headers['stripe-signature']
      if (!sigHeader) throw new Error('Missing Stripe signature')
      
      const parts = sigHeader.split(',').reduce((acc, part) => {
        const [key, value] = part.split('=')
        if (key && value) acc[key.trim()] = value.trim()
        return acc
      }, {} as Record<string, string>)
      
      if (!secret) {
        throw new Error('Stripe webhook secret not configured. Rejecting webhook.')
      }
      
      // O timestamp faz parte do payload assinado, então não pode ser forjado
      // sem o secret — mas uma requisição legítima capturada continuaria válida
      // para sempre se ninguém checasse a idade dela.
      if (!timestampRecente(parts.t)) {
        throw new Error('Stripe webhook timestamp outside tolerance (replay)')
      }

      const payload = `${parts.t}.${body}`
      const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex')
      // F85 (auditoria 12/out/2026): durante a rotação do segredo de webhook a Stripe
      // envia VÁRIAS assinaturas v1 no mesmo cabeçalho (uma por segredo ativo). O
      // reduce acima guardava só a última, então um evento legítimo assinado pelo
      // segredo antigo-ainda-válido era rejeitado. Aceita se QUALQUER v1 conferir.
      const assinaturasV1 = sigHeader.split(',').map(p => p.trim()).filter(p => p.startsWith('v1=')).map(p => p.slice(3))
      if (!assinaturasV1.some(v1 => assinaturaConfere(expectedSig, v1))) {
        throw new Error('Invalid Stripe signature')
      }
      
      const event = JSON.parse(body)
      // Declare obj early — needed inside if/else branches (e.g., billing_reason check)
      const obj = event.data?.object || {}
      let type: WebhookEvent['type'] = 'unknown'

      // Estorno TOTAL ou contestação (2026-12-25): antes eram ignorados e o cliente
      // recebia o dinheiro de volta mantendo o plano. Estorno parcial
      // (refunded=false) e consulta prévia do banco (warning_*, sem retirada de
      // valor) não encerram nada.
      if (
        (event.type === 'charge.refunded' && obj.refunded === true) ||
        (event.type === 'charge.dispute.created' && !String(obj.status || '').startsWith('warning_'))
      ) {
        const fatura = await faturaDoPagamento(obj.payment_intent)
        const subId = fatura?.parent?.subscription_details?.subscription || fatura?.subscription
        // Sem fatura de assinatura, ou só a diferença de uma troca de plano: não é
        // o pagamento do ciclo.
        const doCiclo = !!subId && (fatura!.billing_reason !== 'subscription_update' || cobraCicloNovo(fatura!))
        const pagoEm = fatura?.status_transitions?.paid_at || fatura?.created
        return {
          type: doCiclo ? 'payment.refunded' : subId ? 'difference.refunded' : 'unknown',
          eventId: event.id,
          gatewaySubscriptionId: subId || '',
          externalReference: fatura?.parent?.subscription_details?.metadata?.subscription_id,
          ...(event.type === 'charge.dispute.created' ? { contestacao: true } : {}),
          ...(pagoEm ? { paidAt: new Date(pagoEm * 1000).toISOString() } : {}),
          raw: event,
        }
      }

      // checkout.session.completed nunca é disparado por este código: em
      // lugar nenhum é criada uma Checkout Session (o fluxo é Setup Intent +
      // Subscription direto). Mantido por segurança caso um fluxo futuro
      // passe a usar Checkout, mas hoje é inalcançável.
      if (event.type === 'checkout.session.completed') {
        type = 'subscription.activated'
      } else if (event.type === 'invoice.payment_succeeded') {
        const billingReason = obj.billing_reason
        if (billingReason === 'subscription_create' && obj.amount_paid === 0) {
          // Fatura zerada de quem começou com dias já pagos: não é pagamento, e
          // tratá-la como um daria um ciclo de graça.
          type = 'unknown'
        } else if (billingReason === 'subscription_create') {
          type = 'subscription.activated'
        } else if (billingReason === 'subscription_cycle') {
          type = 'subscription.renewed'
        } else if (billingReason === 'subscription_update') {
          // BUG CORRIGIDO (validação de 2026-08-26, 3ª rodada): a fatura de
          // proração de uma troca de plano nativa (upgrade,
          // proration_behavior=always_invoice) caía aqui como 'unknown' e
          // era ignorada — o checkout já aplicava o entitlement do plano
          // novo na hora, sem esperar essa fatura ser paga de verdade. Se o
          // pagamento da proração falhasse depois (cartão recusado), nada
          // revertia o acesso (o safety-net de payment.failed só age se o
          // período já tiver vencido, o que nunca é o caso no meio do
          // ciclo). Agora o checkout NÃO aplica mais o entitlement na hora
          // para troca nativa — só este evento (confirmação de pagamento
          // real da proração) libera o plano novo.
          type = 'subscription.plan_changed'
        } else {
          type = 'unknown'
        }
      } else if (event.type === 'customer.subscription.deleted') {
        type = 'subscription.cancelled'
      } else if (event.type === 'invoice.payment_failed') {
        type = 'payment.failed'
      } else if (event.type === 'invoice.payment_action_required') {
        // Fatura recorrente presa aguardando autenticação adicional do
        // portador do cartão (SCA/3D Secure) — reaproveita 'payment.failed'
        // porque é o tipo mais próximo que o schema atual de subscriptions
        // reconhece (marca status='past_due' em app/api/webhooks/payments/
        // route.ts). Isso evita que a assinatura fique 'active' indefinidamente
        // enquanto a Stripe espera uma autenticação que nunca chega. Avisar o
        // cliente por e-mail com o link de autenticação
        // (obj.hosted_invoice_url) é melhoria futura — exige infraestrutura de
        // e-mail que este código ainda não tem.
        type = 'payment.failed'
      }

      // BUG CRÍTICO CORRIGIDO: a partir da versão de API "basil" (2025-03-31)
      // da Stripe, o campo invoice.subscription foi descontinuado — o ID da
      // assinatura passou para invoice.parent.subscription_details.subscription
      // (só quando invoice.parent.type === 'subscription_details'). Como
      // nenhuma chamada aqui fixa Stripe-Version, a conta usa a versão padrão
      // (atual, pós-basil), então obj.subscription é sempre undefined para
      // eventos de invoice — o fallback para obj.id pegava o ID da FATURA
      // (in_xxx) em vez da ASSINATURA (sub_xxx), e a busca em
      // app/api/webhooks/payments/route.ts nunca encontrava a assinatura.
      const subscriptionDetails = obj.parent?.type === 'subscription_details' ? obj.parent.subscription_details : null
      const gatewaySubscriptionId = subscriptionDetails?.subscription || obj.subscription || obj.id
      const invoiceMetadata = subscriptionDetails?.metadata || obj.metadata

      return {
        type,
        eventId: event.id,
        // F02: a mesma fatura paga nunca deve estender o período duas vezes.
        ...((type === 'subscription.activated' || type === 'subscription.renewed') && event.type === 'invoice.payment_succeeded' && obj.id
          ? { paymentId: String(obj.id) }
          : {}),
        ...(type === 'subscription.plan_changed' ? { periodEnd: fimDoPeriodoDaFatura(obj) } : {}),
        gatewaySubscriptionId,
        gatewayCustomerId: obj.customer,
        userEmail: obj.customer_email || obj.customer_details?.email,
        externalReference: obj.client_reference_id || invoiceMetadata?.subscription_id || invoiceMetadata?.user_id,
        metadata: invoiceMetadata,
        // BUG CORRIGIDO (validação do zero, 4ª rodada): invoice.payment_failed
        // não checava billing_reason — uma fatura de proração recusada (troca
        // de plano) marcava profiles.subscription_status='past_due' como se a
        // assinatura REGULAR do cliente (que continua em dia) tivesse falhado.
        billingReason: obj.billing_reason,
        // BUG CORRIGIDO (validação do zero, 4ª rodada): base para o webhook
        // conseguir descartar um evento subscription.plan_changed entregue
        // fora de ordem (a Stripe não garante ordem de entrega).
        eventCreatedAt: event.created,
        raw: event
      }
    },
    
    // A listagem reflete na hora o que foi criado; a busca (/search) atrasa e não serve.
    async localizarAssinatura(subscriptionId, criadaEm) {
      const t = Math.floor(new Date(criadaEm).getTime() / 1000)
      let depois = ''
      for (let pagina = 0; pagina < 10; pagina++) {
        const q = new URLSearchParams({ status: 'all', limit: '100', 'created[gte]': String(t - 600), 'created[lte]': String(t + 1800) })
        if (depois) q.set('starting_after', depois)
        const lista = await lerStripe(`subscriptions?${q}`)
        if (!Array.isArray(lista?.data)) throw new Error('Stripe: lista de assinaturas sem dados')
        const achada = lista.data.find((s: { id: string; metadata?: Record<string, string> }) => s.metadata?.subscription_id === subscriptionId)
        if (achada) return String(achada.id)
        if (!lista.has_more || lista.data.length === 0) return null
        depois = lista.data[lista.data.length - 1].id
      }
      throw new Error('Stripe: assinaturas demais no período para procurar a compra')
    },

    async consultarCobranca(gatewaySubscriptionId) {
      const s = await lerStripe(`subscriptions/${gatewaySubscriptionId}?expand[]=latest_invoice`)
      if (!s || ['canceled', 'incomplete_expired'].includes(s.status)) return { encerrada: true, atraso: null }
      const f = s.latest_invoice
      // Só a renovação: a diferença de uma troca de plano recusada nunca fica em aberto.
      const aberta = ['open', 'uncollectible'].includes(f?.status) && f.amount_remaining > 0
      return { encerrada: false, atraso: aberta ? { id: String(f.id), valor: f.amount_remaining / 100, moeda: String(f.currency || 'usd').toUpperCase() } : null }
    },

    async trocarCartao(gatewaySubscriptionId, token) {
      const enviar = async (caminho: string, corpo: Record<string, string>) => {
        const r = await fetch(`https://api.stripe.com/v1/${caminho}`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(corpo).toString(),
        })
        if (r.ok) return r.json()
        const detalhe = `Stripe erro ao trocar o cartão (${caminho.split('/')[0]}): ${await r.text()}`
        throw recusadoPeloGateway(r.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      const s = await lerStripe(`subscriptions/${gatewaySubscriptionId}`)
      const cliente = typeof s?.customer === 'string' ? s.customer : s?.customer?.id
      if (!cliente) throw new Error('Stripe: assinatura sem cliente')
      await enviar(`payment_methods/${encodeURIComponent(token)}/attach`, { customer: cliente })
      await enviar(`subscriptions/${gatewaySubscriptionId}`, { default_payment_method: token })
      return token
    },

    async cobrarAtraso(cobranca, cartao) {
      const r = await fetch(`https://api.stripe.com/v1/invoices/${cobranca.id}/pay`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': `stripe_pay_${cobranca.id}_${cartao}`,
        },
        body: new URLSearchParams({ payment_method: cartao }).toString(),
      })
      if (r.status === 402) return { resultado: 'recusada' }
      if (!r.ok) throw new Error(`Stripe erro ao cobrar a fatura em atraso: ${await r.text()}`)
      return (await r.json()).status === 'paid' ? { resultado: 'paga', paymentId: cobranca.id } : { resultado: 'em_andamento' }
    },

    async lerAssinatura(gatewaySubscriptionId) {
      const s = await lerStripe(`subscriptions/${gatewaySubscriptionId}`)
      const item = s?.items?.data?.[0]
      if (typeof item?.price?.unit_amount !== 'number') return null
      return {
        planId: s.metadata?.plan_id,
        ciclo: (item.price.recurring?.interval ? item.price.recurring.interval === 'year' : s.metadata?.billing_cycle === 'annual') ? 'annual' : 'monthly',
        preco: item.price.unit_amount / 100,
        moeda: String(item.price.currency || 'usd').toUpperCase(),
        ...(item.current_period_end ? { fimDoPeriodo: new Date(item.current_period_end * 1000).toISOString() } : {}),
      }
    },

    async consultarPagamento(gatewaySubscriptionId) {
      const s = await lerStripe(`subscriptions/${gatewaySubscriptionId}?expand[]=latest_invoice`)
      if (s?.status === 'trialing') return { situacao: 'agendada' }
      if (!s || s.status !== 'active') return { situacao: 'nao_pago' }
      const f = s.latest_invoice
      if (f?.status === 'paid' && f.id) {
        // Fatura de troca de plano (proração) é paga, mas não renova o ciclo.
        const em = f.billing_reason === 'subscription_update' ? null : (f.status_transitions?.paid_at || f.created)
        return { situacao: 'pago', paymentId: String(f.id), ...(em ? { pagamentos: [{ id: String(f.id), em: new Date(em * 1000).toISOString() }] } : {}) }
      }
      return { situacao: 'desconhecido', motivo: `assinatura ativa com fatura '${f?.status}'` }
    },

    async devolverPagamento(gatewaySubscriptionId, desde) {
      const lista = await lerStripe(`invoices?${new URLSearchParams({ subscription: gatewaySubscriptionId, status: 'paid', limit: '20' })}`)
      if (!Array.isArray(lista?.data)) throw new Error('Stripe: lista de faturas sem dados')
      const pagas: FaturaPaga[] = lista.data.filter((f: FaturaPaga) => Number(f.amount_paid) > 0)
      const corte = desde ? new Date(desde).getTime() / 1000 - 600 : 0
      const devolver = pagas.filter(f => !desde || Number(f.created) >= corte)
      const pagamentosDa = async (f: FaturaPaga): Promise<string[]> => {
        const p = await lerStripe(`invoice_payments?${new URLSearchParams({ invoice: f.id, status: 'paid', limit: '20' })}`)
        const pis = (p?.data || []).map((x: { payment?: { payment_intent?: string | { id?: string } } }) => x.payment?.payment_intent).map((x: string | { id?: string } | undefined) => (typeof x === 'string' ? x : x?.id)).filter(Boolean)
        if (!pis.length) throw new Error(`Stripe: fatura ${f.id} paga, mas sem o pagamento para devolver`)
        return pis
      }
      const estornar = async (pi: string, chave: string, extra: Record<string, string> = {}) => {
        const r = await fetch('https://api.stripe.com/v1/refunds', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': chave },
          body: new URLSearchParams({ payment_intent: pi, reason: 'requested_by_customer', ...extra }).toString(),
        })
        const c = await r.json().catch(() => null)
        const jaDevolvido = c?.error?.code === 'charge_already_refunded'
        if (!jaDevolvido && (!r.ok || !['succeeded', 'pending'].includes(c?.status))) {
          throw new Error(`Stripe: devolução de ${pi} não confirmada (HTTP ${r.status}, ${c?.error?.code || c?.status})`)
        }
      }

      // O saldo do mensal que virou desconto no anual também foi pago pelo cliente: volta do
      // pagamento anterior. Vem antes porque a devolução total abaixo encerra a assinatura, e
      // depois disso não haveria nova tentativa.
      const troca = desde ? devolver.reduce<FaturaPaga | null>((m, f) => (!m || Number(f.created) < Number(m.created) ? f : m), null) : null
      if (troca) {
        let saldo = -(troca.lines?.data || []).filter(l => Number(l.amount) < 0 && ehProporcional(l)).reduce((t, l) => t + Number(l.amount), 0)
        for (const f of pagas.filter(x => Number(x.created) < corte).sort((x, y) => Number(y.created) - Number(x.created))) {
          for (const pi of saldo > 0 ? await pagamentosDa(f) : []) {
            const feitos = await lerStripe(`refunds?${new URLSearchParams({ payment_intent: pi, limit: '100' })}`)
            if (!Array.isArray(feitos?.data)) throw new Error('Stripe: lista de devoluções sem dados')
            const validos = feitos.data.filter((r: { status?: string }) => r.status !== 'failed' && r.status !== 'canceled')
            const soma = (rs: { amount?: number }[]) => rs.reduce((t, r) => t + Number(r.amount || 0), 0)
            const destaTroca = soma(validos.filter((r: { metadata?: { troca?: string } }) => r.metadata?.troca === troca.id))
            const valor = Math.min(saldo, Number(f.amount_paid) - (soma(validos) - destaTroca)) - destaTroca
            if (valor > 0) await estornar(pi, `desistencia_saldo_${troca.id}_${pi}`, { amount: String(valor), 'metadata[troca]': troca.id })
            saldo -= destaTroca + Math.max(valor, 0)
          }
        }
      }

      for (const f of devolver) for (const pi of await pagamentosDa(f)) await estornar(pi, `desistencia_${pi}`)
      return devolver.length ? 'devolvido' : 'nada_pago'
    },

    async cancelSubscription(gatewaySubscriptionId) {
      // BUG CORRIGIDO (validação adversarial final): cancel_at_period_end=true
      // mantinha a assinatura ATIVA na Stripe até o fim do período — os
      // outros 3 gateways (Mercado Pago, Pagar.me, Asaas) cancelam DE VEZ,
      // imediatamente, no lado deles. Nosso app já garante "acesso até o fim
      // do período pago" sozinho, só com profiles.plan_expires_at (ver
      // app/api/subscriptions/cancel/route.ts — "Do NOT downgrade plan to
      // 'free' yet"), então a Stripe não precisa continuar tecnicamente
      // ativa pra essa promessa valer. Deixá-la assim criava uma segunda
      // fonte de verdade divergente da nossa: o botão "Reativar" do admin
      // (app/api/admin/subscriptions/reactivate/route.ts) só flipa o status
      // LOCAL, sem chamar gateway nenhum — "funcionava" pra Stripe só
      // porque a assinatura de lá ainda existia por baixo, mas reativaria
      // uma assinatura já genuinamente morta nos outros 3 gateways, sem
      // cobrança futura nenhuma de verdade. DELETE cancela na hora, igual
      // aos outros — o evento customer.subscription.deleted já mapeia para
      // 'subscription.cancelled' (ver validateWebhook acima), que o webhook
      // já trata com a mesma lógica de carência por current_period_end.
      const response = await fetch(`https://api.stripe.com/v1/subscriptions/${gatewaySubscriptionId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${secretKey}`,
        },
      })
      // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento,
      // 2026-09-01): reativar uma assinatura (admin) só flipa o status LOCAL,
      // sem recriar nada no gateway (ver app/api/admin/subscriptions/
      // reactivate/route.ts) — o gateway_subscription_id continua apontando
      // pra uma assinatura já deletada de vez por este mesmo DELETE. Uma
      // segunda tentativa de cancelar reproduzia 404 resource_missing (Stripe
      // confirma: um segundo DELETE na mesma subscription responde 404, não
      // 200 idempotente) e as rotas de cancelamento abortavam com 502,
      // travando a assinatura em 'active' pra sempre, sem nenhum caminho de
      // saída via API. Se o gateway já não tem essa assinatura, o objetivo
      // (parar de cobrar) já está cumprido — trata como sucesso.
      if (!response.ok && response.status !== 404) {
        throw new Error(`Stripe cancel error: ${await response.text()}`)
      }
    }
  }
}
