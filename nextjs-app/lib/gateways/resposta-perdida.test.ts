import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 27/12/2026: a operadora cria e cobra a assinatura, mas a RESPOSTA não chega ao site.
type Linha = Record<string, any>
const e = vi.hoisted(() => ({ t: {} as Record<string, Linha[]>, falhas: [] as Linha[], erroUpdate: false }))

const ms = (v: any) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).getTime() : v)
function banco(): any {
  return {
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    rpc: async () => ({ data: null, error: null }),
    from(tabela: string) {
      const f: Array<(l: Linha) => boolean> = []
      let op = 'select', d: any
      const linhas = () => (e.t[tabela] ??= [])
      const rodar = () => {
        if (op === 'insert') {
          if (d.id && linhas().some(l => l.id === d.id)) return { data: null, error: { code: '23505', message: 'dup' } }
          linhas().push({ created_at: new Date().toISOString(), ...d })
          return { data: null, error: null }
        }
        const r = linhas().filter(l => f.every(x => x(l)))
        if (op === 'update') {
          if (e.erroUpdate && d.plan) return { data: null, error: { message: 'banco fora' } }
          r.forEach(l => Object.assign(l, d))
        }
        if (op === 'delete') e.t[tabela] = linhas().filter(l => !r.includes(l))
        return { data: r.map(l => ({ ...l })), error: null }
      }
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        insert: (x: any) => { op = 'insert'; d = x; return q },
        update: (x: any) => { op = 'update'; d = x; return q },
        delete: () => { op = 'delete'; return q },
        eq: (c: string, v: any) => { f.push(l => l[c] === v); return q },
        neq: (c: string, v: any) => { f.push(l => l[c] !== v); return q },
        in: (c: string, v: any[]) => { f.push(l => v.includes(l[c])); return q },
        is: (c: string, v: any) => { f.push(l => (l[c] ?? null) === v); return q },
        not: (c: string, _o: string, v: any) => { f.push(l => (l[c] ?? null) !== v); return q },
        gt: (c: string, v: any) => { f.push(l => l[c] != null && ms(l[c]) > ms(v)); return q },
        lt: (c: string, v: any) => { f.push(l => l[c] != null && ms(l[c]) < ms(v)); return q },
        or: () => q,
        maybeSingle: async () => ({ data: rodar().data?.[0] ?? null, error: null }),
        then: (ok: any, err: any) => Promise.resolve(rodar()).then(ok, err),
      }
      return q
    },
  }
}
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => banco(), getSettings: async () => ({ stripe_secret_key: 'k', pagarme_api_key: 'k' }) }))
vi.mock('./webhook-failure-log', () => ({ logWebhookFailure: vi.fn(async (_s: any, _g: any, _t: any, motivo: string, detalhes: any) => { e.falhas.push({ motivo, ...detalhes }) }) }))
vi.mock('./ad-quota-grace', () => ({ reavaliarCotaAnuncios: vi.fn(async () => {}) }))

import { resolverComprasAnteriores } from './compra-anterior'
import { aplicarEventoPagamento } from './webhook-handler'
import { stripeAdapter, pagarmeAdapter } from '@/lib/gateways'
import { GET as ROTINA } from '@/app/api/internal/expire-stale-subscriptions/route'

const CHAVES = { stripe_secret_key: 'k', pagarme_api_key: 'k' }
const H = 3600000
const em = (t: number) => new Date(Date.now() + t).toISOString()
const compra = (x: Linha = {}): Linha => ({
  id: 's1', user_id: 'u1', plan: 'Produtor PRO', status: 'expired', gateway: 'stripe', gateway_subscription_id: null, currency: 'USD',
  billing_cycle: 'monthly', price: 15, paid_price: null, created_at: em(-2 * H), current_period_end: null, cancel_at_period_end: false, ...x,
})
const linha = (id = 's1') => e.t.subscriptions.find(s => s.id === id)!

