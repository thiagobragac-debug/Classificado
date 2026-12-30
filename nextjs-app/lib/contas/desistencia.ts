// Desistência em 7 dias (CDC, art. 49): quem contratou pela internet recebe tudo de volta.
// Usado pela tela e pela rota, para o botão nunca prometer o que o servidor recusa.
const DIA = 86_400_000
const BRASILIA = 3 * 3_600_000
export const DIAS_DESISTENCIA = 7

export interface AssinaturaDesistencia {
  status: string
  gateway: string | null
  gateway_subscription_id: string | null
  created_at: string
  current_period_end: string | null
  cancel_at_period_end?: boolean | null
  credit_until?: string | null
}

/** Último instante do prazo: não conta o dia da compra e vale até o fim do 7º dia, em Brasília. */
export function fimDoPrazoDeDesistencia(contratadaEm: string): Date {
  const diaDaCompra = Math.floor((new Date(contratadaEm).getTime() - BRASILIA) / DIA)
  return new Date((diaDaCompra + DIAS_DESISTENCIA + 1) * DIA + BRASILIA - 1)
}

/** Quem já cancelou a renovação ainda pode desistir. Plano pago com dias do anterior não teve cobrança. */
export function podeDesistir(s: AssinaturaDesistencia, agora = new Date()): boolean {
  if (!s.gateway_subscription_id || !['stripe', 'pagarme'].includes(s.gateway || '')) return false
  const vigente = !!s.current_period_end && new Date(s.current_period_end) > agora
  if (!vigente || !(s.status === 'active' || (s.status === 'cancelled' && s.cancel_at_period_end === true))) return false
  if (s.credit_until && new Date(s.credit_until) > agora) return false
  return agora <= fimDoPrazoDeDesistencia(s.created_at)
}
