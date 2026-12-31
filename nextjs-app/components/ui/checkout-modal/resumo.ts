import { getCurrencySymbol, formatCurrencyAmount } from '@/lib/currency'
import type { Lang } from '@/lib/constants'
import { somarCiclo } from '@/lib/datas/somar-meses'
import { diaEmBrasilia } from '@/lib/datas/dia-brasilia'
import { diferencaDePlano } from '@/lib/pricing/diferenca-de-plano'
import { calcularPrecoComMaiorDesconto, planElegivelParaPromo, precoDaSubidaComPromo } from '@/lib/pricing/first-cycle-promo'
import type { ConfigDoGateway, CupomAplicado, PlanoCheckout } from './tipos'
import type { TRANSLATIONS } from '../checkout-textos'

type Textos = (typeof TRANSLATIONS)['pt' | 'es']

export type Resumo = ReturnType<typeof montarResumo>

/** O que a janela mostra de preço, com a mesma conta que o servidor usa para cobrar. */
export function montarResumo({ plan, planName, billingCycle, gatewayConfig, coupon, isNativePlanSwitch, lang, t }: {
  plan: PlanoCheckout
  planName: string
  billingCycle: 'monthly' | 'annual'
  gatewayConfig: ConfigDoGateway | null
  coupon: CupomAplicado | null
  isNativePlanSwitch: boolean
  lang: Lang
  t: Textos
}) {
  // --- Price calculation --- Sempre calculava a partir de `plan.price`/`plan.currency` (a prop vinda
  // de PricingClientUI, sempre BRL) — pra um usuário internacional que a Stripe vai cobrar em USD
  // (plans.price_usd, ver /api/checkout/route.ts), a tela mostrava "R$79,00" mas cobrava US$X.
  // gatewayConfig.unitPrice/currency (devolvidos por /api/checkout/init, mesma fonte que decide a
  // cobrança real) têm prioridade assim que carregam; a prop do plano continua sendo o fallback só
  // enquanto `initializing` (evita a tela em branco/zero).
  const hasResolvedPrice = gatewayConfig?.unitPrice !== null && gatewayConfig?.unitPrice !== undefined
  let basePrice = hasResolvedPrice
    ? Number(gatewayConfig!.unitPrice)
    : ((plan.promotional_price !== null && plan.promotional_price !== undefined)
        ? Number(plan.promotional_price)
        : Number(plan.price))
  if (billingCycle === 'annual') {
    basePrice = (basePrice * 0.8) * 12
  }
  // Mesmo raciocínio do comentário acima sobre basePrice -- fullPrice precisa ser o preço CHEIO do
  // plano (sem promotional_price), pra calcularPrecoComMaiorDesconto (abaixo) não compor os dois
  // descontos no preview do cliente. Mesmo fallback de fonte (gatewayConfig assim que carrega, prop do
  // plano antes disso) e mesmo ajuste de ciclo anual que basePrice já recebe.
  let fullPrice = hasResolvedPrice && gatewayConfig!.fullPrice !== null && gatewayConfig!.fullPrice !== undefined
    ? Number(gatewayConfig!.fullPrice)
    : Number(plan.price)
  if (billingCycle === 'annual') {
    fullPrice = (fullPrice * 0.8) * 12
  }
  const displayCurrency = hasResolvedPrice ? (gatewayConfig!.currency || 'BRL') : (plan.currency || 'BRL')
  // Cupom de valor fixo é cadastrado em BRL por padrão, com um equivalente em USD opcional
  // (coupons.discount_value_usd, ver migration 20260901130000 e mesmo guard em
  // app/api/checkout/route.ts) — sem esse equivalente, o cupom fixo não se aplica a uma cobrança em
  // USD. `couponInapplicable` diferencia esse caso de "sem cupom" pra avisar o usuário em vez de
  // mostrar "cupom aplicado" cobrando o preço cheio, como acontecia antes.
  const couponFixedUsdAmount = coupon?.discount_value_usd !== null && coupon?.discount_value_usd !== undefined ? Number(coupon.discount_value_usd) : null
  const couponInapplicable = !!coupon && coupon.discount_type === 'fixed' && displayCurrency !== 'BRL' && couponFixedUsdAmount === null
  // Promoção "50% OFF no primeiro ciclo": MESMA função pura usada em app/api/checkout/route.ts, pra
  // nunca divergir do que a cobrança real vai aplicar. Cupom manual e promoção automática nunca se
  // somam -- usa o maior desconto dos dois (ver lib/pricing/first-cycle-promo.ts).
  const dadosDoPreco = {
    basePrice,
    fullPrice,
    planElegivel: planElegivelParaPromo(plan.name),
    useUsd: displayCurrency !== 'BRL',
    anual: billingCycle === 'annual',
    coupon: coupon ? { discountType: coupon.discount_type, discountValue: coupon.discount_value, discountValueUsd: coupon.discount_value_usd } : null,
  }
  const subida = gatewayConfig?.promoNaSubida ? precoDaSubidaComPromo(dadosDoPreco) : null
  const calculo = subida ?? calcularPrecoComMaiorDesconto({ ...dadosDoPreco, promoAtiva: !!gatewayConfig?.promoAtiva })
  const { finalPrice } = calculo
  const promoVenceu = !subida && calculo.promoVenceu
  // A pessoa precisa saber que a metade também entrou aqui, e que é só até a próxima cobrança.
  const promoNaDiferenca = !!subida?.promoVenceu
  const currencySymbol = getCurrencySymbol(displayCurrency)
  // O cupom ganha no total, mas a 1ª cobrança sai maior que a da promoção: a pessoa precisa saber para escolher.
  const cupomNoLugarDaPromo = !!coupon && !promoVenceu && !!gatewayConfig?.promoAtiva && planElegivelParaPromo(plan.name) && finalPrice > fullPrice * 0.5
    ? t.couponMelhorQuePromo
      .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
      .replace('{promo}', `${currencySymbol} ${formatCurrencyAmount(fullPrice * 0.5, lang)}`)
      .replace('{cheio}', `${currencySymbol} ${formatCurrencyAmount(fullPrice, lang)}`)
    : ''

  // F10: texto de transparência da promoção -- só quando o desconto de 1º ciclo é o
  // que está valendo. Valor cheio (fullPrice, já com o ajuste anual) e a data da
  // 1ª renovação (hoje + 1 mês/ano), no idioma ativo.
  const emData = (d: string | Date) => diaEmBrasilia(d, lang, { day: '2-digit', month: '2-digit', year: 'numeric' })
  let promoDisclosure = ''
  if (promoVenceu) {
    const renovacao = somarCiclo(new Date(), billingCycle)
    const dataRenovacao = emData(renovacao)
    promoDisclosure = (billingCycle === 'annual' ? t.promoDisclosureAnnual : t.promoDisclosureMonthly)
      .replace('{data}', dataRenovacao)
      .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(fullPrice, lang)}`)
  }

  // Dias já pagos do plano anterior: nada é cobrado hoje (com cupom de 100% não há cobrança a anunciar).
  const credito = finalPrice > 0 ? (subida && !subida.promoVenceu ? gatewayConfig?.creditoComCupom : gatewayConfig?.credito) : null
  // De graça o plano menor entraria na hora e tiraria os dias já pagos: o servidor recusa.
  const descidaTexto = gatewayConfig?.descidaEm
    ? (finalPrice <= 0 ? t.descidaCupom : t.descida).replaceAll('{data}', emData(gatewayConfig.descidaEm)).replace('{plano}', planName).replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
    : ''
  // Subir de plano: mostra o valor exato que sai do cartão agora e o das próximas cobranças.
  const diferenca = gatewayConfig?.diferenca
    ? diferencaDePlano(subida?.precoDoCiclo ?? finalPrice, gatewayConfig.diferenca.pagoNoCiclo, gatewayConfig.diferenca.fracao) : null
  // Na Stripe quem calcula é ela. Com cupom o preço muda, e a previsão feita sem ele não vale.
  const hoje = gatewayConfig?.cobrancaHoje
  const avisoHoje = isNativePlanSwitch && hoje && finalPrice > hoje.precoAtual
    ? (hoje.valor != null && Math.abs(finalPrice - hoje.preco) < 0.01 ? t.subidaHoje.replace('{hoje}', `${currencySymbol} ${formatCurrencyAmount(hoje.valor, lang)}`) : t.subidaHojeSemValor)
      .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
      .replace('{ciclo}', billingCycle === 'annual' ? t.cicloAno : t.cicloMes)
    : ''
  const creditoTexto = credito
    ? t.creditNote
      .replace('{origem}', credito.planoOrigem)
      .replace('{dias}', credito.dias === 1 ? t.creditOneDay : t.creditDays.replace('{n}', String(credito.dias)))
      .replace('{plano}', planName)
      .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
      .replace('{data}', emData(new Date(credito.primeiraCobranca)))
    : ''

  // Sem promoção nem dias trazidos: diz antes de pagar que renova, por quanto e quando.
  const renovaNota = finalPrice > 0 && !promoVenceu && !credito && !isNativePlanSwitch
    ? t.renovaNota
      .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
      .replace('{data}', emData(somarCiclo(new Date(), billingCycle)))
      .replace('{ciclo}', billingCycle === 'annual' ? t.cicloAno : t.cicloMes)
    : ''

  return { basePrice, finalPrice, promoVenceu, displayCurrency, couponFixedUsdAmount, couponInapplicable, currencySymbol, promoDisclosure, credito, creditoTexto, descidaTexto, diferenca, promoNaDiferenca, avisoHoje, renovaNota, cupomNoLugarDaPromo }
}