// Operadora: `subs` é o que existe lá; `pedidos` registra as chamadas.
let subs: Linha[], pedidos: string[], fora: boolean
beforeEach(() => {
  e.t = {
    subscriptions: [compra()], user_secrets: [{ id: 'u1', plan: 'free' }], profiles: [{ id: 'u1' }], webhook_events: [],
    plans: [{ id: 'pp', name: 'Produtor PRO' }, { id: 'pm', name: 'Premium' }],
  }
  e.falhas = []; e.erroUpdate = false; subs = []; pedidos = []; fora = false
  vi.stubEnv('CRON_SECRET', 's')
  vi.stubGlobal('fetch', async (url: string, o: any = {}) => {
    const u = new URL(url), metodo = o.method || 'GET'
    pedidos.push(`${metodo} ${u.pathname}`)
    if (fora) throw new TypeError('fetch failed')
    const r = (b: any, s = 200) => new Response(JSON.stringify(b), { status: s })
    const id = u.pathname.match(/subscriptions\/(\w+)/)?.[1]
    if (id) {
      const s = subs.find(x => x.id === id)
      if (s && metodo === 'DELETE') s.status = 'canceled'
      return s ? r(s) : r({}, 404)
    }
    if (u.pathname.endsWith('/invoices')) return r({ data: subs.filter(s => s.paga).map(s => ({ id: 'f_' + s.id, status: 'paid', subscription: { id: s.id } })) })
    // Paginação: Pagar.me por page (30); Stripe por starting_after (100).
    const stripe = u.hostname === 'api.stripe.com', n = stripe ? 100 : 30
    const ini = stripe ? subs.findIndex(s => s.id === u.searchParams.get('starting_after')) + 1 : (Number(u.searchParams.get('page')) - 1) * n
    return r({ data: subs.slice(ini, ini + n), has_more: subs.length > ini + n })
  })
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const outras = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'o' + i, status: 'active', metadata: { origem: 'erp' } }))
const paga = (x: Linha = {}) => ({ id: 'gw1', status: 'active', paga: true, metadata: { subscription_id: 's1' }, latest_invoice: { id: 'f_gw1', status: 'paid' }, ...x })
const tentar = () => resolverComprasAnteriores(banco(), CHAVES, 'u1', 'nova')

describe.each(['stripe', 'pagarme'])('compra sem resposta (%s)', gateway => {
  beforeEach(() => { linha().gateway = gateway })
  it('foi paga: libera o plano em vez de cobrar de novo, mesmo na segunda página', async () => {
    subs = [...outras(gateway === 'stripe' ? 130 : 40), paga()]
    expect(await tentar()).toEqual({ resultado: 'ativada', plano: 'Produtor PRO' })
    expect(linha()).toMatchObject({ status: 'active', gateway_subscription_id: 'gw1' })
    expect(e.t.user_secrets[0].plan).toBe('pro')
  })
  it('operadora fora do ar: não deixa comprar de novo', async () => {
    fora = true
    expect(await tentar()).toEqual({ resultado: 'aguardar' })
  })
  it('assinatura de outro (ERP) não é confundida: a compra segue', async () => {
    subs = outras(3)
    expect(await tentar()).toBeNull()
    expect(linha().gateway_subscription_id).toBeNull()
  })
  it('inexistente e ainda pendente há 20 min: solta a trava', async () => {
    Object.assign(linha(), { status: 'pending', created_at: em(-20 * 60000) })
    expect(await tentar()).toBeNull()
    expect(linha().status).toBe('expired')
  })
  it('clique duplo não consulta a operadora', async () => {
    Object.assign(linha(), { status: 'pending', created_at: em(-5000) })
    expect(await tentar()).toBeNull()
    expect(pedidos).toEqual([])
    expect(linha().status).toBe('pending')
  })
  it('primeira cobrança só agendada: cancela lá e deixa tentar de novo', async () => {
    subs = [paga({ status: gateway === 'stripe' ? 'trialing' : 'future', paga: false })]
    expect(await tentar()).toBeNull()
    expect(subs[0].status).toBe('canceled')
  })
  it('a rotina diária também acha e libera', async () => {
    subs = [paga()]
    const r = await (await ROTINA(new Request('http://x', { headers: { authorization: 'Bearer s' } }))).json()
    expect(r.results).toEqual([{ id: 's1', gatewayCancelled: false, ativada: true }])
    expect(linha().status).toBe('active')
  })
})

