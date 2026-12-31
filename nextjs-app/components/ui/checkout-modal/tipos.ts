export interface CupomAplicado {
  code: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  discount_value_usd?: number | null
}

export interface PlanoCheckout {
  id: string
  name: string
  name_pt?: string | null
  name_es?: string | null
  price: number | string
  promotional_price?: number | string | null
  currency?: string | null
}

/** Resposta de /api/checkout/init. */
export interface ConfigDoGateway {
  gateway: string
  publicKey: string
  clientSecret?: string
  currency?: string
  unitPrice?: number | null
  fullPrice?: number | null
  promoAtiva?: boolean
  promoUsadaNoDocumento?: boolean
  /** Sobe de plano dentro do 1º ciclo da promoção: metade do preço também no plano maior. */
  promoNaSubida?: boolean
  planoMenor?: boolean
  descidaEm?: string | null
  diferenca?: { pagoNoCiclo: number, fracao: number } | null
  /** Stripe: a troca de `preco` cobra `valor` hoje (null = não deu para prever). */
  cobrancaHoje?: { valor: number | null, preco: number, precoAtual: number } | null
  exigeDadosBrasil?: boolean
  credito?: { dias: number, planoOrigem: string, primeiraCobranca: string } | null
  /** Os dias quando o cupom vale no lugar da promoção na subida. */
  creditoComCupom?: { dias: number, planoOrigem: string, primeiraCobranca: string } | null
}
