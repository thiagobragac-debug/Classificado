import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ cancelar: vi.fn(), localizar: vi.fn(), consultar: vi.fn(), avisar: vi.fn(), log: vi.fn() }))
// A trava tem teste próprio (lib/gateways/trava-de-cobranca.test.ts).
vi.mock('@/lib/gateways/trava-de-cobranca', () => ({ travarCobranca: async () => async () => {} }))
vi.mock('@/lib/supabase-admin', () => ({ getSettings: async () => ({}) }))
vi.mock('@/lib/emails/subscription-emails', () => ({ avisarCliente: m.avisar }))
vi.mock('@/lib/gateways/montar-adapter', () => ({ montarAdapter: (_: unknown, n: string) => n === 'sem-chave' ? null : { cancelSubscription: m.cancelar, localizarAssinatura: m.localizar, consultarPagamento: m.consultar } }))
vi.mock('@/lib/gateways/webhook-failure-log', () => ({ logWebhookFailure: m.log }))
import { pararCobranca } from './parar-cobranca'

const linha = (id: string, status: string, extra = {}) => ({ id, user_id: 'u', plan: 'PRO', status, gateway: 'pagarme', gateway_subscription_id: `g_${id}`, cancel_at_period_end: false, current_period_end: new Date(Date.now() - 86400000).toISOString(), ...extra })
function banco(linhas: ReturnType<typeof linha>[]) {
  const atualizados: string[] = [], gravado: Record<string, unknown>[] = []
  const admin = { from: (t: string) => ({
    select: () => ({ in: () => ({ in: async () => ({ data: linhas, error: null }) }) }),
    update: (d: Record<string, unknown>) => { gravado.push(d); const q = { eq: (c: string, v: string) => { if (t === 'subscriptions' && c === 'id') atualizados.push(v); return q }, then: (ok: (v: object) => void) => ok({ error: null }) }; return q },
  }) }
  return { admin: admin as never, atualizados, gravado }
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

const semConfirmacao = (id: string, extra = {}) => linha(id, 'expired', { current_period_end: null, created_at: new Date(Date.now() - 3600000).toISOString(), ...extra })
it('compra paga cujo aviso se perdeu: cancela no gateway, não deixa religar e avisa a equipe', async () => {
  m.consultar.mockResolvedValue({ situacao: 'pago', paymentId: 'x' }); m.localizar.mockResolvedValue('g_achada')
  const b = banco([semConfirmacao('com-id'), semConfirmacao('sem-id', { gateway_subscription_id: null }), semConfirmacao('antiga', { created_at: '2026-01-01T00:00:00Z' })])
  expect(await pararCobranca(b.admin, ['u'])).toEqual({ canceladas: 2, falhas: [] })
  expect(m.cancelar.mock.calls.flat()).toEqual(['g_com-id', 'g_achada'])
  expect(b.gravado).toMatchObject([{ status: 'cancelled', cancel_at_period_end: false }, { status: 'cancelled', gateway_subscription_id: 'g_achada' }])
  expect(m.log.mock.calls.map(c => c[3])).toEqual(['blocked_purchase_to_refund', 'blocked_purchase_to_refund'])
  expect(m.avisar).not.toHaveBeenCalled()
})
it('tentativa que nunca existiu no gateway é encerrada sem alarde; gateway fora do ar conta como falha', async () => {
  m.localizar.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('fora'))
  const b = banco([semConfirmacao('nada', { gateway_subscription_id: null }), semConfirmacao('duvida', { gateway_subscription_id: null })])
  expect(await pararCobranca(b.admin, ['u'])).toEqual({ canceladas: 0, falhas: ['duvida'] })
  expect([b.atualizados, m.cancelar.mock.calls.length]).toEqual([['nada'], 0])
})
