import { expect, it } from 'vitest'
import { calcularCredito, type AssinaturaOrigem } from './credito'

// Rodada 6 (29/12/2026): trocar de plano todo dia não pode render plano pago sem fim.
const DIA = 86400000
const PRO = { nome: 'Produtor PRO', ciclo: 'monthly' as const, moeda: 'BRL', preco: 79 }
const PREMIUM = { nome: 'Premium', ciclo: 'monthly' as const, moeda: 'BRL', preco: 149 }

function diasGratis(hora: string, passo = DIA) {
  const inicio = Date.parse(`2026-12-01T${hora}Z`)
  let agora = inicio
  let s: AssinaturaOrigem = { id: '0', plan: PRO.nome, price: 79, currency: 'BRL', billing_cycle: 'monthly', gateway_subscription_id: 'g', current_period_end: new Date(agora + 30 * DIA).toISOString() }
  for (let i = 1; i < 2000; i++) {
    agora += passo
    const alvo = s.plan === PRO.nome ? PREMIUM : PRO
    const c = calcularCredito(s, alvo, agora)
    if (!c) return (Date.parse(s.current_period_end!) - inicio) / DIA
    s = { ...s, id: String(i), plan: alvo.nome, price: alvo.preco, created_at: new Date(agora).toISOString(), current_period_end: c.ate.toISOString(), credit_days: c.dias, credit_value: c.valor, credit_until: c.ate.toISOString() }
  }
  return Infinity
}

it.each(['00:05:00', '12:00:00', '23:55:00'])('30 dias pagos do PRO, trocando todo dia às %s: o crédito acaba', hora => {
  // Alternando PRO e Premium a média paga fica entre 15,9 e 30 dias.
  expect(diasGratis(hora)).toBeLessThanOrEqual(31)
})
it('trocar várias vezes no mesmo dia também não estica', () => {
  expect(diasGratis('23:00:00', DIA / 4)).toBeLessThanOrEqual(31)
})
it('quem troca uma vez continua levando o valor inteiro', () => {
  const agora = Date.parse('2026-12-11T12:00:00Z')
  const c = calcularCredito({ id: '0', plan: PRO.nome, price: 79, currency: 'BRL', billing_cycle: 'monthly', gateway_subscription_id: 'g', current_period_end: new Date(agora + 20 * DIA).toISOString() }, PREMIUM, agora)!
  expect(c.valor).toBeCloseTo(79 * 20 / 30, 1)
  expect(c.dias).toBeGreaterThanOrEqual(10)
})
