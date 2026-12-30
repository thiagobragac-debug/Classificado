import { beforeEach, describe, expect, it, vi } from 'vitest'

type Linha = Record<string, any>
const e = vi.hoisted(() => ({ linhas: [] as Linha[], foraDoAr: false, cancelados: [] as string[], falhas: [] as Linha[] }))

// Banco mínimo: aplica de verdade os filtros usados pelo módulo.
function banco(): any {
  return { from: () => {
    const filtros: ((l: Linha) => boolean)[] = []
    let dados: Linha | null = null
    const q: any = {}
    const f = (fn: (c: string, v: any) => (l: Linha) => boolean) => (c: string, v: any) => { filtros.push(fn(c, v)); return q }
    Object.assign(q, {
      select: () => q, order: () => q, limit: () => q,
      eq: f((c, v) => l => l[c] === v), neq: f((c, v) => l => l[c] !== v), in: f((c, v) => l => v.includes(l[c])),
      gt: f((c, v) => l => l[c] > v), lt: f((c, v) => l => l[c] < v), not: f(c => l => l[c] != null),
      update: (d: Linha) => { dados = d; return q },
      then: (ok: any, err: any) => {
        const r = e.linhas.filter(l => filtros.every(x => x(l))).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        if (dados) r.forEach(l => Object.assign(l, dados))
        return Promise.resolve({ data: r.map(l => ({ ...l })), error: null }).then(ok, err)
      },
    })
    return q
  } }
}
vi.mock('@/lib/supabase-admin', () => ({ getSettings: async () => ({}) }))
vi.mock('./montar-adapter', () => ({ montarAdapter: () => ({ cancelSubscription: async (id: string) => { if (e.foraDoAr) throw new Error('timeout'); e.cancelados.push(id) } }) }))
vi.mock('./webhook-failure-log', () => ({ logWebhookFailure: async (_s: any, _g: any, _t: any, motivo: string, d: Linha) => { e.falhas.push({ motivo, ...d }) } }))

import { encerrarDuplicadas } from './encerrar-substituidas'

const FUTURO = '2099-01-01T00:00:00Z'
const linha = (id: string, user_id: string, dia: string, x: Linha = {}) => ({
  id, user_id, status: 'active', gateway: 'pagarme', gateway_subscription_id: `gw_${id}`, current_period_end: FUTURO, cancel_at_period_end: false, created_at: `2026-12-${dia}T00:00:00Z`, ...x,
})
const status = (id: string) => e.linhas.find(l => l.id === id)!.status

beforeEach(() => {
  e.foraDoAr = false; e.cancelados = []; e.falhas = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  e.linhas = [
    linha('velha', 'u1', '01'), linha('nova', 'u1', '10'),
    linha('unica', 'u2', '05'),
    linha('vencida', 'u3', '01', { status: 'expired', current_period_end: '2026-12-02T00:00:00Z' }), linha('voltou', 'u3', '12'),
    linha('encerrada', 'u4', '01', { status: 'expired', cancel_at_period_end: true, current_period_end: '2026-12-02T00:00:00Z' }), linha('atual', 'u4', '12'),
  ]
})

describe('assinatura antiga que continuou cobrando', () => {
  it('cancela só a anterior de quem tem outra mais nova', async () => {
    expect((await encerrarDuplicadas(banco())).falhas).toBe(0)
    expect(e.cancelados.sort()).toEqual(['gw_velha', 'gw_vencida'])
    expect(['velha', 'nova', 'unica', 'vencida', 'voltou'].map(status)).toEqual(['cancelled', 'active', 'active', 'cancelled', 'active'])
  })
  it('gateway fora do ar: registra, não marca como cancelada, e a rodada seguinte resolve', async () => {
    e.foraDoAr = true
    expect((await encerrarDuplicadas(banco())).falhas).toBe(2)
    expect(status('velha')).toBe('active')
    expect(e.falhas.map(f => f.subscriptionId).sort()).toEqual(['velha', 'vencida'])
    e.foraDoAr = false
    expect((await encerrarDuplicadas(banco())).falhas).toBe(0)
    expect(status('velha')).toBe('cancelled')
  })
})
