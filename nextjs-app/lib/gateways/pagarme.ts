import { GatewayAdapter, WebhookEvent, GatewayDeclinedError, recusadoPeloGateway } from './types'
import { assinaturaConfere } from './signature'
import { diaDoMesBrasil, inicioDoDiaNoBrasil } from './data-brasil'

type CobrancaPagarme = { id?: string; status?: string; amount?: number; paid_at?: string; canceled_amount?: number }
type FaturaPagarme = { id: string; status?: string; subscription?: { id?: string }; subscription_id?: string; charge?: CobrancaPagarme }

type PedidoPagarme = { code?: string; status?: string; metadata?: Record<string, string>; charges?: CobrancaPagarme[] }
const codigoDaDiferenca = (assinatura: string) => `dif_${assinatura}`

export function pagarmeAdapter(apiKey: string): GatewayAdapter {
  const basicAuth = `Basic ${Buffer.from(apiKey + ':').toString('base64')}`
  
  return {
    name: 'pagarme',
    adiaPrimeiraCobranca: true,
    async createSubscription(plan, user, paymentData, subscriptionId) {
      // Diferente da Asaas: a tokenização da Pagar.me (POST /core/v5/tokens)
      // autentica só com a public_key, no parâmetro de query `appId` — nunca a
      // secret_key. Por isso pode (e deve) ser chamada DIRETO DO NAVEGADOR,
      // como já é feito com Stripe Elements/MP Bricks; não existe aqui o
      // problema que forçou o proxy de tokenização da Asaas
      // (app/api/checkout/tokenize-card). O card em claro não precisa passar
      // pelo nosso servidor — só falta o cliente chamar essa tokenização e
      // mandar o `id` (ex.: "token_xxx") resultante como gatewayToken.
      if (paymentData.method !== 'card' || !paymentData.billingAddress || !paymentData.doc) {
        throw new Error('Pagar.me: Checkout transparente requer CPF/CNPJ, endereço, e cartão de crédito ou token.')
      }
      if (!paymentData.gatewayToken && !paymentData.creditCard) {
        throw new Error('Pagar.me: Checkout transparente requer CPF/CNPJ, endereço, e cartão de crédito ou token.')
      }

      const price = plan.price

      const interval = plan.billingCycle === 'annual' ? 'year' : 'month'
      const intervalCount = 1
      const docClean = paymentData.doc ? paymentData.doc.replace(/\D/g, '') : ''
      const docType = docClean.length === 14 ? 'CNPJ' : 'CPF'
      const customerType = docType === 'CNPJ' ? 'company' : 'individual'
      let phoneClean = (paymentData.phone || '11999999999').replace(/\D/g, '')
      if (phoneClean.length === 10) {
        phoneClean = phoneClean.slice(0, 2) + '9' + phoneClean.slice(2)
      } else if (phoneClean.length < 10) {
        phoneClean = '11999999999' // safe fallback for testing
      }

      // O billing address do cartão NUNCA é tokenizado pela Pagar.me ("a
      // entidade de billing address do cartão não é tokenizada") — precisa ser
      // enviado aqui de novo mesmo usando card_token.
      const billingAddress = {
        line_1: `${paymentData.billingAddress.number}, ${paymentData.billingAddress.street}, ${paymentData.billingAddress.neighborhood}`,
        zip_code: paymentData.billingAddress.cep.replace(/\D/g, ''),
        city: paymentData.billingAddress.city,
        state: paymentData.billingAddress.state,
        country: 'BR'
      }

      // card_token (gerado por POST /core/v5/tokens no navegador, com a
      // public_key) substitui os dados crus do cartão.
      //
      // BUG CORRIGIDO (achado ao vivo contra o sandbox real, 2026-09-02):
      // a doc do objeto "credit_card" (usado em pedidos/orders) diz que
      // card_token é propriedade direta, não aninhada — mas em
      // /subscriptions isso só vale pela metade. Testado empiricamente
      // (4 variações, cartão de teste "sucesso total" da Pagar.me
      // 4000000000000010):
      //   - card_token aninhado em `card` (como antes) -> 422, a API
      //     tenta validar `card` como se fossem dados crus e ignora
      //     card_token silenciosamente.
      //   - card_token no nível raiz SEM billing_address em `card` -> a
      //     assinatura é criada (200) mas a 1ª cobrança falha com
      //     "billing | value is required" (o adquirente exige endereço
      //     de cobrança do cartão e ele não estava chegando).
      //   - card_token no nível raiz billing_address como irmão (raiz)
      //     -> mesma falha acima.
      //   - card_token no nível raiz + `card: { billing_address }` (SEM
      //     card_token aninhado) -> cobrança "paid", assinatura "active".
      // Ou seja: card_token e billing_address não podem estar no mesmo
      // objeto `card` — card_token vai solto na raiz, billing_address
      // continua dentro de `card`.
      const cardToken = paymentData.gatewayToken
      const card = cardToken
        ? { billing_address: billingAddress }
        : {
            number: paymentData.creditCard!.number,
            holder_name: paymentData.creditCard!.holderName,
            exp_month: parseInt(paymentData.creditCard!.expMonth, 10),
            exp_year: parseInt(paymentData.creditCard!.expYear, 10),
            cvv: paymentData.creditCard!.cvv,
            billing_address: billingAddress
          }

      // BUG CORRIGIDO (achado ao vivo contra o sandbox real, 2026-09-02 —
      // primeira vez que este adapter foi testado com credenciais válidas):
      // billing_type='exact_day' exige billing_day (dia do mês em que a
      // cobrança recorrente acontece) — confirmado pela própria API real
      // ("The billing_day field is required if the billing_type is equal
      // to 'exact_day'"), toda criação de assinatura falhava com 422 sem
      // esse campo. Usa o dia de hoje (assinatura começa e cobra todo mês
      // no mesmo dia) — mesmo padrão de "cobra a partir de hoje" que
      // stripe.ts/asaas.ts já usam.
      // F14 (auditoria 12/out/2026) -- CONFIRMADO ao vivo no sandbox em 13/out:
      // a API recusa billing_day > 28 com 422 ("must be less than or equal to
      // 28"). Nos dias 29, 30 e 31 TODO checkout mensal falhava, e o adapter
      // convertia o 422 em GatewayDeclinedError => "pagamento recusado" falso.
      // Limitar a 28 também não serve: a 1ª fatura deixa de ser imediata
      // (next_billing_at vai para o dia 28 seguinte e nada é cobrado agora).
      // Nesses dias usa billing_type 'prepaid' (testado: cobra NA HORA e agenda a
      // próxima para o mesmo dia do mês seguinte). O dia vem do calendário de
      // Brasília (o servidor roda em UTC e, entre 21h e 24h BRT, já estaria no
      // dia seguinte).
      const billingDay = diaDoMesBrasil()
      // BUG CORRIGIDO (achado ao vivo no sandbox real, 2026-10-03): 'exact_day'
      // só aceita interval 'month' ("The billing type exact_day allows only
      // the 'month' as type interval") -- toda assinatura ANUAL pelo Pagar.me
      // falhava com 502. 'prepaid' (cobra no início de cada período, sem
      // billing_day) aceita 'year'; testado: assinatura ativa, ciclo anual
      // faturado na hora.
      // Com dias já pagos a assinatura nasce 'future', sem fatura, e a primeira
      // cobrança sai em start_at (conferido na loja de teste; a hora é ignorada).
      const billingFields = plan.primeiraCobranca
        ? { billing_type: 'prepaid' as const, start_at: plan.primeiraCobranca }
        : (plan.billingCycle === 'annual' || billingDay > 28)
        ? { billing_type: 'prepaid' as const }
        : { billing_type: 'exact_day' as const, billing_day: billingDay }
      const body = {
        payment_method: 'credit_card',
        interval,
        interval_count: intervalCount,
        ...billingFields,
        items: [{
          description: plan.name,
          quantity: 1,
          pricing_scheme: { price: Math.round(price * 100) }
        }],
        customer: {
          name: user.name || paymentData.creditCard?.holderName,
          email: user.email,
          type: customerType,
          document: docClean,
          // Achado de verificação contra a doc oficial (2026-08-24):
          // document_type não é obrigatório no schema, mas aparece PAREADO
          // com document em todo exemplo funcional da doc de criar
          // assinatura — faltava aqui mesmo já tendo o valor calculado
          // (docType) para decidir customerType. Sem ele, a checagem
          // antifraude da primeira cobrança da assinatura (que a doc de
          // erros menciona exigir dados completos do cliente) corre com
          // menos informação do que o esperado pela API.
          document_type: docType,
          phones: {
            mobile_phone: {
              country_code: '55',
              area_code: phoneClean.slice(0, 2),
              number: phoneClean.slice(2, 11)
            }
          }
        },
        ...(cardToken ? { card_token: cardToken } : {}),
        card,
        metadata: { user_id: user.id, subscription_id: subscriptionId }
      }

      const response = await fetch('https://api.pagar.me/core/v5/subscriptions', {
        method: 'POST',
        headers: {
          'Authorization': basicAuth,
          'Content-Type': 'application/json',
          // CORRIGIDO (verificação contra a doc oficial, 2026-08-24): o
          // comentário aqui afirmava que "a doc confirma suporte a este
          // header" neste endpoint especificamente — não é bem isso. A doc
          // de idempotência (docs.pagar.me/docs/o-que-é) documenta
          // "Idempotency-Key" como mecanismo GERAL da API (chave expira 24h
          // em produção, 5min em sandbox; requisição concorrente com a
          // mesma chave devolve 409), mas as páginas de referência OpenAPI
          // do próprio endpoint de criar assinatura não listam esse header
          // como parâmetro. Mantido por ser uma proteção razoável e de baixo
          // risco (evita cobrar duas vezes num retry de rede), só não é
          // "confirmado por escrito" para /subscriptions especificamente.
          'Idempotency-Key': `pagarme-sub-${subscriptionId}`,
        },
        body: JSON.stringify(body)
      })
      
      if (!response.ok) {
        const detalhe = `Pagar.me erro na assinatura: ${await response.text()}`
        // 4xx: o gateway RESPONDEU e rejeitou (ex.: "card verification
        // failed") -- recusa definitiva, a rota devolve 402 e o modal troca o
        // checkoutId. 5xx/timeout continuam ambíguos (podem ter cobrado).
        throw recusadoPeloGateway(response.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }

      const data = await response.json()

      // BUG CRÍTICO CORRIGIDO (achado ao vivo no sandbox real, 2026-10-03): a
      // Pagar.me responde HTTP 200 e CRIA a assinatura mesmo quando a 1ª
      // cobrança é recusada -- o sinal é `status: 'failed'` no corpo (a fatura
      // e a cobrança também ficam 'failed'). Sem esta checagem o checkout
      // devolvia sucesso: o cliente via "assinatura ativada", a linha local
      // ficava 'pending' sem nunca ativar e o cupom era consumido sem
      // reversão. Tratar como falha faz a rota apagar o lock, reverter o
      // cupom e devolver o erro amigável (mesmo caminho de qualquer recusa).
      if (data.status === 'failed') {
        try {
          const cancel = await fetch(`https://api.pagar.me/core/v5/subscriptions/${data.id}`, {
            method: 'DELETE',
            headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ cancel_pending_invoices: true }),
          })
          // 412 = "já está cancelada" (comportamento real desta API, ver
          // cancelSubscription). Qualquer outro não-ok fica no log para
          // revisão: a assinatura 'failed' pode ter retentativa de cobrança.
          if (!cancel.ok && cancel.status !== 404 && cancel.status !== 412) {
            console.error(`[Pagar.me] Falha ao cancelar a assinatura 'failed' ${data.id} (HTTP ${cancel.status}) -- revisão manual necessária`)
          }
        } catch (err) {
          console.error(`[Pagar.me] Erro ao cancelar a assinatura 'failed' ${data.id} -- revisão manual necessária:`, (err as Error | undefined)?.message)
        }
        throw new GatewayDeclinedError('Pagar.me: primeira cobrança da assinatura recusada (status=failed)')
      }

      // Transparent checkout: no checkoutUrl
      return { 
        checkoutUrl: '',
        gatewaySubscriptionId: data.id,
        gatewayCustomerId: data.customer?.id
      }
    },
    
    async validateWebhook(body, headers, secret) {
      // RESOLVIDO (confirmado ao vivo no painel real da Pagar.me,
      // 2026-09-02 — a rodada de 24/08 tinha varrido só a documentação
      // pública e não achado nada; o mecanismo real só aparece na TELA de
      // cadastro de webhook, atrás de um toggle "Habilitar autenticação",
      // nunca documentado publicamente). Não é HMAC nenhum: é HTTP Basic
      // Auth simples ("Usuário do Webhook" + "Senha do Webhook" na UI deles)
      // — a Pagar.me manda `Authorization: Basic base64(usuario:senha)` na
      // notificação. `pagarme_webhook_secret` agora guarda os dois valores
      // juntos no formato `usuario:senha` (mesmo texto que se cola direto
      // da UI deles, sem transformação).
      if (!secret || !secret.includes(':')) {
        throw new Error('Pagar.me webhook secret not configured (esperado usuario:senha). Rejecting webhook.')
      }

      const authHeader = headers['authorization']
      if (!authHeader) throw new Error('Missing Pagar.me Authorization header')

      const expectedAuth = `Basic ${Buffer.from(secret, 'utf8').toString('base64')}`
      if (!assinaturaConfere(expectedAuth, authHeader)) {
        throw new Error('Invalid Pagar.me webhook credentials')
      }

      const event = JSON.parse(body)
      let type: WebhookEvent['type'] = 'unknown'
      const dataObj = event.data || {}

      // BUG CRÍTICO CORRIGIDO: para eventos charge.* (event.data = objeto
      // Cobrança), a doc oficial confirma que Charge NÃO tem campo
      // 'subscription' nem 'subscription_id' — só o objeto Fatura (Invoice,
      // em event.data.invoice) tem 'subscription'. A condição antiga
      // (`event.data?.subscription`) era sempre falsa para charge.*, então
      // ativação/renovação via esse evento nunca era reconhecida e caía
      // silenciosamente em 'unknown'. Só invoice.paid/invoice.payment_failed
      // funcionavam, porque ali event.data já É o Invoice.
      const subscriptionRef = dataObj.subscription || dataObj.invoice?.subscription

      // Pagar.me v5 real event names (lista completa de docs.pagar.me/
      // reference/eventos-de-webhook-1, verificada nesta sessão — a única
      // lista de subscription.* documentada na v5 atual é
      // subscription.created/subscription.canceled, sem updated/suspended):
      // - Ativação/renovação: 'charge.paid' ou 'invoice.paid'
      // - Cancelamento: 'subscription.canceled' (uma L — grafia americana do Pagar.me)
      // - Falha: 'charge.payment_failed' / 'invoice.payment_failed'
      if (event.type === 'charge.paid' || event.type === 'invoice.paid') {
        if (subscriptionRef) type = 'subscription.activated'
      }
      // Note: webhook handler converts 'activated' to 'renewed' for already-active subscriptions
      if (event.type === 'subscription.canceled') type = 'subscription.cancelled'
      // Estorno total e contestação encerram o plano (2026-12-25): até aqui o
      // estorno era tratado como cobrança recusada e o acesso seguia até o fim do
      // período já devolvido. Estorno parcial é 'charge.partial_canceled'.
      //
      // Formato REAL (estorno feito na loja de teste em 25/12/2026): na cobrança,
      // a fatura vem resumida e o vínculo é o texto `invoice.subscriptionId`, não
      // o objeto `invoice.subscription`. Sem ler esse campo o estorno era
      // ignorado e só `invoice.canceled` chegava, como "pagamento falhou".
      // Usado só no estorno: a ativação segue vindo de invoice.paid.
      const idAssinatura = subscriptionRef?.id || dataObj.invoice?.subscriptionId || dataObj.invoice?.subscription_id
      const cobrancaEstornada = event.type === 'charge.refunded' || event.type === 'charge.chargedback'
      // Fatura cancelada DEPOIS de paga é o mesmo estorno visto pela fatura.
      const faturaEstornada = event.type === 'invoice.canceled' && !!dataObj.charge?.paid_at && dataObj.charge?.status === 'canceled'
      if ((cobrancaEstornada || faturaEstornada) && idAssinatura) type = 'payment.refunded'
      // A diferença de uma troca de plano é cobrança avulsa, sem assinatura: o vínculo é o código.
      const codigo = String(dataObj.code || dataObj.order?.code || '')
      const daDiferenca = !idAssinatura && codigo.startsWith(codigoDaDiferenca('')) ? codigo.slice(codigoDaDiferenca('').length) : ''
      if (cobrancaEstornada && daDiferenca) type = 'difference.refunded'
      const pagoEm = faturaEstornada ? dataObj.charge.paid_at : (dataObj.paid_at || dataObj.created_at)
      // ACHADO DE VERIFICAÇÃO CONTRA A DOC (2026-08-24): 'charge.refunded' e
      // 'invoice.canceled' existem na lista oficial de eventos e antes
      // caíam em 'unknown' — uma assinatura estornada ou com a fatura
      // cancelada ficava presa em 'active' para sempre, sem nenhum sinal
      // chegar até aqui. Mapeados para 'payment.failed' (o handler marca
      // past_due e só derruba o plano se o período pago já tiver acabado —
      // o mesmo tratamento conservador já usado para uma cobrança recusada).
      if (
        event.type === 'charge.payment_failed' ||
        event.type === 'invoice.payment_failed' ||
        (event.type === 'invoice.canceled' && !faturaEstornada)
      ) {
        if (subscriptionRef) type = 'payment.failed'
      }

      // F02: identidade do pagamento = a FATURA. invoice.paid traz a fatura em
      // event.data; charge.paid traz a cobrança, que aponta para a fatura em
      // data.invoice. Os dois eventos da mesma fatura precisam dar o mesmo id.
      const paymentId =
        type === 'subscription.activated'
          ? (event.type === 'invoice.paid' ? dataObj.id : (dataObj.invoice?.id || dataObj.invoice_id))
          : undefined

      return {
        type,
        eventId: event.id,
        ...(paymentId ? { paymentId: String(paymentId) } : {}),
        ...(type === 'payment.refunded' && pagoEm ? { paidAt: String(pagoEm) } : {}),
        ...(event.type === 'charge.chargedback' ? { contestacao: true } : {}),
        gatewaySubscriptionId: (type === 'difference.refunded' ? daDiferenca : type === 'payment.refunded' ? idAssinatura : subscriptionRef?.id) || dataObj.id,
        gatewayCustomerId: dataObj.customer?.id || subscriptionRef?.customer?.id,
        userEmail: dataObj.customer?.email || subscriptionRef?.customer?.email,
        // Pagar.me v5: metadata is on the charge/invoice object, not on the subscription directly
        externalReference: dataObj.metadata?.subscription_id || subscriptionRef?.metadata?.subscription_id,
        raw: event
      }
    },

    // Troca de cartão: comportamento conferido na loja de teste (27/12/2026). O PATCH do
    // cartão da assinatura não cobra e mantém a data; o da COBRANÇA recusada a cobra de
    // novo na hora. POST /charges/{id}/retry não serve: usa o cartão antigo.
    async consultarCobranca(gatewaySubscriptionId) {
      const ler = async (caminho: string) => {
        const r = await fetch(`https://api.pagar.me/core/v5/${caminho}`, { headers: { 'Authorization': basicAuth } })
        if (r.status === 404) return null
        if (!r.ok) throw new Error(`Pagar.me: falha ao ler ${caminho.split('?')[0]} (HTTP ${r.status})`)
        return r.json()
      }
      const s = await ler(`subscriptions/${gatewaySubscriptionId}`)
      if (!s || s.status === 'canceled') return { encerrada: true, atraso: null }
      type Fatura = { status: string; created_at?: string; amount?: number; subscription?: { id?: string }; subscription_id?: string; charge?: { id?: string; status?: string; amount?: number; last_transaction?: { success?: boolean } } }
      const faturas: Fatura[] = (await ler(`invoices?subscription_id=${gatewaySubscriptionId}&size=30`))?.data || []
      // Só a mais recente: ciclos antigos não pagos não são cobrados de surpresa.
      const ultima = faturas
        .filter(f => (f.subscription?.id || f.subscription_id) === gatewaySubscriptionId)
        .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())[0]
      const c = ultima?.charge
      const recusada = c?.status === 'failed' || (c?.status === 'pending' && c.last_transaction?.success === false)
      if (!ultima || !c?.id || !recusada || ['paid', 'canceled'].includes(ultima.status)) return { encerrada: false, atraso: null }
      return { encerrada: false, atraso: { id: c.id, valor: Number(c.amount ?? ultima.amount) / 100, moeda: 'BRL' } }
    },

    async trocarCartao(gatewaySubscriptionId, token, enderecoReserva) {
      const headers = { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
      const url = `https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}`
      const lida = await fetch(url, { headers })
      if (!lida.ok) throw new Error(`Pagar.me: falha ao ler a assinatura (HTTP ${lida.status})`)
      // O endereço nunca vem no token: reaproveita o do cartão atual.
      const atual = (await lida.json()).card?.billing_address
      const endereco = atual?.line_1 && atual?.zip_code
        ? { line_1: atual.line_1, zip_code: atual.zip_code, city: atual.city, state: atual.state, country: atual.country || 'BR' }
        : enderecoReserva && {
            line_1: `${enderecoReserva.number}, ${enderecoReserva.street}, ${enderecoReserva.neighborhood}`,
            zip_code: enderecoReserva.cep.replace(/\D/g, ''), city: enderecoReserva.city, state: enderecoReserva.state, country: 'BR',
          }
      if (!endereco) throw new Error('Pagar.me: sem endereço de cobrança para o cartão novo')
      const r = await fetch(`${url}/card`, { method: 'PATCH', headers, body: JSON.stringify({ card_token: token, card: { billing_address: endereco } }) })
      if (!r.ok) {
        const detalhe = `Pagar.me erro ao trocar o cartão: ${await r.text()}`
        throw recusadoPeloGateway(r.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      const id = (await r.json())?.card?.id
      if (!id) throw new Error('Pagar.me: troca de cartão sem o cartão na resposta')
      return String(id)
    },

    async cobrarAtraso(cobranca, cartao) {
      const r = await fetch(`https://api.pagar.me/core/v5/charges/${cobranca.id}/card`, {
        method: 'PATCH',
        headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ card_id: cartao, update_subscription: false }),
      })
      // 412: a cobrança mudou de situação no meio (a retentativa automática a pagou, por exemplo).
      if (r.status === 412) return { resultado: 'em_andamento' }
      if (!r.ok) throw new Error(`Pagar.me erro ao cobrar a fatura em atraso: ${await r.text()}`)
      const c = await r.json()
      if (c.status === 'failed') return { resultado: 'recusada' }
      const fatura = c.invoice?.id || c.invoice_id
      return c.status === 'paid' && fatura ? { resultado: 'paga', paymentId: String(fatura) } : { resultado: 'em_andamento' }
    },

    // A Pagar.me ignora filtro por metadata (conferido na loja de teste, 27/12/2026):
    // procura pela data de criação e confere o metadata de cada uma. A conta é
    // compartilhada com o ERP, então as assinaturas dele também aparecem aqui.
    async localizarAssinatura(subscriptionId, criadaEm) {
      const t = new Date(criadaEm).getTime()
      for (let pagina = 1; pagina <= 20; pagina++) {
        const q = new URLSearchParams({
          created_since: new Date(t - 600000).toISOString(), created_until: new Date(t + 1800000).toISOString(),
          size: '30', page: String(pagina),
        })
        const r = await fetch(`https://api.pagar.me/core/v5/subscriptions?${q}`, { headers: { 'Authorization': basicAuth } })
        if (!r.ok) throw new Error(`Pagar.me: falha ao procurar a compra (HTTP ${r.status})`)
        const lista = (await r.json())?.data
        if (!Array.isArray(lista)) throw new Error('Pagar.me: lista de assinaturas sem dados')
        const achada = lista.find((s: { id: string; metadata?: Record<string, string> }) => s.metadata?.subscription_id === subscriptionId)
        if (achada) return String(achada.id)
        if (lista.length < 30) return null
      }
      throw new Error('Pagar.me: assinaturas demais no período para procurar a compra')
    },

    async consultarPagamento(gatewaySubscriptionId) {
      const ler = async (caminho: string) => {
        const r = await fetch(`https://api.pagar.me/core/v5/${caminho}`, { headers: { 'Authorization': basicAuth } })
        if (r.status === 404) return null
        if (!r.ok) throw new Error(`Pagar.me: falha ao ler ${caminho.split('?')[0]} (HTTP ${r.status})`)
        return r.json()
      }
      const s = await ler(`subscriptions/${gatewaySubscriptionId}`)
      if (!s || s.status === 'canceled') return { situacao: 'nao_pago' }
      if (s.status === 'future') return { situacao: 'agendada' }
      const faturas: FaturaPagarme[] = (await ler(`invoices?subscription_id=${gatewaySubscriptionId}&size=30`))?.data || []
      // Confere o dono de cada fatura: se o filtro fosse ignorado, a fatura paga de
      // OUTRO cliente (a conta é compartilhada com o ERP) ativaria este plano.
      const minhas = faturas.filter(f => (f.subscription?.id || f.subscription_id) === gatewaySubscriptionId)
      const paga = minhas.find(f => f.status === 'paid')
      if (paga) {
        const pagamentos = minhas.filter(f => f.status === 'paid' && f.charge?.paid_at).map(f => ({ id: String(f.id), em: String(f.charge!.paid_at) }))
        return { situacao: 'pago', paymentId: String(paga.id), ...(pagamentos.length ? { pagamentos } : {}) }
      }
      if (minhas.length === 0) return { situacao: 'desconhecido', motivo: 'nenhuma fatura desta assinatura na resposta' }
      return { situacao: 'nao_pago' }
    },

    async devolverPagamento(gatewaySubscriptionId) {
      const chamar = (caminho: string, init?: RequestInit) =>
        fetch(`https://api.pagar.me/core/v5/${caminho}`, { ...init, headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' } })
      const r = await chamar(`invoices?subscription_id=${gatewaySubscriptionId}&size=30`)
      if (!r.ok) throw new Error(`Pagar.me: falha ao ler as faturas (HTTP ${r.status})`)
      const lista = (await r.json())?.data
      if (!Array.isArray(lista)) throw new Error('Pagar.me: lista de faturas sem dados')
      // Confere o dono de cada fatura: a conta é compartilhada com o ERP e devolver a
      // de outro cliente seria irreversível.
      const faturas: { charge?: CobrancaPagarme }[] = lista.filter((f: FaturaPagarme) => (f.subscription?.id || f.subscription_id) === gatewaySubscriptionId && f.charge?.id)
      // Quem subiu de plano pagou também a diferença, em pedido avulso (cobrarDiferenca).
      const p = await chamar(`orders?code=${codigoDaDiferenca(gatewaySubscriptionId)}&size=30`)
      if (!p.ok) throw new Error(`Pagar.me: falha ao ler as diferenças de plano (HTTP ${p.status})`)
      const pedidos = (await p.json())?.data
      // As diferenças voltam ANTES da fatura: o aviso de estorno da fatura encerra a assinatura, e uma
      // falha dali em diante deixaria a diferença retida, sem nova tentativa possível.
      const minhas: { charge?: CobrancaPagarme }[] = []
      if (!Array.isArray(pedidos)) throw new Error('Pagar.me: lista de pedidos sem dados')
      for (const pedido of pedidos as PedidoPagarme[]) {
        if (pedido.code === codigoDaDiferenca(gatewaySubscriptionId)) minhas.push(...(pedido.charges || []).filter(c => c.id).map(charge => ({ charge })))
      }
      minhas.push(...faturas)
      const devolvida = (c: CobrancaPagarme | null | undefined) => c?.status === 'canceled' && Number(c.canceled_amount || 0) > 0
      let algum = false
      for (const { charge } of minhas) {
        if (devolvida(charge)) { algum = true; continue }
        if (charge!.status !== 'paid') continue
        const d = await chamar(`charges/${charge!.id}`, { method: 'DELETE' })
        let c = d.ok ? await d.json().catch(() => null) : null
        // Pedido repetido ou resposta perdida: quem diz se devolveu é a própria cobrança.
        if (!devolvida(c)) {
          const l = await chamar(`charges/${charge!.id}`)
          c = l.ok ? await l.json() : null
        }
        if (!devolvida(c)) throw new Error(`Pagar.me: devolução da cobrança ${charge!.id} não confirmada (HTTP ${d.status}, situação '${c?.status}')`)
        algum = true
      }
      return algum ? 'devolvido' : 'nada_pago'
    },

    // Conferido na API de teste (scripts/validacao/diferenca-pagarme.test.ts, 30/12/2026): a recusa
    // vem com HTTP 200 e situação 'failed', e a mesma chave devolve o mesmo pedido.
    async cobrarDiferenca(gatewaySubscriptionId, valor, descricao, chave, destino) {
      const headers = { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
      const lida = await fetch(`https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}`, { headers })
      if (!lida.ok) throw new Error(`Pagar.me: falha ao ler a assinatura (HTTP ${lida.status})`)
      const s = await lida.json()
      if (!s.customer?.id || !s.card?.id) throw new GatewayDeclinedError('Pagar.me: assinatura sem cartão salvo para cobrar a diferença')
      const corpo = JSON.stringify({
        code: codigoDaDiferenca(gatewaySubscriptionId),
        metadata: { checkout_id: chave, destino },
        customer_id: s.customer.id,
        items: [{ code: 'diferenca-de-plano', amount: Math.round(valor * 100), description: descricao, quantity: 1 }],
        payments: [{ payment_method: 'credit_card', credit_card: { card_id: s.card.id, installments: 1, operation_type: 'auth_and_capture' } }],
      })
      const pedir = () => fetch('https://api.pagar.me/core/v5/orders', {
        method: 'POST', headers: { ...headers, 'Idempotency-Key': `pagarme-dif-${chave}` }, body: corpo,
      })
      // Resposta perdida: a mesma chave devolve o mesmo pedido, sem cobrar outra vez.
      let r = await pedir().catch(() => null)
      if (!r || r.status >= 500) r = await pedir()
      if (!r.ok) {
        const detalhe = `Pagar.me erro ao cobrar a diferença: ${await r.text()}`
        throw recusadoPeloGateway(r.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      const pedido: PedidoPagarme = await r.json()
      const c = pedido.charges?.[0]
      if (c?.status === 'paid') return
      if (c?.status === 'failed' || c?.status === 'canceled' || pedido.status === 'failed') throw new GatewayDeclinedError('Pagar.me: diferença de plano recusada')
      // Em análise: desfaz para não cobrar depois de a tela ter dito que não deu certo.
      if (c?.id) {
        const d = await fetch(`https://api.pagar.me/core/v5/charges/${c.id}`, { method: 'DELETE', headers })
        if (d.ok && (await d.json().catch(() => null))?.status === 'canceled') throw new GatewayDeclinedError('Pagar.me: diferença de plano em análise, cancelada')
      }
      throw new Error(`Pagar.me: cobrança da diferença sem resultado (situação '${c?.status}')`)
    },

    async diferencasPagas(gatewaySubscriptionId) {
      const code = codigoDaDiferenca(gatewaySubscriptionId)
      const r = await fetch(`https://api.pagar.me/core/v5/orders?code=${code}&size=30`, { headers: { 'Authorization': basicAuth } })
      if (!r.ok) throw new Error(`Pagar.me: falha ao ler as diferenças de plano (HTTP ${r.status})`)
      const pedidos = (await r.json())?.data
      if (!Array.isArray(pedidos)) throw new Error('Pagar.me: lista de pedidos sem dados')
      return (pedidos as PedidoPagarme[]).filter(p => p.code === code && p.metadata?.checkout_id).flatMap(p =>
        (p.charges || []).filter(c => c.status === 'paid').map(c => ({ chave: p.metadata!.checkout_id, destino: p.metadata!.destino || '', valor: Number(c.amount || 0) / 100, ...(c.paid_at ? { em: c.paid_at } : {}) })))
    },

    async cancelSubscription(gatewaySubscriptionId) {
      const response = await fetch(`https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}`, {
        method: 'DELETE',
        headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' },
        // BUG CORRIGIDO: o nome documentado é 'cancel_pending_invoices', e vai
        // no CORPO da requisição DELETE — não '?cancel_pending=true' na
        // query string. APIs REST costumam ignorar parâmetro de query
        // desconhecido em silêncio, então a chamada antiga "funcionava"
        // (DELETE retornava 200) mas nunca controlava de fato esse
        // comportamento — o resultado real dependia só do valor default
        // (true) que a própria Pagar.me já usa quando o campo não é enviado.
        body: JSON.stringify({ cancel_pending_invoices: true }),
      })

      // Mesma correção idempotente aplicada nos 4 adapters (achado ao vivo,
      // 2026-09-01, ver comentário equivalente em stripe.ts): se o gateway já
      // não tem essa assinatura, o objetivo (parar de cobrar) já está
      // cumprido.
      //
      // BUG CORRIGIDO (primeiro teste ao vivo real deste adapter contra o
      // sandbox, 2026-09-02): ao contrário dos outros 3 gateways (que
      // respondem 404 pra "assinatura já não existe"), a Pagar.me responde
      // **412 Precondition Failed** com {"message":"This subscription is
      // canceled."} quando a assinatura já está cancelada — reproduzido ao
      // vivo cancelando a mesma assinatura de teste 2x seguidas. O check só
      // com 404 (copiado dos outros adapters sem validar contra a API real
      // desta) nunca teria pego esse caso — reativação de assinatura
      // (admin, flip de status local) travaria aqui exatamente como o bug
      // original (já corrigido nos outros 3) descrevia.
      if (!response.ok && response.status !== 404 && response.status !== 412) {
        throw new Error(`Pagar.me cancel error: ${await response.text()}`)
      }
    },

    // BUG CORRIGIDO (validação do zero, rodada 6): sem este método, toda
    // troca de plano na Pagar.me caía no fallback de cancelar a assinatura
    // antiga e criar uma nova — cobrando o preço cheio na hora, mesmo em
    // DOWNGRADE (contradizendo o FAQ de /planos). A Pagar.me v5 documenta
    // PATCH /core/v5/subscriptions/{id}/items/{item_id} pra atualizar o
    // pricing_scheme de um item de assinatura já existente, sem gerar
    // cobrança imediata — só muda o valor cobrado no PRÓXIMO ciclo. Como a
    // Pagar.me não tem conceito de proração exposto aqui, `prorate` é
    // ignorado de propósito (igual MP/Asaas) — checkout/route.ts só usa este
    // caminho pra DOWNGRADE nesta gateway.
    //
    // ⚠️ NÃO TESTADO AO VIVO: as credenciais de Pagar.me configuradas neste
    // ambiente são inválidas/placeholder (achado conhecido, não é bug deste
    // método) — não foi possível confirmar contra a API real que o corpo/
    // resposta têm exatamente este formato. Validar contra o sandbox real da
    // Pagar.me antes de confiar cegamente neste caminho em produção.
    async updateSubscriptionPlan(gatewaySubscriptionId, plan) {
      const getRes = await fetch(`https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}`, {
        headers: { 'Authorization': basicAuth },
      })
      if (!getRes.ok) {
        throw new Error(`Pagar.me erro ao buscar assinatura: ${await getRes.text()}`)
      }
      const existingSub = await getRes.json()
      const itemId = existingSub.items?.[0]?.id
      if (!itemId) {
        throw new Error('Pagar.me: assinatura existente sem item — não é possível trocar o preço.')
      }

      // BUG CORRIGIDO (primeiro teste ao vivo real deste adapter contra o
      // sandbox, 2026-09-02): faltava `status` no corpo — confirmado pela
      // própria API real ("The status field is required"), toda troca de
      // plano falhava com 422. Mantém o item ativo (não é uma pausa/
      // cancelamento de item, só troca de preço/descrição).
      const patchRes = await fetch(`https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}/items/${itemId}`, {
        method: 'PUT',
        headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: plan.name,
          quantity: 1,
          status: 'active',
          pricing_scheme: { price: Math.round(plan.price * 100) },
        }),
      })
      if (!patchRes.ok) {
        throw new Error(`Pagar.me erro ao trocar plano da assinatura: ${await patchRes.text()}`)
      }
      const updated = await patchRes.json()
      return {
        gatewaySubscriptionId: updated.subscription_id || gatewaySubscriptionId,
        currentPeriodEnd: existingSub.next_billing_at ? inicioDoDiaNoBrasil(existingSub.next_billing_at) : undefined,
      }
    },

    // F13: valor recorrente vigente do item da assinatura (centavos -> reais).
    async getSubscriptionPrice(gatewaySubscriptionId) {
      const r = await fetch(`https://api.pagar.me/core/v5/subscriptions/${gatewaySubscriptionId}`, { headers: { 'Authorization': basicAuth } })
      if (!r.ok) return null
      const s = await r.json()
      const cents = s.items?.[0]?.pricing_scheme?.price
      return typeof cents === 'number' ? cents / 100 : null
    }
  }
}
