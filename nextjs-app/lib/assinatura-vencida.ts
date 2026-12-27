// Por quantos dias depois do vencimento o cliente ainda pode mandar parar a cobrança
// (os gateways repetem a tentativa por algumas semanas).
export const DIAS_CANCELAR_VENCIDA = 35

/** A assinatura venceu sem ser cancelada e o gateway ainda pode cobrá-la? */
export function vencidaAindaCobravel(s: { status?: string; cancel_at_period_end?: boolean | null; gateway_subscription_id?: string | null; current_period_end?: string | null }): boolean {
  return s.status === 'expired' && s.cancel_at_period_end !== true && !!s.gateway_subscription_id && !!s.current_period_end &&
    new Date(s.current_period_end).getTime() > Date.now() - DIAS_CANCELAR_VENCIDA * 86400000
}

type Assinatura = Parameters<typeof vencidaAindaCobravel>[0] & { gateway?: string; plan?: string }

// O gateway já recebeu a cobrança do cartão; falta só o aviso de confirmação.
// Links de pagamento hospedados (sessão "cs_", Mercado Pago, Asaas) ficam de
// fora: neles o cliente ainda pode precisar voltar e pagar.
export function cobrancaEnviada(s: { gateway?: string; gateway_subscription_id?: string | null }): boolean {
  const id = s.gateway_subscription_id || ''
  return (s.gateway === 'pagarme' && id !== '') || (s.gateway === 'stripe' && id.startsWith('sub_'))
}

/**
 * Assinatura cujo cartão pode ser trocado (lista da mais nova para a mais antiga).
 * Vencida por falta de pagamento ainda vale, se não houver outra em curso. Com uma
 * compra nova em confirmação, nenhuma: cobrar também a atrasada seria pagar duas vezes.
 */
export function assinaturaParaTrocarCartao<T extends Assinatura>(linhas: T[]): T | undefined {
  const s = linhas.find(l => l.status === 'active' || l.status === 'past_due') || linhas.find(l => vencidaAindaCobravel(l))
  if (!s?.gateway_subscription_id || s.cancel_at_period_end || !['stripe', 'pagarme'].includes(s.gateway || '')) return undefined
  if (s.status !== 'active' && linhas.some(l => l.status === 'pending' && cobrancaEnviada(l))) return undefined
  return s
}
