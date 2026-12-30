import crypto from 'crypto'
import { GatewayAdapter, WebhookEvent, GatewayDeclinedError, recusadoPeloGateway } from './types'
import { assinaturaConfere, timestampRecente } from './signature'

export function mercadoPagoAdapter(accessToken: string): GatewayAdapter {
  return {
    name: 'mercadopago',
    async createSubscription(plan, user, paymentData, subscriptionId) {
      if (paymentData.method !== 'card' || !paymentData.gatewayToken) {
        throw new Error('Mercado Pago integration here requires a valid card token from the frontend.')
      }

      // 1. Create Preapproval (Subscription) using the token

      const transactionAmount = plan.price
      const frequency = plan.billingCycle === 'annual' ? 12 : 1

      const body = {
        auto_recurring: {
          frequency,
          frequency_type: 'months',
          transaction_amount: transactionAmount,
          currency_id: 'BRL'
        },
        back_url: 'https://localhost', // Required by API but unused in transparent
        payer_email: user.email,
        card_token_id: paymentData.gatewayToken,
        reason: plan.name,
        external_reference: subscriptionId,
        status: 'authorized' // Forces immediate charge
      }

      // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
      // faltava X-Idempotency-Key nesta chamada, diferente de stripe.ts e
      // pagarme.ts nesta mesma base (mesmo raciocínio documentado ali: se a
      // resposta HTTP se perder DEPOIS do Mercado Pago já ter processado e
      // cobrado o cartão, o catch em app/api/checkout/route.ts trata como
      // falha, libera o lock local e permite um retry -- que sem essa chave
      // cria um SEGUNDO Preapproval real e cobra o cliente de novo pelo
      // mesmo plano. Chave estável por subscriptionId (não por tentativa),
      // igual ao padrão já usado nos outros 2 gateways.
      const response = await fetch('https://api.mercadopago.com/preapproval', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `mp-sub-${subscriptionId}`,
        },
        body: JSON.stringify(body)
      })
      
      if (!response.ok) {
        const detalhe = `Mercado Pago erro na assinatura: ${await response.text()}`
        // 4xx = o gateway respondeu e rejeitou (recusa definitiva: rota 402 +
        // checkoutId novo no modal); 5xx/rede seguem ambíguos.
        throw recusadoPeloGateway(response.status) ? new GatewayDeclinedError(detalhe) : new Error(detalhe)
      }
      
      const data = await response.json()
      
      return { checkoutUrl: '', gatewaySubscriptionId: data.id }
    },
    
    async validateWebhook(body, headers, secret) {
      // Fail-closed único, sem branch de "modo teste": antes havia um bloco
      // que só dava console.warn quando faltavam header E secret ao mesmo
      // tempo, sugerindo um bypass — mas duas linhas depois um segundo
      // `if (!secret) throw` incondicional já pegava esse mesmo caso, então
      // nunca existiu bypass de verdade (provado em
      // lib/gateways/webhooks.test.ts). Removido por confundir a leitura.
      if (!secret) {
        throw new Error('Mercado Pago webhook secret not configured. Rejecting webhook.')
      }

      const sigHeader = headers['x-signature']
      if (!sigHeader) throw new Error('Missing MP x-signature header')

      const parts: Record<string, string> = {}
      sigHeader.split(',').forEach(part => {
        const eqIdx = part.indexOf('=')
        if (eqIdx > -1) parts[part.slice(0, eqIdx).trim()] = part.slice(eqIdx + 1).trim()
      })

      const payloadObj = JSON.parse(body)
      const dataId = payloadObj.data?.id
      if (!dataId) throw new Error('Missing data.id in MP webhook')

      // O ts entra no payload assinado, então é confiável — mas sem checar a
      // idade, uma requisição válida capturada pode ser reenviada sempre.
      if (!timestampRecente(parts.ts)) {
        throw new Error('MP webhook timestamp outside tolerance (replay)')
      }

      // BUG CRÍTICO CORRIGIDO: o manifesto assinado documentado pelo Mercado
      // Pago tem TRÊS componentes — id, request-id (do header x-request-id) e
      // ts —, nessa ordem, com data.id normalizado para minúsculas. O código
      // anterior omitia request-id por completo e usava o nome de campo
      // "request-date" (que não existe na doc) em vez de "request-id". Duas
      // divergências já bastam para o HMAC nunca bater; havia três. O ID usado
      // para CONSULTAR a API (fetch abaixo) continua no formato original — só
      // o usado dentro do manifesto assinado é normalizado, como a doc pede.
      const dataIdLower = String(dataId).toLowerCase()
      const requestId = headers['x-request-id'] || ''
      const payloadToSign = `id:${dataIdLower};request-id:${requestId};ts:${parts.ts};`
      const expectedSig = crypto.createHmac('sha256', secret).update(payloadToSign).digest('hex')
      if (!assinaturaConfere(expectedSig, parts.v1)) {
        throw new Error('Invalid MP signature')
      }

      let type: WebhookEvent['type'] = 'unknown'

      // MP sends webhooks for multiple event types: 'subscription_preapproval', 'payment', etc.
      if (payloadObj.action === 'subscription_preapproval' || payloadObj.type === 'subscription_preapproval') {
        // Fetch preapproval details to determine real status
        const preapprovalRes = await fetch(`https://api.mercadopago.com/preapproval/${dataId}`, {
          headers: { 'Authorization': `Bearer ${accessToken}` }
        })
        
        let externalReference: string | undefined = undefined
        let payerEmail: string | undefined = undefined
        const gatewaySubscriptionId = dataId
        
        if (preapprovalRes.ok) {
          const preapproval = await preapprovalRes.json()
          externalReference = preapproval.external_reference
          payerEmail = preapproval.payer_email

          // BUG CRÍTICO CORRIGIDO: a doc do Preapproval API usa a grafia
          // americana 'canceled' (um L) como valor do campo status — não
          // 'cancelled' (dois L). Com a grafia errada, uma assinatura
          // cancelada por qualquer motivo fora do nosso painel (inadimplência,
          // fraude, ou o usuário cancelando direto no app do Mercado Pago)
          // nunca era reconhecida aqui: type ficava 'unknown', o webhook route
          // respondia {handled:false} sem tocar em nada, e o usuário mantinha
          // acesso premium mesmo com a assinatura já cancelada no gateway.
          // F15: aceita as DUAS grafias ('canceled' e 'cancelled') -- um cancelamento
          // externo não reconhecido deixava o plano ativo (type 'unknown').
          if (preapproval.status === 'canceled' || preapproval.status === 'cancelled') type = 'subscription.cancelled'
          else if (preapproval.status === 'authorized') type = 'subscription.activated'
          else if (preapproval.status === 'pending') type = 'unknown'
        } else {
          // BUG CORRIGIDO (achado ao vivo via workflow de auditoria,
          // 2026-09-25): uma falha TRANSITÓRIA (timeout/5xx momentâneo) aqui
          // caía direto no fallback de "evento não tratado" (type:'unknown'),
          // e webhook-handler.ts responde 200 {handled:false} pra
          // 'unknown' -- dizendo ao Mercado Pago que NÃO precisa reenviar um
          // evento real que nunca foi de fato processado. Lançar erro aqui
          // faz a rota responder 500 (ver catch externo do webhook-handler),
          // que o Mercado Pago trata como falha e reenvia depois.
          throw new Error(`MP webhook: falha ao confirmar preapproval ${dataId} (status ${preapprovalRes.status}) — pedindo retry.`)
        }

        return {
          type,
          eventId: payloadObj.id ? String(payloadObj.id) : `mp_${dataId}`,
          gatewaySubscriptionId,
          userEmail: payerEmail,
          externalReference,
          // F03 (auditoria 12/out/2026): 'authorized' não prova pagamento e também
          // dispara quando o PRÓPRIO reajuste/troca de plano (PUT em
          // transaction_amount) altera a assinatura. Serve para ativar uma
          // assinatura pendente, nunca para estender o período de uma ativa.
          ...(type === 'subscription.activated' ? { activationSignalOnly: true } : {}),
          raw: payloadObj
        }
      }
      else if (payloadObj.action === 'payment.created' || payloadObj.type === 'payment') {
        // Renewal payments
        const paymentRes = await fetch(`https://api.mercadopago.com/v1/payments/${dataId}`, {
          headers: { 'Authorization': `Bearer ${accessToken}` }
        })

        if (paymentRes.ok) {
          const payment = await paymentRes.json()
          if (payment.status === 'approved') type = 'subscription.renewed'
          else if (payment.status === 'rejected') type = 'payment.failed'
          // Estorno total ou contestação (2026-12-25): encerram o plano.
          else if (payment.status === 'refunded' || payment.status === 'charged_back') type = 'payment.refunded'
          else type = 'unknown'

          return {
            type,
            eventId: payloadObj.id ? String(payloadObj.id) : `mp_pay_${dataId}`,
            // F03: payment.created e payment.updated do MESMO pagamento aprovado
            // chegam com event ids distintos -- sem isto cada um somava um ciclo.
            ...(type === 'subscription.renewed' ? { paymentId: String(dataId) } : {}),
            ...(type === 'payment.refunded' && payment.date_approved ? { paidAt: String(payment.date_approved) } : {}),
            gatewaySubscriptionId: '', // Handled by fallback to externalReference in route.ts
            userEmail: payment.payer?.email,
            externalReference: payment.external_reference,
            raw: payloadObj
          }
        }
        // BUG CORRIGIDO (mesmo achado do bloco preapproval acima, 2026-09-25):
        // sem este throw, uma falha transitória confirmando o pagamento
        // (ex.: renovação paga) caía direto no fallback de "evento não
        // tratado" no final da função -- current_period_end nunca avança
        // pra essa renovação, e dias depois enforce_plan_expiration() expira
        // o plano de um cliente que pagou em dia, sem nenhum novo webhook
        // chegando pra corrigir (o evento já foi "confirmado" no primeiro envio).
        throw new Error(`MP webhook: falha ao confirmar payment ${dataId} (status ${paymentRes.status}) — pedindo retry.`)
      }

      // Unhandled event type
      return { 
        type: 'unknown', 
        eventId: payloadObj.id ? String(payloadObj.id) : `mp_${dataId}`,
        gatewaySubscriptionId: dataId, 
        raw: payloadObj 
      }
    },
    
    async consultarPagamento(gatewaySubscriptionId) {
      const ler = async (caminho: string) => {
        const r = await fetch(`https://api.mercadopago.com/${caminho}`, { headers: { 'Authorization': `Bearer ${accessToken}` } })
        if (r.status === 404) return null
        if (!r.ok) throw new Error(`MP: falha ao ler ${caminho.split('?')[0]} (HTTP ${r.status})`)
        return r.json()
      }
      const s = await ler(`preapproval/${gatewaySubscriptionId}`)
      if (!s || s.status !== 'authorized') return { situacao: 'nao_pago' }
      const cobrancas: { preapproval_id?: string; debit_date?: string; date_created?: string; payment?: { id?: string | number; status?: string } }[] = (await ler(`authorized_payments/search?preapproval_id=${gatewaySubscriptionId}`))?.results || []
      const pagas = cobrancas.filter(c => c.preapproval_id === gatewaySubscriptionId && c.payment?.status === 'approved' && c.payment?.id)
      if (pagas.length) {
        const comData = pagas.filter(c => c.debit_date || c.date_created).map(c => ({ id: String(c.payment!.id), em: String(c.debit_date || c.date_created) }))
        return { situacao: 'pago', paymentId: String(pagas[0].payment!.id), ...(comData.length ? { pagamentos: comData } : {}) }
      }
      // 'authorized' sem cobrança visível: pode estar prestes a cobrar. Não cancela.
      return { situacao: 'desconhecido', motivo: 'assinatura autorizada sem cobrança aprovada visível' }
    },

    async cancelSubscription(gatewaySubscriptionId) {
      // F15 (auditoria 12/out/2026): a grafia do status de cancelamento é
      // ambígua entre a doc/SDK ('cancelled') e o que este adapter assumia
      // ('canceled'), e este adapter nunca foi testado ao vivo. Tenta uma e, se a
      // API recusar o VALOR (4xx que não seja 404), tenta a outra -- um cancelamento
      // que falha deixa o cliente cobrado sem conseguir sair.
      const tentar = (status: string) => fetch(`https://api.mercadopago.com/preapproval/${gatewaySubscriptionId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ status })
      })
      let response = await tentar('cancelled')
      if (!response.ok && response.status !== 404 && response.status >= 400 && response.status < 500) {
        response = await tentar('canceled')
      }

      // Mesma correção idempotente aplicada nos 4 adapters (achado ao vivo,
      // 2026-09-01, ver comentário equivalente em stripe.ts): se o gateway já
      // não tem essa assinatura, o objetivo (parar de cobrar) já está
      // cumprido — trata 404 como sucesso em vez de travar o cancelamento.
      if (!response.ok && response.status !== 404) {
        throw new Error(`MP cancel error: ${await response.text()}`)
      }
    },

    // BUG CORRIGIDO (validação do zero, rodada 6): sem este método, toda
    // troca de plano no Mercado Pago caía no fallback de cancelar a
    // assinatura antiga e criar uma nova — cobrando o preço cheio na hora,
    // mesmo em DOWNGRADE (contradizendo o FAQ de /planos). A doc do
    // Preapproval API permite atualizar auto_recurring.transaction_amount de
    // uma assinatura já 'authorized' via este mesmo PUT usado acima pra
    // cancelar — isso muda só o valor cobrado na PRÓXIMA renovação
    // automática, sem gerar cobrança imediata. O Mercado Pago não tem
    // conceito de proração, então (igual à Asaas) `prorate` é ignorado de
    // propósito — checkout/route.ts só usa este caminho pra DOWNGRADE nesta
    // gateway, mantendo upgrade no fallback de cancelar+recriar.
    //
    // ⚠️ NÃO TESTADO AO VIVO: as credenciais de Mercado Pago configuradas
    // neste ambiente são inválidas/placeholder (achado conhecido, não é bug
    // deste método) — não foi possível confirmar contra a API real que o
    // corpo/resposta têm exatamente este formato. Validar contra o sandbox
    // real do MP antes de confiar cegamente neste caminho em produção.
    async updateSubscriptionPlan(gatewaySubscriptionId, plan) {
      const response = await fetch(`https://api.mercadopago.com/preapproval/${gatewaySubscriptionId}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reason: plan.name,
          auto_recurring: {
            transaction_amount: plan.price,
            currency_id: 'BRL',
          },
        })
      })
      if (!response.ok) {
        throw new Error(`MP erro ao trocar plano da assinatura: ${await response.text()}`)
      }
      const updated = await response.json()
      const nextPaymentDate = updated.auto_recurring?.next_payment_date || updated.next_payment_date
      return {
        gatewaySubscriptionId: updated.id,
        currentPeriodEnd: nextPaymentDate ? new Date(nextPaymentDate).toISOString() : undefined,
      }
    },

    // F13: valor recorrente vigente da preapproval.
    async getSubscriptionPrice(gatewaySubscriptionId) {
      const r = await fetch(`https://api.mercadopago.com/preapproval/${gatewaySubscriptionId}`, { headers: { 'Authorization': `Bearer ${accessToken}` } })
      if (!r.ok) return null
      const s = await r.json()
      const v = s.auto_recurring?.transaction_amount
      return typeof v === 'number' ? v : null
    }
  }
}
