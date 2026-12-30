import { describe, expect, it } from 'vitest'
import { assinaturaADevolver, contratacao, fimDoPrazoDeDesistencia, podeDesistir } from './desistencia'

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

describe('troca do mensal para o anual na Stripe (mesma assinatura)', () => {
  const s = (iso: string) => new Date(iso).getTime() / 1000
  const anual = { ...base, gateway: 'stripe', billing_cycle: 'annual', created_at: '2026-08-10T15:00:00Z', current_period_end: '2027-12-30T15:00:00Z', plan_changed_event_created_at: s('2026-12-30T15:00:05Z') }
  it('ganha 7 dias próprios e devolve só o que foi pago na troca', () => {
    expect(contratacao(anual, em('2027-01-02T12:00:00Z'))).toEqual({ em: '2026-12-30T15:00:00.000Z', desde: '2026-12-30T15:00:00.000Z' })
    expect(assinaturaADevolver(anual, [anual], em('2027-01-07T02:59:00Z'))).toBe(anual)
    expect(podeDesistir(anual, em('2027-01-07T03:00:00Z'))).toBe(false)
  })
  it('quem ainda está nos 7 dias do mensal recebe tudo, com o prazo contado da troca', () => {
    const novo = { ...anual, created_at: '2026-12-28T15:00:00Z' }
    expect(contratacao(novo, em('2027-01-02T12:00:00Z')).desde).toBeUndefined()
    expect(contratacao(novo, em('2027-01-06T12:00:00Z')).desde).toBeDefined()
    expect(podeDesistir(novo, em('2027-01-06T12:00:00Z'))).toBe(true)
  })
  it('subir de plano três dias depois da troca não tira o prazo', () =>
    expect(contratacao({ ...anual, plan_changed_event_created_at: s('2027-01-02T15:00:00Z') }, em('2027-01-04T12:00:00Z')).em).toBe('2026-12-30T15:00:00.000Z'))
  it.each([
    ['subida no meio do ano', { plan_changed_event_created_at: s('2027-03-10T15:00:00Z') }, '2027-03-11T15:00:00Z'],
    ['renovação um ano depois', { current_period_end: '2028-12-30T15:00:00Z' }, '2027-12-31T15:00:00Z'],
    ['subida no mensal', { billing_cycle: 'monthly', current_period_end: '2027-01-10T15:00:00Z' }, '2027-01-02T12:00:00Z'],
    ['sem confirmação da Stripe', { plan_changed_event_created_at: null }, '2027-01-02T12:00:00Z'],
    ['Pagar.me', { gateway: 'pagarme' }, '2027-01-02T12:00:00Z'],
  ])('%s não abre prazo novo', (_n, x, agora) => expect(podeDesistir({ ...anual, ...x }, em(agora))).toBe(false))
})
