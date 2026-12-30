export * from './types'
export { stripeAdapter } from './stripe'
export { mercadoPagoAdapter } from './mercadopago'
export { pagarmeAdapter } from './pagarme'
export { asaasAdapter } from './asaas'

import { GatewayName } from './types'
import { stripeAdapter } from './stripe'
import { mercadoPagoAdapter } from './mercadopago'
import { pagarmeAdapter } from './pagarme'
import { asaasAdapter } from './asaas'

// Compartilhado entre /api/checkout/init (só PREVÊ, pra decidir se o
// CheckoutModal pula a coleta de dados de cobrança/cartão) e /api/checkout
// (decide de fato qual caminho seguir) — exatamente a mesma condição nos
// dois lugares, pra nunca a UI prometer um "pula o formulário" que o
// backend não vai honrar (ou vice-versa).
//
// BUG CORRIGIDO (validação adversarial final): esta lista era um array
// hardcoded mantido manualmente em paralelo à checagem REAL em
// checkout/route.ts (`&& adapter.updateSubscriptionPlan`) — inofensivo hoje
// porque os 4 concordam, mas divergiria em silêncio assim que alguém
// adicionasse/removesse o método num adapter sem lembrar de atualizar
// também esta lista. Deriva da checagem real dos 4 adapters — construir um
// adapter é só montar o objeto de métodos (fecha sobre a chave em closure,
// nunca a usa aqui), não faz nenhuma chamada de rede nem exige credencial
// válida.
const GATEWAYS_COM_TROCA_NATIVA: GatewayName[] = (['stripe', 'mercadopago', 'pagarme', 'asaas'] as const)
  .filter((name): name is GatewayName => {
    const adapter =
      name === 'stripe' ? stripeAdapter('') :
      name === 'mercadopago' ? mercadoPagoAdapter('') :
      name === 'pagarme' ? pagarmeAdapter('') :
      asaasAdapter('', 'sandbox')
    return typeof adapter.updateSubscriptionPlan === 'function'
  })

// BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS,
// 2026-09-24): app/api/checkout/route.ts reimplementava esta EXATA condição
// como uma lista hardcoded própria (`gatewayName === 'stripe' || (!prorate
// && (gatewayName === 'mercadopago' || ...))`), em vez de importar de
// GATEWAYS_COM_TROCA_NATIVA — apesar do comentário acima já explicar
// exatamente por que isso diverge em silêncio. Hoje as duas coincidem
// (só é pego por um teste-espelho manual, lib/gateways/index.test.ts), mas
// se um adapter ganhar updateSubscriptionPlan no futuro sem atualizar a
// cópia duplicada, o downgrade cairia silenciosamente no fallback de
// cancelar+recriar (cobrança cheia na hora) em vez de só mudar o valor da
// próxima fatura. Extraído aqui como a ÚNICA fonte de verdade, usada tanto
// por isNativePlanSwitchEligible (previsão) quanto diretamente por
// checkout/route.ts (decisão real).
// BUG CORRIGIDO (achado ao vivo no Pagar.me, 03/out/2026): a troca nativa de
// Pagar.me/MP só altera o PREÇO do item (updateSubscriptionPlan nunca envia
// intervalo). Premium ANUAL -> PRO MENSAL (queda de preço, sem proração) caía
// aqui e a assinatura continuava com intervalo 'year' cobrando R$79 por ANO,
// enquanto o banco dizia 'mensal'. Só a Stripe troca de intervalo no lugar;
// nos demais, mudar de ciclo vai pelo cancelar-e-recriar. Asaas também troca o
// ciclo no lugar (o PUT envia `cycle`), então segue elegível.
const GATEWAYS_QUE_TROCAM_CICLO_NO_LUGAR: GatewayName[] = ['stripe', 'asaas']
export function gatewaySuportaTrocaNativa(gatewayName: GatewayName, prorate: boolean, mudaCiclo = false): boolean {
  if (gatewayName === 'stripe') return true
  // Na Pagar.me a subida é a cobrança avulsa da diferença (cobrarDiferenca) + preço novo.
  if (gatewayName === 'pagarme' && prorate) return !mudaCiclo
  if (prorate || !GATEWAYS_COM_TROCA_NATIVA.includes(gatewayName)) return false
  return !mudaCiclo || GATEWAYS_QUE_TROCAM_CICLO_NO_LUGAR.includes(gatewayName)
}

