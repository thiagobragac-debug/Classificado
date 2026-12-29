import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ cancelar: vi.fn(), avisar: vi.fn(), log: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ getSettings: async () => ({}) }))
vi.mock('@/lib/emails/subscription-emails', () => ({ avisarCliente: m.avisar }))
vi.mock('@/lib/gateways/montar-adapter', () => ({ montarAdapter: (_: unknown, n: string) => n === 'sem-chave' ? null : { cancelSubscription: m.cancelar } }))
vi.mock('@/lib/gateways/webhook-failure-log', () => ({ logWebhookFailure: m.log }))
import { pararCobranca } from './parar-cobranca'

const linha = (id: string, status: string, extra = {}) => ({ id, user_id: 'u', plan: 'PRO', status, gateway: 'pagarme', gateway_subscription_id: `g_${id}`, cancel_at_period_end: false, current_period_end: new Date(Date.now() - 86400000).toISOString(), ...extra })
function banco(linhas: ReturnType<typeof linha>[]) {
  const atualizados: string[] = []
  const admin = { from: (t: string) => ({
    select: () => ({ in: () => ({ in: async () => ({ data: linhas, error: null }) }) }),
    update: () => { const q = { eq: (c: string, v: string) => { if (t === 'subscriptions' && c === 'id') atualizados.push(v); return q }, then: (ok: (v: object) => void) => ok({ error: null }) }; return q },
  }) }
  return { admin: admin as never, atualizados }
}
beforeEach(() => { vi.clearAllMocks(); m.cancelar.mockResolvedValue(undefined); vi.spyOn(console, 'error').mockImplementation(() => {}) })

it('cancela tudo o que ainda pode cobrar, e só isso', async () => {
  const b = banco([linha('ativa', 'active'), linha('atrasada', 'past_due'), linha('confirmando', 'pending'), linha('tentativa', 'pending', { gateway_subscription_id: null }),
    linha('vencida', 'expired'), linha('vencida-antiga', 'expired', { current_period_end: '2026-01-01T00:00:00Z' }), linha('cupom', 'active', { gateway_subscription_id: null })])
  expect(await pararCobranca(b.admin, ['u'])).toEqual({ canceladas: 5, falhas: [] })
  expect(m.cancelar.mock.calls.flat()).toEqual(['g_ativa', 'g_atrasada', 'g_confirmando', 'g_vencida'])
  expect(b.atualizados).toEqual(['ativa', 'atrasada', 'confirmando', 'vencida', 'cupom'])
})
it('gateway recusou: a assinatura não é dada como cancelada, e as outras seguem', async () => {
  m.cancelar.mockRejectedValueOnce(new Error('fora'))
  const b = banco([linha('a', 'active'), linha('b', 'past_due'), linha('c', 'active', { gateway: 'sem-chave' })])
  expect(await pararCobranca(b.admin, ['u'])).toEqual({ canceladas: 1, falhas: ['a', 'c'] })
  expect(b.atualizados).toEqual(['b'])
  expect(m.log).toHaveBeenCalledTimes(2)
})
