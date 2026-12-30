import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import {
  stripeAdapter,
  mercadoPagoAdapter,
  pagarmeAdapter,
  asaasAdapter,
  GatewayName,
  GatewayAdapter,
  WebhookEvent,
} from '@/lib/gateways'
import { resolverIpConfiavel, ipParaRateLimit } from '@/lib/seguranca/ip-utils'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { logWebhookFailure } from './webhook-failure-log'
import { tentarReajustarPrimeiroCiclo } from './promo-reajuste'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { emCredito } from './credito'
import { encerrarSubstituidas } from './encerrar-substituidas'
import { somarCiclo } from '@/lib/datas/somar-meses'
import { montarAdapter } from './montar-adapter'
import { lerCorpoLimitado } from '@/lib/seguranca/read-limited-body'
import { montarEmailConfirmacao, enviarSemBloquear, avisarCliente, idiomaPorPais } from '@/lib/emails/subscription-emails'

const MAX_CORPO_WEBHOOK = 1024 * 1024 // 1 MB

// Até 3 tentativas para escritas que não podem ser refeitas pelo reenvio do
// gateway (a assinatura já mudou quando elas rodam).
async function comNovaTentativa<T extends { error: any }>(op: () => PromiseLike<T>): Promise<T> {
  let r = await op()
  for (let i = 1; i < 3 && r.error; i++) {
    await new Promise(res => setTimeout(res, 300 * i))
    r = await op()
  }
  return r
}

/**
 * Webhook handler for all payment gateways.
 *
 * Identify the gateway via (in order):
 *   - `forcedGateway` param — usado pela rota dedicada de um gateway
 *     específico (ver comentário sobre Pagar.me abaixo).
 *   - Header: x-gateway: stripe | mercadopago | pagarme | asaas
 *   - Query param: ?gateway=stripe
 *
 * Each gateway validates its own signature/token before processing.
 *
 * On successful event, updates subscriptions + profiles tables.
 */