export function isNativePlanSwitchEligible(params: {
  existingSubGateway: string | null | undefined
  existingSubGatewayId: string | null | undefined
  existingSubPrice: number | null | undefined
  // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
  // esta função decide se o CheckoutModal pula a coleta de cartão/endereço
  // (troca nativa) — mas não olhava pra moeda. Uma assinatura Stripe fica
  // travada na moeda da 1ª cobrança (a API rejeita items[0][price_data] com
  // moeda diferente da já estabelecida, confirmado ao vivo); ver o mesmo
  // achado espelhado em app/api/checkout/route.ts, que precisa concordar
  // exatamente com esta previsão.
  existingSubCurrency: string | null | undefined
  existingSubBillingCycle?: string | null
  targetBillingCycle?: string | null
  targetGatewayName: GatewayName
  targetCurrency: string
  finalPrice: number
  // Ainda nos dias trazidos de outro plano: nada foi cobrado nesta assinatura, e
  // a troca no lugar daria o plano mais caro pelo mesmo tempo (ver credito.ts).
  existingSubEmCredito?: boolean
  // O que foi pago pelo ciclo em curso (null = igual ao preço).
  existingSubPaidPrice?: number | string | null
  // Preço do ciclo SEM cupom. Subir ou descer de plano é decidido por ele.
  basePrice?: number
  // Plano menor que o atual: nada é cobrado e o atual vale até o fim do ciclo pago.
  planoMenor?: boolean
}): boolean {
  if (params.existingSubEmCredito) return false
  // Cupom grande numa subida: o preço com desconto ficava abaixo do atual, a troca
  // era tratada como descida e o plano maior saía sem cobrança. Vai pelo caminho
  // que cria a assinatura nova e cobra o valor com cupom.
  const atual = Number(params.existingSubPrice ?? 0)
  if (params.basePrice != null && params.basePrice > atual && params.finalPrice <= atual) return false
  const { existingSubGateway, existingSubGatewayId, existingSubPrice, existingSubCurrency, existingSubBillingCycle, targetBillingCycle, targetGatewayName, targetCurrency, finalPrice } = params
  if (!existingSubGatewayId || !existingSubGateway) return false
  if (existingSubGateway !== targetGatewayName) return false
  if (existingSubCurrency !== targetCurrency) return false
  if (finalPrice <= 0) return false
  const prorate = !params.planoMenor && finalPrice > Number(existingSubPrice ?? 0)
  // Subir cobrando a diferença faz o gateway descontar os dias que sobram pelo preço
  // ATUAL da assinatura. Se o ciclo foi pago por outro valor (50% da promoção, ou um
  // plano maior do qual o cliente desceu), a conta sai errada: crédito a mais ou o
  // mesmo tempo cobrado duas vezes. Vai pelo caminho que usa o valor pago (credito.ts).
  // A Pagar.me não faz essa conta: lá a diferença já sai do valor pago.
  if (prorate && existingSubGateway !== 'pagarme' && params.existingSubPaidPrice != null && Math.abs(Number(params.existingSubPaidPrice) - Number(existingSubPrice ?? 0)) > 0.005) return false
  // Mesma noção que checkout/route.ts usa na decisão real (ciclo nulo = mensal),
  // para previsão e decisão nunca divergirem.
  const cicloAtual = existingSubBillingCycle ?? 'monthly'
  const mudaCiclo = !!targetBillingCycle && cicloAtual !== targetBillingCycle
  // Mudar de ciclo faz a Stripe cobrar na hora: descer vai pelo caminho que agenda a cobrança.
  if (params.planoMenor && mudaCiclo) return false
  return gatewaySuportaTrocaNativa(targetGatewayName, prorate, mudaCiclo)
}

// Return the correct gateway adapter name based on user country
export function selectGateway(
  userCountry: string | undefined | null,
  nationalDefault: string,
  internationalDefault: string
): GatewayName {
  const isNational = !userCountry || userCountry.toUpperCase() === 'BR' || userCountry.toUpperCase() === 'BRASIL'
  if (isNational) {
    const valid: GatewayName[] = ['stripe', 'mercadopago', 'pagarme', 'asaas']
    return (valid.includes(nationalDefault as GatewayName) ? nationalDefault : 'mercadopago') as GatewayName
  } else {
    // International: only stripe or mercadopago
    const valid: GatewayName[] = ['stripe', 'mercadopago']
    return (valid.includes(internationalDefault as GatewayName) ? internationalDefault : 'stripe') as GatewayName
  }
}
