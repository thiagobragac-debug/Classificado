import { describe, expect, it } from 'vitest'
import { fimDoPrazoDeDesistencia, podeDesistir } from './desistencia'

const base = { status: 'active', gateway: 'pagarme', gateway_subscription_id: 'sub_1', created_at: '2026-12-30T15:00:00Z', current_period_end: '2027-01-30T15:00:00Z', cancel_at_period_end: false, credit_until: null }
const em = (iso: string) => new Date(iso)

describe('prazo de 7 dias', () => {
  it('não conta o dia da compra e vai até o fim do 7º dia em Brasília', () =>
    expect(fimDoPrazoDeDesistencia(base.created_at).toISOString()).toBe('2027-01-07T02:59:59.999Z'))
  it('compra às 22h de Brasília ainda é do mesmo dia', () =>
    expect(fimDoPrazoDeDesistencia('2026-12-31T01:00:00Z').toISOString()).toBe('2027-01-07T02:59:59.999Z'))
  it('último minuto vale, o seguinte não', () => {
    expect(podeDesistir(base, em('2027-01-07T02:59:00Z'))).toBe(true)
    expect(podeDesistir(base, em('2027-01-07T03:00:00Z'))).toBe(false)
  })
})

describe('quem pode desistir', () => {
  const agora = em('2027-01-02T12:00:00Z')
  it('quem já cancelou a renovação também pode', () =>
    expect(podeDesistir({ ...base, status: 'cancelled', cancel_at_period_end: true }, agora)).toBe(true))
  it.each([
    ['já estornada', { status: 'cancelled', cancel_at_period_end: false }],
    ['ainda sem confirmação', { status: 'pending', current_period_end: null }],
    ['sem cobrança (cupom de 100%)', { gateway_subscription_id: null }],
    ['usando dias pagos do plano anterior', { credit_until: '2027-01-20T00:00:00Z' }],
    ['outro meio de pagamento', { gateway: 'asaas' }],
  ])('%s: não', (_n, x) => expect(podeDesistir({ ...base, ...x }, agora)).toBe(false))
})
