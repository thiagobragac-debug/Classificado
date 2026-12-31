import { describe, it, expect, vi, beforeEach } from 'vitest'

const e = vi.hoisted(() => ({ falhas: 0, updates: 0, perfil: 0, registros: [] as string[], cancelados: 0 }))
// A trava tem teste próprio (lib/gateways/trava-de-cobranca.test.ts).
vi.mock('@/lib/gateways/trava-de-cobranca', () => ({ travarCobranca: async () => async () => {} }))
vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({ pagarme_api_key: 'k' }),
  createAdminClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (tabela: string) => {
      let grava = false
      const q: any = {
        eq: () => q, in: () => q, order: () => q, limit: () => q,
        select: () => q,
        update: () => { grava = true; return q },
        maybeSingle: async () => ({ data: { id: 's1', user_id: 'u1', gateway: 'pagarme', gateway_subscription_id: 'sub_1', status: 'active' }, error: null }),
        then: (ok: any) => {
          if (tabela === 'profiles') { e.perfil++; return ok({ error: null }) }
          if (grava) { e.updates++; if (e.falhas-- > 0) return ok({ data: null, error: { message: 'banco fora' } }) }
          return ok({ data: [{ id: 's1' }], error: null })
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/gateways', () => ({ pagarmeAdapter: () => ({ cancelSubscription: async () => { e.cancelados++ } }), stripeAdapter: vi.fn(), mercadoPagoAdapter: vi.fn(), asaasAdapter: vi.fn() }))
vi.mock('@/lib/gateways/webhook-failure-log', () => ({ logWebhookFailure: async (_a: any, _b: any, _c: any, motivo: string) => { e.registros.push(motivo) } }))
vi.mock('@/lib/emails/subscription-emails', () => ({ avisarCliente: async () => {} }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => true }))
vi.mock('@/lib/idioma/api-lang', () => ({ getRequestLang: async () => 'pt' }))

import { POST } from './route'
const cancelar = () => POST(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer t' } }))

beforeEach(() => { Object.assign(e, { falhas: 0, updates: 0, perfil: 0, registros: [], cancelados: 0 }); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('cancelar assinatura quando o banco falha', () => {
  it('uma falha passageira é refeita e o cancelamento vale', async () => {
    e.falhas = 1
    expect((await cancelar()).status).toBe(200)
    expect([e.updates, e.perfil, e.registros]).toEqual([2, 1, []])
  })
  it('se não gravar, não diz que deu certo e deixa registro', async () => {
    e.falhas = 2
    expect((await cancelar()).status).toBe(503)
    expect([e.perfil, e.registros]).toEqual([0, ['cancel_not_saved']])
  })
})
