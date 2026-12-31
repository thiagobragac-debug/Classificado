import { NextResponse } from 'next/server'
import type { GatewayAdapter, GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import type { ERRORS } from './textos'

/** O meio de pagamento desta compra, ou a resposta de que ele não está configurado. */
export function operadoraDaCompra(gatewayName: GatewayName, settings: Record<string, string>, tx: (typeof ERRORS)['pt' | 'es']): GatewayAdapter | NextResponse {
  const semChave: Record<GatewayName, string> = {
    stripe: tx.stripeNotConfigured, mercadopago: tx.mpNotConfigured, pagarme: tx.pagarmeNotConfigured, asaas: tx.asaasNotConfigured,
  }
  if (!(gatewayName in semChave)) return NextResponse.json({ error: tx.invalidGateway }, { status: 500 })
  return montarAdapter(settings, gatewayName) ?? NextResponse.json({ error: semChave[gatewayName] }, { status: 503 })
}

/** Sem o segredo dos avisos, a pessoa pagaria e o plano nunca seria liberado. */
export function recebeAvisos(gatewayName: GatewayName, settings: Record<string, string>): boolean {
  const webhookSecretKey: Record<string, string> = {
    stripe: 'stripe_webhook_secret',
    mercadopago: 'mp_webhook_secret',
    pagarme: 'pagarme_webhook_secret',
    asaas: 'asaas_webhook_token',
  }
  const secretKey = webhookSecretKey[gatewayName]
  // Presença não basta: o adapter do Pagar.me exige o formato
  // `usuario:senha` e rejeita TODO webhook se não vier assim -- achado ao
  // vivo (03/out/2026): um secret sem ':' passava aqui, cobrava de
  // verdade e depois nenhum webhook era aceito (cliente pago sem plano).
  // Valor BRUTO: os adapters comparam/assinam com o valor cru, então um
  // secret com espaço ou quebra de linha sobrando (colado do painel) passaria
  // em um trim() e todo webhook seria rejeitado depois.
  const secretValor = String(settings[secretKey] ?? '')
  const secretMalformado = secretValor !== secretValor.trim() || (gatewayName === 'pagarme' && secretValor !== '' && !secretValor.includes(':'))
  return !(secretKey && (!secretValor.trim() || secretMalformado))
}
