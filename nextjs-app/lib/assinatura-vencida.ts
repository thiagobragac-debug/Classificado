// Por quantos dias depois do vencimento o cliente ainda pode mandar parar a cobrança
// (os gateways repetem a tentativa por algumas semanas).
export const DIAS_CANCELAR_VENCIDA = 35

/** A assinatura venceu sem ser cancelada e o gateway ainda pode cobrá-la? */
export function vencidaAindaCobravel(s: { status?: string; cancel_at_period_end?: boolean | null; gateway_subscription_id?: string | null; current_period_end?: string | null }): boolean {
  return s.status === 'expired' && s.cancel_at_period_end !== true && !!s.gateway_subscription_id && !!s.current_period_end &&
    new Date(s.current_period_end).getTime() > Date.now() - DIAS_CANCELAR_VENCIDA * 86400000
}
