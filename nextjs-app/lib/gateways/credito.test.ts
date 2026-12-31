import { describe, it, expect } from 'vitest'
import { calcularCredito, emCredito, type AssinaturaOrigem } from './credito'

const DIA = 86400000
const agora = Date.UTC(2027, 0, 10, 15)
const em = (d: number) => new Date(agora + d * DIA).toISOString()
const pro = (o: Partial<AssinaturaOrigem> = {}): AssinaturaOrigem => ({ id: 'a', plan: 'Produtor PRO', price: 79, paid_price: 79, currency: 'BRL', billing_cycle: 'monthly', gateway_subscription_id: 'g', current_period_end: em(20), ...o })
const PRO = { nome: 'Produtor PRO', ciclo: 'monthly' as const, moeda: 'BRL', preco: 79 }
const PREMIUM = { ...PRO, nome: 'Premium', preco: 149 }

describe('dias já pagos no plano novo', () => {
  it('mesmo plano: um dia por um dia, até o fim do dia', () => {
    const c = calcularCredito(pro(), PRO, agora)!
    expect([c.dias, c.ate.toISOString()]).toEqual([20, '2027-01-30T23:59:59.000Z'])
  })
  it('plano mais caro rende menos dias; mais barato rende mais', () => {
    expect(calcularCredito(pro(), PREMIUM, agora)!.dias).toBe(11) // 52,67 / 4,97 = 10,6
    expect(calcularCredito(pro({ plan: 'Premium', price: 149 , paid_price: 149 }), PRO, agora)!.dias).toBe(38) // 99,33 / 2,63 = 37,7
  })
  it('descer: segue no plano atual até o fim, um dia por um dia', () => {
    const c = calcularCredito(pro({ plan: 'Premium', price: 149, paid_price: 149 }), { ...PRO, semSubir: true }, agora)!
    expect([c.dias, c.valor]).toEqual([20, 99.33])
  })
  it('sem subir de nível ninguém perde dias: outro ciclo ou volta ao plano maior em uso', () => {
    const anualPromo = pro({ plan: 'Premium', price: 1430.4, paid_price: 715.2, billing_cycle: 'annual', current_period_end: em(305) })
    expect(calcularCredito(anualPromo, PREMIUM, agora)!.dias).toBe(305)
    expect(calcularCredito(pro({ paid_price: 39.5 }), { ...PRO, ciclo: 'annual', preco: 758.4 }, agora)!.dias).toBe(20)
    expect(calcularCredito(pro({ paid_price: 74.5 }), { ...PREMIUM, semSubir: true }, agora)!.dias).toBe(20)
  })
  it('mês grátis do cupom: quem segue pagando fica com os dias grátis, e eles não valem dinheiro', () => {
    const gratis = pro({ price: 0, paid_price: null, gateway_subscription_id: null })
    expect(calcularCredito(gratis, { ...PRO, continuaGratis: true }, agora)).toMatchObject({ dias: 20, valor: 0 })
    expect(calcularCredito(gratis, { ...PREMIUM, continuaGratis: true }, agora)).toBeNull()
  })
  it('vale o que foi pago, não o preço cheio que a promoção vai virar', () => {
    const c = calcularCredito(pro({ paid_price: 39.5 }), PREMIUM, agora)!
    expect([c.dias, c.valor]).toEqual([5, 26.33])
  })
  it('promoção: voltar ao mesmo plano e subir depois não multiplica o valor', () => {
    const volta = calcularCredito(pro({ paid_price: 39.5, billing_cycle: 'annual', current_period_end: em(360) }), { ...PRO, ciclo: 'annual' }, agora)!
    const nova = pro({ billing_cycle: 'annual', price: 758.4, paid_price: null, current_period_end: volta.ate.toISOString(), credit_until: volta.ate.toISOString(), credit_days: volta.dias, credit_value: volta.valor })
    const subida = calcularCredito(nova, PREMIUM, agora)!
    expect(subida.valor).toBeLessThanOrEqual(volta.valor)
  })
  it('ir e voltar entre planos várias vezes nunca aumenta o valor', () => {
    let s = pro(); let anterior = Infinity
    for (let i = 0; i < 12; i++) {
      const alvo = i % 2 ? PRO : PREMIUM
      const c = calcularCredito(s, alvo, agora)!
      expect(c.valor).toBeLessThanOrEqual(anterior); anterior = c.valor
      s = pro({ plan: alvo.nome, price: alvo.preco, paid_price: null, current_period_end: c.ate.toISOString(), credit_until: c.ate.toISOString(), credit_days: c.dias, credit_value: c.valor })
    }
    expect(calcularCredito(s, PRO, agora)!.dias).toBeLessThanOrEqual(21)
  })
  it('sem direito: vencida, menos de um dia, outra moeda, cupom de 100%', () => {
    for (const o of [{ current_period_end: em(-1) }, { current_period_end: em(0.5) }, { currency: 'USD' }, { price: 0, paid_price: null, gateway_subscription_id: null }, { current_period_end: null }])
      expect(calcularCredito(pro(o), PRO, agora)).toBeNull()
  })
  it('depois da primeira cobrança própria deixa de estar nos dias trazidos', () => {
    expect(emCredito({ current_period_end: em(5), credit_until: em(5) })).toBe(true)
    expect(emCredito({ current_period_end: em(35), credit_until: em(5) })).toBe(false)
    expect(emCredito({ current_period_end: em(5), credit_until: null })).toBe(false)
  })
})
