import type { GatewayAdapter } from '@/lib/gateways'

export interface AssinaturaLocalizavel { id: string; gateway_subscription_id: string | null; price?: number | string | null; created_at: string }

/** Assinatura paga sem o código da operadora: a gravação dele falhou na compra e ela pode estar cobrando. A gratuita (cupom de 100%) nunca foi à operadora. */
export const precisaProcurar = (s: AssinaturaLocalizavel) => !s.gateway_subscription_id && Number(s.price) > 0

/** Código da assinatura na operadora, ou null quando ela não existe lá. Lança se não der para saber. */
export async function idNaOperadora(adapter: GatewayAdapter, s: AssinaturaLocalizavel): Promise<string | null> {
  if (s.gateway_subscription_id) return s.gateway_subscription_id
  return precisaProcurar(s) ? await adapter.localizarAssinatura?.(s.id, s.created_at) ?? null : null
}
