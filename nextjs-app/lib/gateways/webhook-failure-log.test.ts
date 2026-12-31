import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ linhas: [] as { gateway: string; reason: string; created_at: string }[] }))
vi.mock('@/lib/supabase-admin', () => ({ getSettings: async () => ({ stripe_webhook_secret: 'whsec_certa' }), createAdminClient: () => ({ from: () => {
  let l = h.linhas
  const q = {
    select: () => q, limit: async () => ({ data: l }),
    eq: (c: 'gateway' | 'reason', v: string) => { l = l.filter(x => x[c] === v); return q },
    gt: (_: string, v: string) => { l = l.filter(x => x.created_at > v); return q },
    insert: async (x: { gateway: string; reason: string }) => { h.linhas.push({ ...x, created_at: new Date().toISOString() }) },
  }
  return q
} }) }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => true }))
import { POST } from '@/app/api/webhooks/payments/route'

const chamar = (assinatura?: string) => POST(new Request('http://localhost/api/webhooks/payments?gateway=stripe', {
  method: 'POST', body: '{"id":"evt_1","type":"invoice.paid"}', headers: assinatura ? { 'stripe-signature': assinatura } : {},
}))

describe('aviso da operadora recusado', () => {
  beforeEach(() => { h.linhas = []; vi.spyOn(console, 'error').mockImplementation(() => {}) })
  it('senha errada: pede reenvio e registra uma vez por dia, com o nome da operadora', async () => {
    const assinatura = `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`
    for (let i = 0; i < 3; i++) expect((await chamar(assinatura)).status).toBe(400)
    expect(h.linhas).toMatchObject([{ gateway: 'stripe', reason: 'webhook_recusado' }])
    h.linhas[0].created_at = new Date(Date.now() - 25 * 3600e3).toISOString()
    await chamar(assinatura)
    expect(h.linhas).toHaveLength(2)
  })
  it('chamada sem credencial nenhuma não enche o registro', async () => {
    expect((await chamar()).status).toBe(400)
    expect(h.linhas).toEqual([])
  })
})
