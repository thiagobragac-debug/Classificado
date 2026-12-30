import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { stripeAdapter, mercadoPagoAdapter, pagarmeAdapter, asaasAdapter, GatewayName, GatewayAdapter } from '@/lib/gateways'
import { resolverIpConfiavel, ipParaRateLimit } from '@/lib/seguranca/ip-utils'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { logWebhookFailure } from './webhook-failure-log'
import { lerCorpoLimitado } from '@/lib/seguranca/read-limited-body'
import { aplicarEventoPagamento } from '@/lib/gateways/aplicar-evento'

export { aplicarEventoPagamento } from '@/lib/gateways/aplicar-evento'

const MAX_CORPO_WEBHOOK = 1024 * 1024 // 1 MB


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

  } catch (err) {
    console.error('[Webhook] Error:', (err as Error).message)
    // `gateway`/`supabase` são const dentro do try acima, fora de escopo
    // aqui -- cliente novo só pra este log best-effort.
    await logWebhookFailure(createAdminClient(), 'unknown', undefined, 'unhandled_exception', { message: (err as Error).message })
    // Return 400 on auth/signature/token/config errors so gateway will retry
    // Return 200 on logic errors to stop infinite retries
    //
    // BUG CORRIGIDO (validação do zero, 4ª rodada): "webhook secret not
    // configured" e "timestamp outside tolerance" não batiam em nenhum
    // padrão daqui — caíam no ramo 200 "sucesso", a Stripe nunca reenviava,
    // e o evento se perdia em silêncio pra sempre. Isso já era grave antes;
    // ficou crítico na 3ª/4ª rodada porque o entitlement de troca nativa
    // de plano passou a depender 100% deste webhook chegar de verdade.
    const isAuthError = (err as Error).message?.includes('Invalid signature') ||
      (err as Error).message?.includes('Invalid Stripe') ||
      (err as Error).message?.includes('Invalid MP') ||
      (err as Error).message?.includes('Invalid Asaas') ||
      (err as Error).message?.includes('Invalid Pagar') ||
      (err as Error).message?.includes('not configured') ||
      (err as Error).message?.includes('outside tolerance') ||
      // BUG CORRIGIDO (achado ao vivo, varredura de segurança, 2026-09-24):
      // cobria só "Missing ... signature" (Stripe/MP) — pagarme.ts lança
      // 'Missing Pagar.me Authorization header' (sem a palavra "signature"),
      // caindo no branch de 500 igual um bug de código real, mesmo sendo uma
      // rejeição de auth esperada (webhook malformado/sem credencial).
      ((err as Error).message?.includes('Missing') && ((err as Error).message?.includes('signature') || (err as Error).message?.includes('Authorization')))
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
