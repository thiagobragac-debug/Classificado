interface PrecosDoPlano {
  price: number | string
  promotional_price: number | string | null
  price_usd: number | string | null
  promotional_price_usd: number | string | null
}

/** Preço de tabela (basePrice, já com o promocional do plano) e preço cheio, no ciclo escolhido. */
export function precosDoPlano(plan: PrecosDoPlano, useUsd: boolean, cycle: 'monthly' | 'annual'): { basePrice: number; fullPrice: number } {
  let basePrice = useUsd
    ? (plan.promotional_price_usd !== null && plan.promotional_price_usd !== undefined
        ? Number(plan.promotional_price_usd)
        : Number(plan.price_usd))
    : (plan.promotional_price !== null && plan.promotional_price !== undefined
        ? Number(plan.promotional_price)
        : Number(plan.price))

  // BUG CRÍTICO CORRIGIDO (achado por revisão adversarial, 27/set/2026):
  // fullPrice é o preço CHEIO do plano (sem promotional_price) -- usado
  // pela promoção automática de 50% pra nunca compor com o desconto
  // manual permanente de plans.promotional_price. Antes, a promoção
  // automática calculava 50% sobre `basePrice` (já reduzido por
  // promotional_price quando configurado), compondo os dois descontos
  // (ex.: price=79, promotional_price=59 virava 59*0.5=29.50 no
  // checkout real, enquanto /planos mostrava corretamente
  // Math.min(59, 79*0.5)=39.50 -- cliente via um preço, pagava outro).
  // Também é este o valor correto a gravar em subscriptions.
  // promo_full_price (o preço a restaurar depois do 1o ciclo é o preço
  // CHEIO do plano, nunca o promotional_price).
  let fullPrice = useUsd ? Number(plan.price_usd) : Number(plan.price)

  if (cycle === 'annual') {
    basePrice = (basePrice * 0.8) * 12
    fullPrice = (fullPrice * 0.8) * 12
  }

  return { basePrice, fullPrice }
}
