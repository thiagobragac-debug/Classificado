import { stripeAdapter, mercadoPagoAdapter, pagarmeAdapter, asaasAdapter, GatewayAdapter, GatewayName } from '@/lib/gateways'

export function montarAdapter(settings: Record<string, string>, nome: GatewayName): GatewayAdapter | null {
  switch (nome) {
    case 'stripe': return settings['stripe_secret_key'] ? stripeAdapter(settings['stripe_secret_key']) : null
    case 'mercadopago': return settings['mp_access_token'] ? mercadoPagoAdapter(settings['mp_access_token']) : null
    case 'pagarme': return settings['pagarme_api_key'] ? pagarmeAdapter(settings['pagarme_api_key']) : null
    case 'asaas': return settings['asaas_api_key'] ? asaasAdapter(settings['asaas_api_key'], (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox') : null
    default: return null
  }
}
