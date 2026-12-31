import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  recusa: 0, sub: null as Record<string, unknown> | null, outra: null as { id: string } | null, erroGravar: null as { message: string } | null, linhas: 1,
  gravou: [] as string[], paga: null as Record<string, unknown> | null, cancelar: vi.fn(), aviso: vi.fn(), auditoria: vi.fn(),
}))
// A trava tem teste próprio (lib/gateways/trava-de-cobranca.test.ts).
vi.mock('@/lib/gateways/trava-de-cobranca', () => ({ travarCobranca: async () => async () => {} }))
vi.mock('@/lib/seguranca/exigir-admin', () => ({ exigirAdmin: async () => h.recusa
  ? { erro: Response.json({ error: 'x' }, { status: h.recusa }), supabase: null, user: null }
  : { erro: null, supabase: {}, user: { id: 'adm' } } }))
vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({ pagarme_api_key: 'k' }),
  createAdminClient: () => ({ from: (t: string) => {
    let grava = false, procuraOutra = false
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, in: () => q, limit: () => q,
      neq: () => { procuraOutra = true; return q },
      update: () => { grava = true; return q },
      maybeSingle: async () => ({ data: procuraOutra ? h.outra : h.sub, error: null }),
      then: (ok: (r: unknown) => unknown) => {
        if (grava && !h.erroGravar && (t !== 'subscriptions' || h.linhas)) h.gravou.push(t)
        return Promise.resolve({ data: Array(h.linhas).fill({ id: 's1' }), error: h.erroGravar }).then(ok)
      },
    }
    return q
  } }),
}))
vi.mock('@/lib/gateways', () => ({ pagarmeAdapter: () => ({ cancelSubscription: h.cancelar }), stripeAdapter: vi.fn(), mercadoPagoAdapter: vi.fn(), asaasAdapter: vi.fn() }))
vi.mock('@/lib/gateways/id-na-operadora', () => ({ precisaProcurar: () => false, idNaOperadora: async (_a: unknown, s: { gateway_subscription_id: string }) => s.gateway_subscription_id }))
vi.mock('@/lib/contas/cancelar-pendente', () => ({ cancelarPendente: async () => h.paga }))
vi.mock('@/lib/emails/subscription-emails', () => ({ avisarCliente: h.aviso }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: h.auditoria }))
import { POST } from './route'

const cancelar = (corpo: unknown = { subscriptionId: 's1' }, origin = 'http://localhost:3000') => POST(new Request('http://localhost:3000/api/admin/subscriptions/cancel', {
  method: 'POST', headers: { origin, host: 'localhost:3000' }, body: JSON.stringify(corpo) }))
const sub = { id: 's1', user_id: 'u1', gateway: 'pagarme', gateway_subscription_id: 'sub_1', status: 'active', plan: 'Pro', current_period_end: '2027-01-31T00:00:00Z' }

beforeEach(() => {
  vi.clearAllMocks()
  h.cancelar.mockResolvedValue(undefined)
  Object.assign(h, { recusa: 0, sub: { ...sub }, outra: null, erroGravar: null, linhas: 1, gravou: [], paga: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('cancelar assinatura pelo admin', () => {
  it('cancela na operadora, grava, registra e avisa o cliente', async () => {
    expect((await cancelar()).status).toBe(200)
    expect(h.cancelar).toHaveBeenCalledWith('sub_1')
    expect(h.gravou).toEqual(['subscriptions', 'profiles'])
    expect(h.auditoria).toHaveBeenCalledTimes(1)
    expect(h.aviso).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ user_id: 'u1', plan: 'Pro', current_period_end: sub.current_period_end }), 'cancelada')
  })
  it('compra não confirmada e não paga: encerra sem avisar de plano que nunca valeu', async () => {
    h.sub!.status = 'pending'
    expect((await cancelar()).status).toBe(200)
    expect([h.aviso.mock.calls.length, h.auditoria.mock.calls.length]).toEqual([0, 1])
  })
  it('compra pendente que já tinha sido paga: cancela e avisa', async () => {
    h.sub!.status = 'pending'
    h.paga = { ...sub }
    expect((await cancelar()).status).toBe(200)
    expect(h.aviso).toHaveBeenCalledTimes(1)
  })
  it('cliente com outra assinatura valendo: mantém o perfil e não diz que vai para o Grátis', async () => {
    h.outra = { id: 's2' }
    expect((await cancelar()).status).toBe(200)
    expect(h.gravou).toEqual(['subscriptions'])
    expect(h.aviso).not.toHaveBeenCalled()
  })
  it.each<[string, () => void, unknown, string | undefined, number]>([
    ['sem permissão', () => { h.recusa = 403 }, undefined, undefined, 403],
    ['outro site', () => {}, undefined, 'https://evil.com', 403],
    ['sem identificador', () => {}, {}, undefined, 400],
    ['não encontrada', () => { h.sub = null }, undefined, undefined, 404],
    ['operadora sem credencial', () => { h.sub!.gateway = 'stripe' }, undefined, undefined, 503],
    ['operadora fora do ar', () => { h.cancelar.mockRejectedValue(new Error('req_123 interno')) }, undefined, undefined, 502],
    ['banco fora ao gravar', () => { h.erroGravar = { message: 'fora' } }, undefined, undefined, 500],
  ])('%s: recusa, não grava e não avisa', async (_n, preparar, corpo, origin, status) => {
    preparar()
    const r = await cancelar(corpo, origin)
    expect(r.status).toBe(status)
    expect((await r.json()).error).not.toContain('req_123')
    expect([h.gravou, h.aviso.mock.calls, h.auditoria.mock.calls]).toEqual([[], [], []])
  })
  it('já cancelada: não repete nada', async () => {
    h.sub!.status = 'cancelled'
    expect((await cancelar()).status).toBe(200)
    expect([h.cancelar.mock.calls.length, h.aviso.mock.calls.length]).toEqual([0, 0])
  })
  it('situação mudou no meio: não sobrescreve o perfil nem avisa', async () => {
    h.linhas = 0
    expect((await cancelar()).status).toBe(200)
    expect([h.gravou, h.aviso.mock.calls.length]).toEqual([[], 0])
  })
})