it('operadora sem busca: comportamento anterior, sem prender o cliente', async () => {
  linha().gateway = 'asaas'
  expect(await resolverComprasAnteriores(banco(), { ...CHAVES, asaas_api_key: 'k' }, 'u1', 'nova')).toBeNull()
})

describe('aviso atrasado da primeira compra, com a segunda já ativa', () => {
  const avisar = (cancelSubscription: any) => aplicarEventoPagamento({
    supabase: banco(), gateway: 'pagarme', adapter: { ...pagarmeAdapter('k'), cancelSubscription },
    event: { type: 'subscription.activated', eventId: 'ev', paymentId: 'in_1', gatewaySubscriptionId: 'gw1', externalReference: 's1', raw: null },
  }).then(r => r.json())
  beforeEach(() => {
    e.t.subscriptions = [compra({ gateway: 'pagarme' }), compra({ id: 's2', gateway: 'pagarme', gateway_subscription_id: 'gw2', status: 'active', created_at: em(-H), current_period_end: em(700 * H) })]
  })
  it('cancela a duplicada, alerta o administrador e preserva a atual', async () => {
    const c: string[] = []
    expect(await avisar(async (i: string) => { c.push(i) })).toMatchObject({ ignored: 'superseded_subscription' })
    expect(c).toEqual(['gw1'])
    expect(e.falhas).toEqual([{ motivo: 'payment_on_superseded_subscription', subscriptionId: 's1', gatewaySubscriptionId: 'gw1', paymentId: 'in_1' }])
    expect(linha('s2').status).toBe('active')
  })
  it('se o cancelamento falhar, o alerta diz isso', async () => {
    await avisar(async () => { throw new Error('fora') })
    expect(e.falhas[0]).toMatchObject({ motivo: 'replaced_subscription_cancel_failed', gatewaySubscriptionId: 'gw1' })
  })
})

describe('troca paga na Stripe cuja resposta se perdeu', () => {
  const fim = Math.floor(Date.now() / 1000) + 20 * 86400
  const vigente = (plano: string, preco: number) => ({ id: 'gw1', status: 'active', metadata: { plan_id: plano, billing_cycle: 'monthly' }, items: { data: [{ price: { unit_amount: preco * 100, currency: 'usd', recurring: { interval: 'month' } }, current_period_end: fim }] } })
  const avisar = () => aplicarEventoPagamento({
    supabase: banco(), gateway: 'stripe', adapter: stripeAdapter('k'),
    event: { type: 'subscription.plan_changed', eventId: 'ev', gatewaySubscriptionId: 'gw1', metadata: { plan_id: 'pm' }, eventCreatedAt: 10, raw: null },
  })
  beforeEach(() => {
    e.t.subscriptions = [compra({ status: 'active', gateway_subscription_id: 'gw1', paid_price: 15, current_period_end: em(480 * H) })]
    subs = [vigente('pm', 29)]
  })
  it('grava o plano novo na assinatura', async () => {
    await avisar()
    expect(linha()).toMatchObject({ plan: 'Premium', price: 29, paid_price: 29, currency: 'USD', billing_cycle: 'monthly', current_period_end: new Date(fim * 1000).toISOString() })
    expect(e.t.user_secrets[0].plan).toBe('premium')
  })
  it('aviso antigo não desfaz uma troca posterior', async () => {
    subs = [vigente('pp', 15)]
    await avisar()
    expect(linha()).toMatchObject({ plan: 'Produtor PRO', price: 15 })
  })
  it('Stripe fora do ar: o aviso é desfeito e o reenvio funciona', async () => {
    fora = true
    await expect(avisar()).rejects.toThrow()
    expect(e.t.webhook_events).toEqual([])
    fora = false
    await avisar()
    expect(linha().plan).toBe('Premium')
  })
  it('falha ao gravar vira alerta', async () => {
    e.erroUpdate = true
    await avisar()
    expect(e.falhas).toEqual([{ motivo: 'subscription_update_failed', subscriptionId: 's1' }])
  })
})
