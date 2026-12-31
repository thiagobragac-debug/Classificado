import { beforeEach, describe, expect, it, vi } from 'vitest'

const e = vi.hoisted(() => ({ subs: [] as any[], devolver: vi.fn(), aplicar: vi.fn(), registros: [] as string[] }))
// A trava tem teste próprio (lib/gateways/trava-de-cobranca.test.ts).
vi.mock('@/lib/gateways/trava-de-cobranca', () => ({ travarCobranca: async () => async () => {} }))
vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({}),
  createAdminClient: () => ({
    auth: { getUser: async (t: string) => (t === 'ok' ? { data: { user: { id: 'u1' } }, error: null } : { data: { user: null }, error: { message: 'x' } }) },
    from: () => { const q: any = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: async () => ({ data: e.subs, error: null }) }; return q },
  }),
}))
vi.mock('@/lib/gateways/montar-adapter', () => ({ montarAdapter: () => ({ devolverPagamento: e.devolver }) }))
vi.mock('@/lib/gateways/webhook-handler', () => ({ aplicarEventoPagamento: e.aplicar }))
vi.mock('@/lib/gateways/webhook-failure-log', () => ({ logWebhookFailure: async (...a: any[]) => { e.registros.push(a[3]) } }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => true }))
vi.mock('@/lib/idioma/api-lang', () => ({ getRequestLang: async () => 'pt' }))

import { POST } from './route'
const pedir = (t = 'ok') => POST(new Request('http://x', { method: 'POST', headers: { Authorization: `Bearer ${t}` } }))
const dias = (n: number) => new Date(Date.now() + n * 86400000).toISOString()
const sub = (x = {}) => ({ id: 's1', status: 'active', gateway: 'pagarme', gateway_subscription_id: 'gw', created_at: dias(-2), current_period_end: dias(28), cancel_at_period_end: false, credit_until: null, ...x })

beforeEach(() => {
  e.subs = [sub()]; e.registros = []
  e.devolver.mockReset().mockResolvedValue('devolvido')
  e.aplicar.mockReset().mockResolvedValue(new Response('{}', { status: 200 }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('desistência em 7 dias', () => {
  it('devolve primeiro e só então encerra o plano', async () => {
    expect((await pedir()).status).toBe(200)
    expect(e.devolver).toHaveBeenCalledWith('gw', undefined)
    expect(e.aplicar.mock.calls[0][0].event).toMatchObject({ type: 'payment.refunded', gatewaySubscriptionId: 'gw', desistencia: true })
    expect(e.devolver.mock.invocationCallOrder[0]).toBeLessThan(e.aplicar.mock.invocationCallOrder[0])
  })
  it('troca recente para o anual: devolve só a partir da troca', async () => {
    const troca = new Date(Date.now() - 2 * 86400000), fim = new Date(troca); fim.setUTCFullYear(fim.getUTCFullYear() + 1)
    e.subs = [sub({ gateway: 'stripe', billing_cycle: 'annual', created_at: dias(-140), current_period_end: fim.toISOString(), plan_changed_event_created_at: Math.floor(troca.getTime() / 1000) })]
    expect((await pedir()).status).toBe(200)
    expect(Math.abs(new Date(e.devolver.mock.calls[0][1]).getTime() - troca.getTime())).toBeLessThan(86400000 + 1000)
  })
  it('fora do prazo não devolve nada', async () => {
    e.subs = [sub({ created_at: dias(-9) })]
    expect((await pedir()).status).toBe(409)
    expect(e.devolver).not.toHaveBeenCalled()
  })
  it('sem login: 401', async () => expect((await pedir('ruim')).status).toBe(401))
  it('devolução incerta: o plano continua e fica registro', async () => {
    e.devolver.mockRejectedValue(new Error('HTTP 500'))
    expect((await pedir()).status).toBe(502)
    expect(e.aplicar).not.toHaveBeenCalled()
    expect(e.registros).toEqual(['withdraw_refund_failed'])
  })
  it('pagamento ainda não confirmado: não encerra', async () => {
    e.devolver.mockResolvedValue('nada_pago')
    expect((await pedir()).status).toBe(409)
    expect(e.aplicar).not.toHaveBeenCalled()
  })
  it('devolveu mas não encerrou: responde certo e registra', async () => {
    e.aplicar.mockResolvedValue(new Response('{}', { status: 500 }))
    expect((await pedir()).status).toBe(200)
    expect(e.registros).toEqual(['withdraw_close_failed'])
  })
})
