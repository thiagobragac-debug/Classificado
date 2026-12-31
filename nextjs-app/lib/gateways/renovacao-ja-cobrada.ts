import type { GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'

const FOLGA = 26 * 3600000

/**
 * A operadora cobra no começo do dia, e o ciclo daqui acaba horas depois: nesse meio-tempo a renovação
 * pode já ter saído pelo preço antigo sem o aviso ter chegado. Trocar de plano agora somaria um mês a
 * mais (ou entregaria o plano menor a quem acabou de pagar o maior). Só pergunta perto do vencimento.
 */
export async function renovacaoJaCobrada(settings: Record<string, string>, s: { status?: string | null; gateway?: string | null; gateway_subscription_id?: string | null; current_period_end?: string | null } | null | undefined): Promise<boolean> {
  if (s?.status !== 'active' || !s.gateway_subscription_id || !s.current_period_end) return false
  const fim = new Date(s.current_period_end).getTime()
  if (fim - Date.now() > FOLGA) return false
  const r = await montarAdapter(settings, s.gateway as GatewayName)?.consultarPagamento(s.gateway_subscription_id)
  return r?.situacao === 'pago' && (r.pagamentos || []).some(p => new Date(p.em).getTime() >= fim - FOLGA)
}