export async function processPaymentWebhook(req: Request, forcedGateway?: GatewayName): Promise<NextResponse> {
  try {
    const url = new URL(req.url)

    // Rota pública: recusa corpo grande antes de lê-lo inteiro para a memória
    // (o processo tem 512 MB). Evento real de gateway tem poucos kB. Sem o
    // cabeçalho (envio em partes), a contagem durante a leitura barra igual.
    const rawBody = await lerCorpoLimitado(req, MAX_CORPO_WEBHOOK)
    if (rawBody === null) {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
    }

    // Collect all headers as lowercase map
    const headers: Record<string, string> = {}
    req.headers.forEach((val, key) => { headers[key.toLowerCase()] = val })

    // Identify gateway
    //
    // BUG CRÍTICO CORRIGIDO (achado ao vivo, 2026-09-02, 2 rodadas de
    // diagnóstico com log temporário): a Pagar.me não manda nenhum header
    // próprio identificando a origem (sem 'x-gateway'/'x-source'), e o
    // painel deles não tem campo pra header customizado — só URL +
    // usuário/senha. A 1ª tentativa (cadastrar a URL com `?gateway=pagarme`)
    // pareceu a solução óbvia e o usuário confirmou a URL salva
    // corretamente com o parâmetro — mas o log (`rawUrl`/`parsedSearch` no
    // request real recebido) provou que a Pagar.me remove a query string da
    // URL antes de chamar o webhook. Sem outra forma de identificação
    // disponível do lado deles, a Pagar.me agora tem uma rota PRÓPRIA
    // (app/api/webhooks/payments/pagarme/route.ts) que já sabe seu gateway
    // sem depender de header nem query string — ver `forcedGateway` abaixo.
    // Os outros 3 gateways continuam na rota genérica com detecção por
    // header/query, sem mudança de comportamento pra eles.
    const gateway = (
      forcedGateway ||
      headers['x-gateway'] ||
      headers['x-source'] ||
      url.searchParams.get('gateway') || ''
    ).toLowerCase() as GatewayName

    if (!gateway) {
      return NextResponse.json({ error: 'Missing gateway identifier (x-gateway header or ?gateway= param)' }, { status: 400 })
    }

    // BUG CORRIGIDO (auditoria de segurança, 2026-08-30): esta rota é pública
    // por natureza (o gateway externo precisa alcançá-la sem sessão) e não
    // tinha nenhum teto de volume próprio — diferente de /api/checkout e
    // /api/checkout/tokenize-card, que já usam este mesmo fallback. Antes de
    // qualquer leitura ao banco (getSettings), barra volume anômalo por IP.
    // Limite generoso (gateways reais enviam rajadas legítimas em picos de
    // cobrança) — o objetivo é conter abuso de volume, não a validação de
    // assinatura em si, que continua sendo a autenticação real do evento.
    const ipWebhook = resolverIpConfiavel(req.headers)
    if (ipWebhook) {
      const permitido = await dentroDoLimiteFallback({
        bucket: `webhook_payments_${ipParaRateLimit(ipWebhook)}`,
        limit: 120,
        windowSeconds: 60,
        logPrefix: 'webhook-payments',
      })
      if (!permitido) {
        return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
      }
    }

    const supabase = createAdminClient()
    const settings = await getSettings(supabase)

    // Build adapter + pick webhook secret for this gateway
    let adapter: GatewayAdapter
    let webhookSecret = ''

    switch (gateway) {
      case 'stripe':
        adapter = stripeAdapter(settings['stripe_secret_key'] || '')
        webhookSecret = settings['stripe_webhook_secret'] || ''
        break
      case 'mercadopago':
        adapter = mercadoPagoAdapter(settings['mp_access_token'] || '')
        webhookSecret = settings['mp_webhook_secret'] || ''
        break
      case 'pagarme':
        adapter = pagarmeAdapter(settings['pagarme_api_key'] || '')
        webhookSecret = settings['pagarme_webhook_secret'] || ''
        break
      case 'asaas':
        adapter = asaasAdapter(
          settings['asaas_api_key'] || '',
          (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox'
        )
        // Asaas uses a static token header comparison, passed as "secret"
        webhookSecret = settings['asaas_webhook_token'] || ''
        break
      default:
        return NextResponse.json({ error: `Gateway '${gateway}' not supported` }, { status: 400 })
    }

    // Validate webhook signature (each adapter handles its own method)
    const event = await adapter.validateWebhook(rawBody, headers, webhookSecret)

    if (event.type === 'unknown') {
      // Gateway sent an event we don't handle — acknowledge it without error
      return NextResponse.json({ received: true, handled: false })
    }

    return await aplicarEventoPagamento({ supabase, gateway, adapter, event })

  } catch (err: any) {
    console.error('[Webhook] Error:', err.message)
    // `gateway`/`supabase` são const dentro do try acima, fora de escopo
    // aqui -- cliente novo só pra este log best-effort.
    await logWebhookFailure(createAdminClient(), 'unknown', undefined, 'unhandled_exception', { message: err.message })
    // Return 400 on auth/signature/token/config errors so gateway will retry
    // Return 200 on logic errors to stop infinite retries
    //
    // BUG CORRIGIDO (validação do zero, 4ª rodada): "webhook secret not
    // configured" e "timestamp outside tolerance" não batiam em nenhum
    // padrão daqui — caíam no ramo 200 "sucesso", a Stripe nunca reenviava,
    // e o evento se perdia em silêncio pra sempre. Isso já era grave antes;
    // ficou crítico na 3ª/4ª rodada porque o entitlement de troca nativa
    // de plano passou a depender 100% deste webhook chegar de verdade.
    const isAuthError = err.message?.includes('Invalid signature') ||
      err.message?.includes('Invalid Stripe') ||
      err.message?.includes('Invalid MP') ||
      err.message?.includes('Invalid Asaas') ||
      err.message?.includes('Invalid Pagar') ||
      err.message?.includes('not configured') ||
      err.message?.includes('outside tolerance') ||
      // BUG CORRIGIDO (achado ao vivo, varredura de segurança, 2026-09-24):
      // cobria só "Missing ... signature" (Stripe/MP) — pagarme.ts lança
      // 'Missing Pagar.me Authorization header' (sem a palavra "signature"),
      // caindo no branch de 500 igual um bug de código real, mesmo sendo uma
      // rejeição de auth esperada (webhook malformado/sem credencial).
      (err.message?.includes('Missing') && (err.message?.includes('signature') || err.message?.includes('Authorization')))
    // BUG CORRIGIDO (validação do zero, rodada 6): o default anterior pra
    // erro NÃO reconhecido era 200 — que diz pro gateway "processei com
    // sucesso, não reenvie". Qualquer erro inesperado (bug de código, timeout
    // de banco, um getSettings() falhando) caía aqui e perdia o evento de
    // billing PRA SEMPRE em silêncio, já que a Stripe nunca reenvia um evento
    // que recebeu 200. Erros reconhecidos de auth/assinatura/config continuam
    // 400 (retry); qualquer outro erro agora também pede retry (500) — só um
    // evento explicitamente "não suportado" (tratado mais acima, antes deste
    // catch) deve retornar 200 de propósito.
    const status = isAuthError ? 400 : 500
    // BUG CORRIGIDO: rota pública e sem autenticação (o gateway chama de
    // fora) devolvia err.message cru — reconhecimento de configuração
    // desnecessário (ex.: confirmar pra um atacante qual gateway está com
    // segredo vazio). A mensagem completa já foi logada no console.error
    // acima; o gateway só precisa do status HTTP pra saber se deve reenviar.
    return NextResponse.json({ error: 'Webhook processing failed' }, { status })
  }
}

// Tempo de sobra para o processamento normal terminar (ele leva segundos).
const MARCA_EM_USO_MS = 2 * 60 * 1000
const podeSerMarcaOrfa = (criadaEm?: string | null) => !!criadaEm && Date.now() - new Date(criadaEm).getTime() > MARCA_EM_USO_MS

/**
 * O servidor caiu entre gravar a marca "já processei" e mudar a assinatura: o
 * reenvio do gateway e a rotina diária eram descartados como repetidos, e quem
 * pagou ficava sem plano. Devolve true se a marca é uma dessas sobras (e a apaga,
 * para um só processo seguir). Na dúvida é false: melhor um alerta do que somar um
 * ciclo que não foi pago.
 */
async function tomarMarcaOrfa(
  supabase: ReturnType<typeof createAdminClient>, gateway: GatewayName, sub: any, marca: { id: string; created_at: string },
): Promise<boolean> {
  if (!podeSerMarcaOrfa(marca.created_at)) return false
  const quando = new Date(marca.created_at).getTime()
  const nuncaAplicada = sub.current_period_end
    // Renovação: se tivesse valido, a linha teria mudado e o fim estaria um ciclo à frente.
    ? new Date(sub.current_period_end).getTime() < quando + 3 * 86400000 && !!sub.updated_at && new Date(sub.updated_at).getTime() < quando - 60000
    : sub.status === 'pending' || sub.status === 'expired'
  if (!nuncaAplicada) return false
  const { data, error } = await supabase.from('webhook_events').delete().eq('id', marca.id).eq('created_at', marca.created_at).select('id')
  if (error || !data?.length) return false
  console.error(`[Webhook:${gateway}] Processamento interrompido retomado na sub ${sub.id} (marca ${marca.id}).`)
  await logWebhookFailure(supabase, gateway, undefined, 'interrupted_processing_resumed', { subscriptionId: sub.id })
  return true
}

/**
 * Aplica um evento de pagamento já validado. Usado pelo webhook e pela rotina
 * diária (expire-stale-subscriptions), que confirma pelo MESMO caminho um
 * pagamento cujo webhook nunca chegou -- a trava por paymentId vale para os dois.
 */
export async function aplicarEventoPagamento({ supabase, gateway, adapter, event }: {
  supabase: ReturnType<typeof createAdminClient>
  gateway: GatewayName
  adapter: GatewayAdapter
  event: WebhookEvent
}): Promise<NextResponse> {
  const marcas: string[] = []
  let assinaturaAlterada = false
  let desfazerMarcas: () => Promise<void> = async () => {}

  try {
    // BUG CORRIGIDO (re-auditoria, 2026-08-30): webhook_events.id usava
    // event.eventId cru, sem namespace por gateway. Stripe usa IDs
    // prefixados (evt_...), mas o Mercado Pago cai no fallback `mp_${dataId}`
    // — um id numérico da própria plataforma, sem garantia de unicidade
    // global entre gateways diferentes. Uma colisão (mesmo improvável)
    // faria o segundo evento ser descartado como duplicata e o entitlement
    // do usuário nunca seria atualizado. Namespacing por gateway elimina
    // essa classe de colisão sem custo — cada gateway já sabe seu próprio id.
    const eventKey = event.eventId ? `${gateway}:${event.eventId}` : null
    let marcaAntiga: { id: string; created_at: string } | null = null
    const ehPagamento = event.type === 'subscription.activated' || event.type === 'subscription.renewed'

    // --- Idempotency Check (read-only) ---
    if (eventKey) {
      const { data: existingEvent } = await supabase
        .from('webhook_events')
        .select('id, created_at')
        .eq('id', eventKey)
        .maybeSingle()

      if (existingEvent && podeSerMarcaOrfa(existingEvent.created_at)) {
        marcaAntiga = existingEvent // decidido abaixo, com a assinatura em mãos
      } else if (existingEvent) {
        console.info(`[Webhook:${gateway}] Event ${event.eventId} already processed. Skipping.`)
        return NextResponse.json({ received: true, handled: true, duplicate: true })
      }
    }

    // --- Find the subscription in our DB ---
    // Try by gateway_subscription_id first, fallback to user_id via externalReference
    let sub: any = null

    if (event.gatewaySubscriptionId) {
      const { data } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('gateway_subscription_id', event.gatewaySubscriptionId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      sub = data
    }

    // Fallback: use externalReference (which is now the subscription UUID)
    if (!sub && event.externalReference) {
      const { data } = await supabase
        .from('subscriptions')
        .select('*')
        .eq('id', event.externalReference)
        .maybeSingle()
      sub = data
    }

    if (marcaAntiga && !(sub && ehPagamento && await tomarMarcaOrfa(supabase, gateway, sub, marcaAntiga))) {
      console.info(`[Webhook:${gateway}] Event ${event.eventId} already processed. Skipping.`)
      return NextResponse.json({ received: true, handled: true, duplicate: true })
    }

    if (!sub) {
      // Unknown subscription — return 404 to force gateway retry (race condition with checkout)
      // BUG CORRIGIDO (validação do zero, 4ª rodada): o INSERT em
      // webhook_events acontecia ANTES desta checagem — um 404 legítimo
      // (corrida com o checkout, evento chegando antes do INSERT local
      // commitar) já tinha gravado o evento como "processado". Qualquer
      // reenvio automático da Stripe pro MESMO evento (até 3 dias de
      // tentativas) caía no bloco de duplicata acima e nunca era
      // processado de verdade — o evento morria pra sempre na 1ª falha
      // transitória. Não registra nada aqui; só registra depois de achar
      // a assinatura, pra um retry real da Stripe poder de fato reprocessar.
      console.warn(`[Webhook:${gateway}] Subscription not found for event`, event.type, event.gatewaySubscriptionId)
      // A conta da Pagar.me é dividida com o ERP, e toda assinatura daqui leva a nossa
      // referência. Sem ela, fica registrado à parte e fora do alarme de falhas.
      const deOutroSistema = gateway === 'pagarme' && !event.externalReference
      await logWebhookFailure(supabase, gateway, event.type, deOutroSistema ? 'sem_vinculo' : 'subscription_not_found', { gatewaySubscriptionId: event.gatewaySubscriptionId })
      return NextResponse.json({ error: 'Subscription not found' }, { status: 404 })
    }

    // --- Idempotency: only mark as processed once we know we CAN process it ---
    // Marcas gravadas ANTES de aplicar o evento (event id e pagamento). Se algo
    // falhar antes de a assinatura mudar, TODAS precisam sair, senão o reenvio
    // do gateway cai em "duplicate"/"payment_already_applied" e o cliente que
    // pagou fica sem plano. Depois que a assinatura já mudou elas ficam: um
    // reprocessamento trataria a ativação como renovação e somaria outro ciclo.
    desfazerMarcas = async () => {
      if (marcas.length === 0) return
      const { error } = await supabase.from('webhook_events').delete().in('id', marcas)
      if (error) console.error(`[Webhook:${gateway}] Falha ao desfazer a idempotência de ${marcas.join(', ')}:`, error.message)
      else marcas.length = 0
    }
    if (eventKey) {
      const { error: insertError } = await supabase
        .from('webhook_events')
        .insert({ id: eventKey, gateway, event_type: event.type })

      if (insertError) {
        console.error(`[Webhook:${gateway}] Idempotency race condition blocked for event ${event.eventId}:`, insertError.message)
        // If it fails to insert (likely a duplicate unique key due to concurrent request), we MUST ABORT!
        return NextResponse.json({ error: 'Duplicate webhook processing' }, { status: 409 })
      }
      marcas.push(eventKey)
    }

    // Erro ao LER o banco não pode virar "não existe": desfaz as marcas para o
    // gateway reenviar o aviso.
    const bancoNaoLido = async (erro: { message: string }) => {
      console.error(`[Webhook:${gateway}] Leitura do banco falhou na sub ${sub.id}:`, erro.message)
      await logWebhookFailure(supabase, gateway, event.type, 'database_read_failed', { subscriptionId: sub.id })
      await desfazerMarcas()
      return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
    }

    if (event.type === 'payment.refunded') {
      return await encerrarPorEstorno({ supabase, gateway, adapter, event, sub, desfazerMarcas, aoAlterar: () => { assinaturaAlterada = true } })
    }

    // --- Apply update based on event type ---
    const now = new Date()
    let updateData: Record<string, any> = {}

    // BUG CORRIGIDO (validação do zero, 4ª rodada): invoice.payment_failed
    // não distinguia billing_reason — uma fatura de PRORAÇÃO recusada
    // (troca de plano nativa) caía no mesmo tratamento de uma renovação
    // recusada, marcando a assinatura e o cliente como "past_due" mesmo com
    // o plano ATUAL (que ele continua pagando em dia) intocado. O acesso
    // real nunca era perdido (o entitlement de upgrade já espera o webhook
    // de sucesso, então uma falha aqui simplesmente não concede nada), mas
    // o status ficava enganoso pro admin. Uma proração falha não deveria
    // mexer em status nenhum — só logar.
    const isProrationFailure = event.type === 'payment.failed' && event.billingReason === 'subscription_update'
    if (isProrationFailure) {
      console.warn(`[Webhook:${gateway}] Proration invoice failed for sub ${sub.id} — plan switch not applied, current plan unaffected`)
    }

    // Aviso de falha entregue DEPOIS de o pagamento já ter passado: o período já
    // avançou, então a falha é de uma cobrança resolvida. Uma cobrança que falha
    // de verdade acontece perto do vencimento (5 dias de folga: há gateway que
    // cobra um pouco antes).
    if (
      event.type === 'payment.failed' && !isProrationFailure && sub.status === 'active' &&
      sub.current_period_end && new Date(sub.current_period_end).getTime() > now.getTime() + 5 * 86400000
    ) {
      console.info(`[Webhook:${gateway}] Falha de cobrança atrasada na sub ${sub.id}, já em dia -- ignorada.`)
      return NextResponse.json({ received: true, handled: true, ignored: 'stale_payment_failure', eventType: event.type })
    }

    // Smart activation vs renewal:
    // Asaas and MP send the same event for first payment and recurring payments.
    // If subscription is already 'active', treat 'activated' as 'renewed' to extend period correctly.
    let effectiveType = event.type
    // Em atraso também: o período pago é o que venceu, e contar da data do pagamento
    // desencontrava a data daqui da cobrança seguinte no gateway.
    if (event.type === 'subscription.activated' && (sub.status === 'active' || (sub.status === 'past_due' && sub.current_period_end))) {
      effectiveType = 'subscription.renewed'
      console.info(`[Webhook:${gateway}] Sub ${sub.id} already active — treating as renewal`)
    }

    // BUG CORRIGIDO (achado ao vivo, 03/out/2026): um evento de pagamento
    // ATRASADO sobre uma assinatura que já foi SUBSTITUÍDA ressuscitava a
    // antiga -- status voltava a 'active', o período era reaberto e o
    // entitlement reconcedido. Caso real: a 1ª fatura da assinatura ANTIGA
    // chegando depois de uma troca por cancelar-e-recriar devolveria o plano
    // antigo ao cliente.
    //
    // A guarda vale SÓ para esses dois casos (revisão adversarial, mesma
    // data): (a) existe assinatura mais nova do mesmo usuário; (b) a linha foi
    // cancelada de imediato (cancel_at_period_end=false, o cancelar-e-recriar).
    // 'expired' SEM substituta NÃO é terminal: enforce_plan_expiration, o reaper
    // SQL e a rota de pendentes gravam 'expired' sem cancelar nada no gateway,
    // então um pagamento novo ali é cobrança REAL (renovação em voo no
    // vencimento, dunning que enfim pagou, webhook reenviado após corrigir o
    // secret) e precisa reativar -- descartá-lo deixava o cliente cobrado sem
    // plano, todo mês.
    if (
      (effectiveType === 'subscription.activated' || effectiveType === 'subscription.renewed') &&
      (sub.status === 'cancelled' || sub.status === 'expired')
    ) {
      // Só conta como substituta a que chegou a VALER (tem período). Uma tentativa
      // de compra abandonada também é mais nova, e por causa dela a renovação
      // paga era descartada: cliente cobrado e sem plano.
      const { data: substituta, error: substitutaErr } = await supabase
        .from('subscriptions')
        .select('id, current_period_end')
        .eq('user_id', sub.user_id)
        .neq('id', sub.id)
        .neq('status', 'switch_applied')
        .not('current_period_end', 'is', null)
        .gt('created_at', sub.created_at)
        .limit(1)
        .maybeSingle()
      if (substitutaErr) return await bancoNaoLido(substitutaErr)
      const canceladaDeImediato = sub.status === 'cancelled' && sub.cancel_at_period_end === false
      if (substituta || canceladaDeImediato) {
        console.warn(`[Webhook:${gateway}] Ignorando ${effectiveType} para sub ${sub.id} (status '${sub.status}', substituída=${!!substituta}) -- evento atrasado de assinatura já substituída`)
        // Este evento é um PAGAMENTO, ou seja, o gateway ainda cobra uma
        // assinatura que o cliente já trocou por outra: sem cancelá-la, ele
        // paga duas todo mês. cancelSubscription é idempotente (404 = sucesso).
        // O id do evento também conta: se a resposta da compra se perdeu, a linha
        // não o tem, e a duplicada seguia cobrando sem ninguém saber.
        const cobrando = sub.gateway === gateway
          ? [...new Set([sub.gateway_subscription_id, event.gatewaySubscriptionId].filter(Boolean))] as string[]
          : []
        for (const id of cobrando) {
          let motivo = 'payment_on_superseded_subscription'
          try {
            await adapter.cancelSubscription(id)
          } catch (err: any) {
            motivo = 'replaced_subscription_cancel_failed'
            console.error(`[Webhook:${gateway}] Falha ao cancelar a assinatura substituída ${sub.id}:`, err?.message || err)
          }
          await logWebhookFailure(supabase, gateway, event.type, motivo, { subscriptionId: sub.id, gatewaySubscriptionId: id, paymentId: event.paymentId })
        }
        return NextResponse.json({ received: true, handled: true, ignored: 'superseded_subscription', eventType: event.type })
      }
    }

    // F02/F03 (auditoria 12/out/2026, reproduzido ao vivo: 1 pagamento virou 31 ->
    // 61 -> 92 dias de acesso): a idempotência acima é por EVENT id, mas os
    // gateways mandam eventos DIFERENTES para o mesmo pagamento (Pagar.me
    // charge.paid + invoice.paid; Asaas PAYMENT_CONFIRMED + PAYMENT_RECEIVED; MP
    // payment.created + payment.updated) e cada um estendia o período de novo.
    // Agora o período só avança UMA vez por pagamento (paymentId).
    if (effectiveType === 'subscription.activated' || effectiveType === 'subscription.renewed') {
      // MP preapproval 'authorized' não é pagamento (e dispara também no PUT do
      // reajuste/troca de plano): numa assinatura já ativa não renova nada.
      if (event.activationSignalOnly && effectiveType === 'subscription.renewed') {
        console.info(`[Webhook:${gateway}] Sinal de ativação (não é pagamento) em sub ${sub.id} já ativa -- sem extensão de período.`)
        return NextResponse.json({ received: true, handled: true, ignored: 'activation_signal_on_active_subscription', eventType: event.type })
      }
      const chaveSinal = `${gateway}:sinal:${sub.id}`
      if (event.paymentId) {
        const chavePagamento = `${gateway}:pay:${event.paymentId}`
        const marcarPagamento = () => supabase
          .from('webhook_events')
          .insert({ id: chavePagamento, gateway, event_type: 'payment_applied' })
        let { error: payKeyError } = await marcarPagamento()
        if (payKeyError?.code === '23505') {
          const { data: marca } = await supabase.from('webhook_events').select('id, created_at').eq('id', chavePagamento).maybeSingle()
          if (marca && await tomarMarcaOrfa(supabase, gateway, sub, marca)) ({ error: payKeyError } = await marcarPagamento())
        }
        if (payKeyError) {
          if (payKeyError.code === '23505') {
            console.info(`[Webhook:${gateway}] Pagamento ${event.paymentId} já aplicado à sub ${sub.id} (evento ${event.eventId} descreve o mesmo pagamento) -- sem nova extensão de período.`)
            return NextResponse.json({ received: true, handled: true, ignored: 'payment_already_applied', eventType: event.type })
          }
          // Falha de infraestrutura: não aplica sem a trava (poderia somar ciclo em
          // dobro) -- responde 500 para o gateway reenviar.
          console.error(`[Webhook:${gateway}] Falha ao registrar a idempotência do pagamento ${event.paymentId}:`, payKeyError.message)
          await desfazerMarcas()
          return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
        }
        marcas.push(`${gateway}:pay:${event.paymentId}`)

        // O sinal de ativação já abriu o 1º período; o pagamento que chega logo
        // depois é o DESSE período, não uma renovação (eram 2 meses por 1 pagamento).
        if (effectiveType === 'subscription.renewed') {
          const { data: sinal, error: sinalErr } = await supabase
            .from('webhook_events')
            .delete()
            .eq('id', chaveSinal)
            .gt('created_at', new Date(now.getTime() - 10 * 86400000).toISOString())
            .select('id')
          if (sinalErr) {
            await desfazerMarcas()
            return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
          }
          if (sinal && sinal.length > 0) {
            return NextResponse.json({ received: true, handled: true, ignored: 'first_payment_of_signaled_activation', eventType: event.type })
          }
        }
      } else if (event.activationSignalOnly) {
        const { error: sinalErr } = await supabase
          .from('webhook_events')
          .insert({ id: chaveSinal, gateway, event_type: 'activation_signal' })
        if (sinalErr && sinalErr.code !== '23505') {
          await desfazerMarcas()
          return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
        }
        if (!sinalErr) marcas.push(chaveSinal)
      }
    }

    if (effectiveType === 'subscription.activated') {
      updateData.status = 'active'
      updateData.gateway_subscription_id = event.gatewaySubscriptionId || sub.gateway_subscription_id
      updateData.current_period_start = now.toISOString()
      updateData.paid_price = sub.price
      updateData.updated_at = now.toISOString()
      updateData.current_period_end = somarCiclo(now, sub.billing_cycle).toISOString()

    } else if (effectiveType === 'subscription.renewed') {
      // BUG CORRIGIDO (achado ao vivo, teste de estresse completo,
      // 2026-09-01): isto era um read-modify-write clássico — lia
      // sub.current_period_end (carregado uma vez, no topo desta
      // requisição), somava 1 mês/ano em memória, e gravava sem nenhuma
      // condição amarrada ao valor lido. O guard de idempotência acima (por
      // eventKey) já impede reprocessar o MESMO evento duas vezes, mas dois
      // eventos de renovação DISTINTOS e legítimos (event.id diferentes)
      // chegando verdadeiramente concorrentes pra mesma assinatura ainda
      // corriam aqui: a 2ª escrita perdia o efeito da 1ª (lost update) — o
      // período avançava só 1x em vez de 2x, sub-creditando uma renovação
      // paga de verdade. Reproduzido ao vivo de forma independente.
      // Corrigido com concorrência otimista + retry curto: o UPDATE só vale
      // se current_period_end ainda for o valor que acabamos de ler; se
      // outra requisição já mudou entre a leitura e a escrita, relê a linha
      // e tenta de novo — a janela de corrida real é da ordem de
      // milissegundos, poucas tentativas bastam. Este ramo persiste direto
      // (não usa o updateData genérico mais abaixo, que não tem como
      // expressar a condição otimista no WHERE).
      let subAtual = sub
      let renovado = false
      for (let tentativa = 0; tentativa < 5 && !renovado; tentativa++) {
        const ancora = subAtual.credit_until || subAtual.current_period_start || subAtual.created_at
        let base = somarCiclo(subAtual.current_period_end ? new Date(subAtual.current_period_end) : now, subAtual.billing_cycle, 1, ancora)
        // Pagou depois de um ciclo inteiro de atraso: o plano vale a partir de hoje.
        if (base.getTime() <= now.getTime()) base = somarCiclo(now, subAtual.billing_cycle, 1, ancora)

        let query = supabase
          .from('subscriptions')
          .update({
            status: 'active',
            cancel_at_period_end: false, // reset if was pending cancellation
            current_period_end: base.toISOString(),
            paid_price: subAtual.price,
            updated_at: now.toISOString(),
          })
          .eq('id', sub.id)
        query = subAtual.current_period_end
          ? query.eq('current_period_end', subAtual.current_period_end)
          : query.is('current_period_end', null)

        const { data: claimedRows, error: renewErr } = await query.select('id')
        if (renewErr) {
          console.error(`[Webhook:${gateway}] Falha ao renovar sub ${sub.id}:`, renewErr.message)
          break
        }
        if (claimedRows && claimedRows.length > 0) {
          renovado = true
          assinaturaAlterada = true
          // O bloco de entitlement mais abaixo ("Update user's plan in
          // profiles table") lê updateData.current_period_end pra
          // sincronizar profiles.plan_expires_at — como este ramo persiste
          // fora do updateData genérico (por causa da condição otimista no
          // WHERE, que o objeto genérico não expressa), precisa gravar o
          // valor REALMENTE commitado aqui manualmente, ou aquele bloco
          // sincronizaria plan_expires_at com `undefined` -> null.
          updateData.current_period_end = base.toISOString()
        } else {
          const { data: fresh } = await supabase.from('subscriptions').select('*').eq('id', sub.id).maybeSingle()
          if (!fresh) break
          subAtual = fresh
        }
      }
      if (!renovado) {
        // BUG CORRIGIDO (teste de estresse final, 2026-09-02): esgotar as 5
        // tentativas só logava o erro e caía no `return 200` genérico do
        // fim da função — o gateway nunca reenvia um evento que recebeu 200,
        // e não existe nenhum reprocessamento automático depois disso. Uma
        // renovação paga de verdade ficava sem refletir current_period_end
        // pra sempre, em silêncio. Retorna 409 (conflito) — os 4 adapters já
        // tratam qualquer resposta não-2xx como falha e reenviam o evento.
        console.error(`[Webhook:${gateway}] Não foi possível renovar sub ${sub.id} — corrida persistente após várias tentativas, revisão manual necessária.`)
        await logWebhookFailure(supabase, gateway, event.type, 'renewal_race_persistent', { subscriptionId: sub.id })
        // BUG CORRIGIDO (achado pelo mapeamento adversarial, 03/out/2026): o
        // 409 pede ao gateway que reenvie, mas a linha de idempotência já
        // tinha sido gravada -- o reenvio caía em "duplicate" e a renovação
        // paga nunca era aplicada. Desfaz a marca para o retry reprocessar.
        // A marca do PAGAMENTO também sai (2026-12-25): só a do evento saía, e o
        // reenvio era descartado como "payment_already_applied".
        await desfazerMarcas()
        return NextResponse.json({ error: 'Concurrent update conflict, retry needed' }, { status: 409 })
      }

      // Promoção "50% OFF no primeiro ciclo" (achado ao vivo, 27/set/2026):
      // tenta reajustar de volta ao preço cheio DEPOIS que a renovação já
      // foi confirmada com sucesso acima -- nunca antes, nunca condicionando
      // um ao outro (extender acesso e ajustar preço futuro são coisas
      // conceitualmente diferentes). Pré-check em memória (sub.promo_first_
      // cycle_pending) evita um UPDATE à toa pra maioria das assinaturas,
      // que nunca estiveram em promoção. Nunca deixa nada escapar pro catch
      // externo da função: um throw aqui viraria um 500/400 espúrio que o
      // gateway leria como falha real e reenviaria o webhook inteiro,
      // batendo em "Duplicate webhook processing" (o lock de idempotência
      // já foi gravado) sem nunca mais tentar nada.
      if (sub.promo_first_cycle_pending) {
        try {
          await tentarReajustarPrimeiroCiclo(supabase, sub)
        } catch (err: any) {
          console.error(`[Webhook:${gateway}] Falha ao reajustar preço pós-promo da sub ${sub.id} (não afeta a renovação já persistida):`, err?.message || err)
        }
      }

    } else if (effectiveType === 'subscription.cancelled') {
      updateData.updated_at = now.toISOString()
      // BUG CORRIGIDO (teste de estresse final, 2026-09-02): este ramo
      // sobrescrevia status='cancelled' incondicionalmente — um
      // 'subscription.cancelled' entregue fora de ordem, depois de um
      // evento mais recente já ter marcado a assinatura 'expired' (estado
      // terminal novo da migration 20260901150000_enforce_plan_expiration_
      // cobre_cancelled.sql), revertia 'expired' de volta pra 'cancelled' —
      // o badge/status do admin ficava inconsistente com a realidade.
      if (sub.status !== 'expired') {
        updateData.status = 'cancelled'
      }
      // BUG CORRIGIDO (achado ao vivo, teste de estresse completo, 2026-09-01):
      // este ramo forçava cancel_at_period_end=true incondicionalmente, mas
      // nem toda origem de 'subscription.cancelled' é um cancelamento
      // "normal" que preserva acesso até o fim do período. O fallback de
      // troca de plano (finalizarCancelamentoAntigo, app/api/checkout/
      // route.ts) cancela a assinatura ANTIGA de propósito, gravando
      // cancel_at_period_end=false (é cancelamento IMEDIATO — a nova
      // assinatura já assumiu o lugar, não há "período restante" prometido
      // nessa linha). O webhook de confirmação que a Asaas dispara de volta
      // logo em seguida sobrescrevia esse false pra true, produzindo uma
      // mensagem visível e enganosa em BillingTab.tsx ("Cancela ao fim do
      // período") numa assinatura que já está morta há muito tempo.
      // Reproduzido 2x ao vivo. Só aplica cancel_at_period_end=true quando a
      // linha ainda não estava marcada 'cancelled' por outro caminho — nesse
      // caso é a PRIMEIRA vez que sabemos do cancelamento (ex.: cancelado
      // direto no painel da Asaas, fora do app), e assumir "preserva acesso
      // até o fim do período" é o padrão mais seguro. Quando já estava
      // 'cancelled', o valor que o caminho que chegou primeiro escreveu
      // (true no cancelamento normal do usuário, false no fallback de troca)
      // prevalece — o webhook só confirma o status, não decide a semântica.
      if (sub.status !== 'cancelled' && sub.status !== 'expired') {
        updateData.cancel_at_period_end = true
      }

    } else if (effectiveType === 'payment.failed' && !isProrationFailure) {
      // BUG CORRIGIDO (teste de estresse final, 2026-09-02): sem essa
      // guarda, um 'payment.failed' entregue fora de ordem (depois de um
      // 'subscription.renewed'/'plan_changed' mais recente já ter sido
      // processado) revertia o status de volta pra 'past_due' — aviso
      // falso de cobrança pendente pro cliente em BillingTab.tsx numa
      // assinatura que já está em dia. `enforce_plan_expiration` lê outra
      // coluna pra decidir expiração, então o entitlement real nunca foi
      // corrompido por isso — mas o mesmo padrão de concorrência otimista
      // já usado em 'renewed'/'plan_changed' vale aplicar aqui: só marca
      // past_due se a assinatura ainda estava 'active' (ainda não avançou
      // por nenhum caminho mais recente).
      if (sub.status === 'active') {
        updateData.status = 'past_due'
        updateData.updated_at = now.toISOString()
      }
    }
    // 'subscription.plan_changed' não toca em status/período aqui —
    // app/api/checkout/route.ts já atualizou plan/price/billing_cycle/
    // current_period_end de forma síncrona quando a chamada de troca à
    // Stripe teve sucesso. Este evento é só a confirmação de que a fatura
    // de proração foi PAGA — ver bloco de entitlement abaixo.

    // 'subscription.renewed' já persistiu tudo sozinho acima, dentro do loop
    // de concorrência otimista (current_period_end != {}) — rodar este
    // UPDATE genérico de novo aqui reescreveria current_period_end SEM a
    // condição de WHERE que protege contra a corrida, reabrindo exatamente
    // o lost update que o loop acima existe pra evitar.
    if (effectiveType !== 'subscription.renewed' && Object.keys(updateData).length > 0) {
      const { error: updateErr } = await supabase.from('subscriptions').update(updateData).eq('id', sub.id)
      if (updateErr) {
        // Antes só logava e respondia 200: o gateway não reenvia, e o cliente
        // que pagou ficava com a assinatura 'pending' para sempre.
        console.error(`[Webhook:${gateway}] Failed to update subscription:`, updateErr.message)
        await logWebhookFailure(supabase, gateway, event.type, 'subscription_update_failed', { subscriptionId: sub.id })
        await desfazerMarcas()
        return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
      }
      assinaturaAlterada = true
      if (updateData.status === 'past_due') await avisarCliente(supabase, sub, 'falha')
      // Cancelada pelo próprio site já foi avisada lá (o status já era 'cancelled').
      if (updateData.status === 'cancelled' && (sub.status === 'active' || sub.status === 'past_due')) await avisarCliente(supabase, sub, 'cancelada')
    }

    // --- Update user's plan in profiles table ---
    if (effectiveType === 'subscription.activated' || effectiveType === 'subscription.renewed') {
      // Map subscription plan name → sub_plan enum ('free' | 'pro' | 'premium')
      let planEnum = 'free'
      if (sub.plan.toLowerCase().includes('premium')) planEnum = 'premium'
      else if (sub.plan.toLowerCase().includes('pro')) planEnum = 'pro'

      // Lookup plan UUID from plans table
      const { data: planData, error: planErr } = await comNovaTentativa(() => supabase.from('plans').select('id').eq('name', sub.plan).maybeSingle())
      if (planErr) {
        // A assinatura já foi gravada: não dá para pedir reenvio. O nível do plano
        // (que libera os recursos) segue sendo gravado, e plan_id fica como está.
        console.error(`[Webhook:${gateway}] Plano '${sub.plan}' não lido (sub ${sub.id}):`, planErr.message)
        await logWebhookFailure(supabase, gateway, event.type, 'plan_lookup_failed', { subscriptionId: sub.id })
      }

      // Assinar NÃO concede o selo: profiles.verified e kyc_status só mudam pela
      // conferência de identidade (/api/admin/verify-user).
      const profileUpdate: Record<string, any> = {
        subscription_status: 'active',
        plan_expires_at: updateData.current_period_end || null,
      }
      const { error: profErr } = await comNovaTentativa(() => supabase
        .from('profiles')
        .update(profileUpdate)
        .eq('id', sub.user_id))
      if (profErr) console.error(`[Webhook:${gateway}] Failed to update profiles:`, profErr.message)

      // ALSO update user_secrets.plan and plan_id — this is what PainelClient reads
      const { error: secErr } = await comNovaTentativa(() => supabase
        .from('user_secrets')
        .update({
          plan: planEnum,
          // Plano renomeado no admin não é achado pelo nome: a renovação mantém o
          // plano que a pessoa já tem em vez de apagá-lo.
          ...(planData?.id || (effectiveType === 'subscription.activated' && !planErr) ? { plan_id: planData?.id || null } : {}),
        })
        .eq('id', sub.user_id))
      // user_secrets.plan é o que libera o plano: falha aqui = cliente pagou e
      // continua Grátis. Fica registrada em webhook_failures (Monitoramento).
      if (secErr) {
        console.error(`[Webhook:${gateway}] Plano pago NÃO liberado em user_secrets (sub ${sub.id}):`, secErr.message)
        await logWebhookFailure(supabase, gateway, event.type, 'entitlement_update_failed', { subscriptionId: sub.id })
      }
      // Quem volta a assinar (ou sobe de plano) não pode herdar o prazo de
      // graça de um rebaixamento anterior -- ver lib/gateways/ad-quota-grace.ts.
      // Só na ATIVAÇÃO: a renovação mensal não deve, como efeito colateral de um
      // pagamento aprovado, começar a pausar anúncios de quem está acima do teto
      // porque o admin reduziu max_ads.
      // Exceção: a renovação que RECUPERA uma assinatura vencida ou em atraso. O
      // rebaixamento já agendou a pausa pelo teto do Grátis, e sem reavaliar aqui
      // os anúncios de quem acabou de pagar eram pausados dias depois.
      if (effectiveType === 'subscription.renewed' && sub.status !== 'active' && planData?.id) {
        await reavaliarCotaAnuncios(supabase, sub.user_id, planData?.id)
      }
      if (effectiveType === 'subscription.activated') await reavaliarCotaAnuncios(supabase, sub.user_id, planData?.id)
      // Na renovação também: se o cancelamento da antiga falhou na troca, tenta de novo.
      await encerrarSubstituidas({ supabase, sub, tipo: event.type })
      // Quem regularizou um atraso também recebe a confirmação.
      if (effectiveType === 'subscription.activated' || (event.type === 'subscription.activated' && sub.status === 'past_due')) {

        // F11 (auditoria 12/out/2026): confirmação de compra com o valor cobrado e,
        // quando a promoção de 50% valeu, o valor e a data da próxima cobrança.
        // Uma vez por pagamento (o paymentId acima já barra eventos duplicados) e
        // NUNCA derruba o webhook: qualquer falha de e-mail só vira log.
        try {
          const { data: authUser } = await supabase.auth.admin.getUserById(sub.user_id)
          const email = authUser?.user?.email
          if (email) {
            const { data: perfil } = await supabase.from('profiles').select('country').eq('id', sub.user_id).maybeSingle()
            const mensagem = montarEmailConfirmacao({
              plano: sub.plan,
              ciclo: sub.billing_cycle === 'annual' ? 'annual' : 'monthly',
              valorPago: Number(sub.price),
              moeda: sub.currency || 'BRL',
              precoCheio: sub.promo_first_cycle_pending && sub.promo_full_price != null ? Number(sub.promo_full_price) : null,
              proximaCobranca: updateData.current_period_end ? new Date(updateData.current_period_end) : null,
              idioma: idiomaPorPais(perfil?.country),
            })
            await enviarSemBloquear(email, mensagem, `confirmação da assinatura ${sub.id}`)
          }
        } catch (err: any) {
          console.warn(`[Webhook:${gateway}] Confirmação por e-mail não enviada para sub ${sub.id}: ${err?.message || err}`)
        }
      }
    }

    // BUG CORRIGIDO (validação de 2026-08-26, 3ª rodada): troca nativa de
    // plano (upgrade com pro-rata) agora só concede o entitlement do plano
    // novo QUANDO a fatura de proração é confirmada paga — não mais na hora
    // em que a chamada de update à Stripe retorna 200 (isso só garante que
    // o PREÇO mudou, não que o cliente pagou a diferença). Usa
    // event.metadata.plan_id (gravado em updateSubscriptionPlan) em vez de
    // casar por nome, que é mais frágil.
    if (effectiveType === 'subscription.plan_changed') {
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

    if (effectiveType === 'subscription.cancelled' || (effectiveType === 'payment.failed' && !isProrationFailure)) {
      // BUG CORRIGIDO (validação adversarial final): sub é encontrado pelo
      // gateway_subscription_id do evento — no cancelamento real de uma
      // assinatura ANTIGA durante uma troca entre gateways diferentes
      // (fallback "cancela e cria nova" logo acima em checkout/route.ts),
      // esse ID nunca muda de linha, mas o usuário já pode ter uma
      // assinatura NOVA e ativa por cima. Se este webhook de cancelamento
      // chegar atrasado (comum: o gateway confirma o cancelamento de forma
      // assíncrona), o downgrade abaixo sobrescreveria o entitlement da
      // assinatura nova com 'free', mesmo o cliente pagando em dia. Descarta
      // se já existe uma assinatura mais recente pra este usuário.
      // Tentativa abandonada não conta; a pendente conta, porque pode estar sendo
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
        return NextResponse.json({ received: true, handled: true, eventType: event.type })
      }
      const subMaisRecente = (maisRecentes || []).find((r: any) => r.current_period_end || r.status === 'pending')

      if (subMaisRecente) {
        console.warn(`[Webhook:${gateway}] Descartando downgrade de ${effectiveType} pra sub ${sub.id} — usuário ${sub.user_id} já tem a assinatura mais recente ${subMaisRecente.id} (provavelmente substituída por uma troca de plano)`)
        return NextResponse.json({ received: true, handled: true, eventType: event.type })
      }

      // Assinatura que nunca chegou a valer (sem período nenhum) não concedeu
      // plano: a falha ou o cancelamento dela não pode tirar o plano que o
      // cliente tem por outra assinatura ainda paga (ex.: troca de plano cuja
      // primeira cobrança foi recusada).
      if (!sub.current_period_end && (sub.status === 'pending' || sub.status === 'expired')) {
        console.info(`[Webhook:${gateway}] ${effectiveType} em sub ${sub.id}, que nunca foi ativada -- plano atual do usuário preservado.`)
        return NextResponse.json({ received: true, handled: true, eventType: event.type })
      }

      // Logic for cancellation/failure: DO NOT downgrade immediately if they still have paid days left.
      let downgradeNow = true
      if (sub.current_period_end) {
        if (new Date(sub.current_period_end) > new Date()) {
          downgradeNow = false
        }
      }

      const statusToSet = effectiveType === 'subscription.cancelled' ? 'cancelled' : 'past_due'

      const profileUpdate: any = { subscription_status: statusToSet }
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
        // BUG CORRIGIDO (achado ao vivo, 03/out/2026): este rebaixamento
        // nunca agendava o prazo de graça dos anúncios excedentes (só
        // enforce_plan_expiration agenda, e ele exige plan<>'free' e
        // plan_expires_at preenchido -- justamente o que acabou de ser
        // zerado aqui). Resultado: 5 anúncios ativos num plano Grátis de 3,
        // para sempre.
        await reavaliarCotaAnuncios(supabase, sub.user_id, 'GRATIS')
      }
    }

    return NextResponse.json({ received: true, handled: true, eventType: event.type })

  } catch (err) {
    if (!assinaturaAlterada) {
      try { await desfazerMarcas() } catch { /* quem chamou registra a falha */ }
    }
    throw err
  }
}

async function encerrarQuemUsaOsDias({ supabase, sub, tipo }: { supabase: ReturnType<typeof createAdminClient>; sub: any; tipo: string }): Promise<string[]> {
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
      } catch (err: any) {
        console.error(`[Webhook:${usa.gateway}] Falha ao parar a cobrança da sub ${usa.id}, paga com dias estornados:`, err?.message || err)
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

/**
 * Dinheiro devolvido (estorno total ou contestação): encerra o plano na hora e a
 * cobrança recorrente no gateway.
 */
async function encerrarPorEstorno({ supabase, gateway, adapter, event, sub, desfazerMarcas, aoAlterar }: {
  supabase: ReturnType<typeof createAdminClient>
  gateway: GatewayName
  adapter: GatewayAdapter
  event: WebhookEvent
  sub: any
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
      return NextResponse.json({ received: true, handled: true, ignored: 'refund_of_past_cycle', eventType: event.type })
    }
  }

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
    ...(jaValeu && new Date(sub.current_period_end) > new Date() ? { current_period_end: agora } : {}),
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
    } catch (err: any) {
      console.error(`[Webhook:${gateway}] Falha ao parar a cobrança da sub ${sub.id} estornada:`, err?.message || err)
      await logWebhookFailure(supabase, gateway, event.type, 'refund_cancel_failed', { subscriptionId: sub.id })
    }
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
  const maisNova = (maisNovas || []).find((r: any) => !encerradas.includes(r.id))
  if (jaValeu && !maisNova) {
    const { error: e1 } = await comNovaTentativa(() => supabase.from('user_secrets').update({ plan: 'free', plan_id: null }).eq('id', sub.user_id))
    const { error: e2 } = await comNovaTentativa(() => supabase.from('profiles').update({ subscription_status: 'cancelled', plan_expires_at: null }).eq('id', sub.user_id))
    if (e1 || e2) {
      console.error(`[Webhook:${gateway}] Estorno aplicado, mas o plano do usuário não caiu (sub ${sub.id}):`, (e1 || e2)?.message)
      await logWebhookFailure(supabase, gateway, event.type, 'entitlement_update_failed', { subscriptionId: sub.id })
    }
    await reavaliarCotaAnuncios(supabase, sub.user_id, 'GRATIS')
    await avisarCliente(supabase, sub, 'estorno')
  }
  return NextResponse.json({ received: true, handled: true, eventType: event.type })
}
