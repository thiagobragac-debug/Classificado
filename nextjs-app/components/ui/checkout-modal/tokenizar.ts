import { anoDoCartao } from './validar-cartao'

export interface Cartao { cardHolderName: string; cardNumber: string; cardExpMonth: string; cardExpYear: string; cardCvv: string }

/** Asaas: o cartão passa pela nossa rota (que não grava nem registra) e volta como token. */
export async function tokenizarAsaas({ accessToken, cartao, endereco, doc, phone, erro }: {
  accessToken: string
  cartao: Cartao
  endereco: Record<string, string>
  doc: string
  phone: string
  erro: string
}): Promise<string> {
  const { cardHolderName, cardNumber, cardExpMonth, cardExpYear, cardCvv } = cartao
  const res = await fetch('/api/checkout/tokenize-card', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      creditCard: {
        holderName: cardHolderName,
        number: cardNumber.replace(/\D/g, ''),
        expMonth: cardExpMonth,
        expYear: String(anoDoCartao(cardExpYear)),
        cvv: cardCvv,
      },
      billingAddress: endereco,
      doc: doc.replace(/\D/g, ''),
      phone: phone.replace(/\D/g, ''),
    }),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error || erro)
  }
  return data.token
}

/** Pagar.me: o cartão vai do navegador direto para ela, com a chave pública. */
export async function tokenizarPagarme(publicKey: string, cartao: Cartao, erro: string): Promise<string> {
  const { cardHolderName, cardNumber, cardExpMonth, cardExpYear, cardCvv } = cartao
  const tokRes = await fetch(`https://api.pagar.me/core/v5/tokens?appId=${publicKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'card',
      card: {
        number: cardNumber.replace(/\D/g, ''),
        holder_name: cardHolderName,
        exp_month: parseInt(cardExpMonth, 10),
        exp_year: anoDoCartao(cardExpYear),
        cvv: cardCvv,
      },
    }),
  })
  const tokData = await tokRes.json()
  if (!tokRes.ok || !tokData.id) {
    // BUG CORRIGIDO (achado ao vivo via workflow de auditoria,
    // 2026-09-25): tokData.message é a mensagem crua da API da Pagar.me
    // (sem locale, tipicamente PT/EN) — vazava sem tradução pro
    // visitante ES, diferente dos caminhos Stripe/Mercado Pago neste
    // mesmo arquivo, que já passam locale explícito. Usa sempre o texto
    // traduzido local, igual aos outros gateways.
    throw new Error(erro)
  }
  return tokData.id
}
