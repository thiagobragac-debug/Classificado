import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const e = vi.hoisted(() => ({ linhas: [] as any[], usuario: { id: 'u1' } as any, limite: true, aplicados: [] as any[], aplicarOk: true, gravados: [] as any[] }))

vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({ stripe_secret_key: 'sk', stripe_pub_key: 'pk_s', pagarme_api_key: 'sk', pagarme_pub_key: 'pk_p' }),
  createAdminClient: () => ({
    auth: { getUser: async () => (e.usuario ? { data: { user: e.usuario }, error: null } : { data: { user: null }, error: { message: 'x' } }) },
    from: (tabela: string) => {
      const f: Array<(l: any) => boolean> = []
      const q: any = {
        select: () => q, order: () => q,
        update: (d: any) => { e.gravados.push(d); return q },
        eq: (c: string, v: any) => { f.push(l => l[c] === v); return q },
        in: (c: string, v: any[]) => { f.push(l => v.includes(l[c])); return q },
        limit: async () => ({ data: e.linhas.filter(l => f.every(x => x(l))), error: null }),
        maybeSingle: async () => ({ data: tabela === 'profiles' ? { city: 'Uberaba', state: 'MG' } : { zip_code: '38000-000', street: 'Rua B', number: '9', neighborhood: 'Centro' } }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => e.limite }))
vi.mock('@/lib/idioma/api-lang', () => ({ getRequestLang: async () => 'pt' }))
vi.mock('@/lib/gateways/webhook-handler', () => ({ aplicarEventoPagamento: async (p: any) => { e.aplicados.push(p.event); return { ok: e.aplicarOk } } }))

import { POST } from './route'

const DIA = 86400000
const linha = (x: any = {}) => ({ id: 's1', user_id: 'u1', gateway: 'pagarme', gateway_subscription_id: 'sub_1', status: 'active', cancel_at_period_end: false, current_period_end: new Date(Date.now() + 9 * DIA).toISOString(), ...x })
const chamar = async (corpo: any) => {
  const r = await POST(new Request('http://x/api/subscriptions/card', { method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }))
  return { status: r.status, corpo: await r.json() }
}

// Operadoras: `op` é o estado delas; `pedidos` só guarda o que altera algo.
let op: any, pedidos: Array<{ url: string; corpo: any; chave?: string }>
beforeEach(() => {
  e.linhas = [linha()]; e.usuario = { id: 'u1' }; e.limite = true; e.aplicados = []; e.aplicarOk = true
  pedidos = []
  op = { existe: true, faturas: [], endereco: { line_1: '1, Rua A, Centro', zip_code: '38000000', city: 'Uberaba', state: 'MG', country: 'BR' }, trocar: 200, cobrar: { status: 200, corpo: { status: 'paid', invoice: { id: 'in_1' } } }, invoiceStripe: null }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    const url = String(u), m = o.method || 'GET'
    const resp = (status: number, corpo: any) => new Response(JSON.stringify(corpo), { status })
    if (m !== 'GET') pedidos.push({ url: url.replace(/^https:\/\/api\.[a-z.]+\/(core\/v5|v1)\//, ''), corpo: o.headers['Content-Type'].includes('json') ? JSON.parse(o.body) : Object.fromEntries(new URLSearchParams(o.body)), chave: o.headers['Idempotency-Key'] })
    if (url.includes('api.stripe.com')) {
      if (url.endsWith('/setup_intents')) return resp(200, { client_secret: 'seti_x_secret_y' })
      if (m === 'GET') return op.existe ? resp(200, { id: 'sub_1', status: 'past_due', customer: 'cus_1', latest_invoice: op.invoiceStripe }) : resp(404, {})
      if (url.endsWith('/pay')) { if (op.cobrar.cai) throw new TypeError('fetch failed'); return resp(op.cobrar.status, op.cobrar.corpo) }
      return resp(url.endsWith('/attach') ? op.trocar : 200, {})
    }
    if (url.includes('/invoices?')) return resp(200, { data: op.faturas })
    if (m === 'GET') return op.existe ? resp(200, { id: 'sub_1', status: 'active', card: { billing_address: op.endereco } }) : resp(404, {})
    if (url.includes('/charges/')) { if (op.cobrar.cai) throw new TypeError('fetch failed'); return resp(op.cobrar.status, op.cobrar.corpo) }
    return resp(op.trocar, { card: { id: 'card_novo' } })
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const recusada = (x: any = {}) => ({ id: 'in_1', status: 'failed', created_at: '2026-12-20T00:00:00Z', subscription: { id: 'sub_1' }, charge: { id: 'ch_1', status: 'failed', amount: 7900 }, ...x })
const trocar = (x: any = {}) => chamar({ acao: 'trocar', token: 'token_ok', ...x })

describe('quem pode trocar', () => {
  it('sem sessão 401; acima do limite 429; nada chega à operadora', async () => {
    e.usuario = null
    expect((await trocar()).status).toBe(401)
    e.usuario = { id: 'u1' }; e.limite = false
    expect((await trocar()).status).toBe(429)
    expect(pedidos).toEqual([])
  })
  it.each([
    ['sem assinatura', []],
    ['de outra pessoa', [linha({ user_id: 'u2' })]],
    ['cancelamento já agendado', [linha({ cancel_at_period_end: true })]],
    ['vencida há mais de 35 dias', [linha({ status: 'expired', current_period_end: new Date(Date.now() - 40 * DIA).toISOString() })]],
    ['operadora sem troca', [linha({ gateway: 'asaas' })]],
    ['compra nova em confirmação', [linha({ id: 's2', status: 'pending', gateway_subscription_id: 'sub_2' }), linha({ status: 'past_due' })]],
  ])('%s: 404 e nada muda', async (_n, linhas) => {
    e.linhas = linhas
    expect((await trocar()).status).toBe(404)
    expect(pedidos).toEqual([])
  })
  it('vencida há pouco, ainda viva na operadora: pode trocar', async () => {
    e.linhas = [linha({ status: 'expired', current_period_end: new Date(Date.now() - 3 * DIA).toISOString() })]
    expect((await trocar()).status).toBe(200)
  })
  it('encerrada na operadora: manda assinar de novo', async () => {
    op.existe = false; e.gravados = []
    expect(await trocar()).toMatchObject({ status: 409, corpo: { code: 'assinatura_encerrada' } })
    expect(e.gravados).toEqual([expect.objectContaining({ status: 'expired', cancel_at_period_end: true })])
    expect(pedidos).toEqual([])
  })
  it.each([[undefined], [''], ['../../x'], [{ a: 1 }]])('token inválido %j: 400', async (token) => {
    expect((await trocar({ token })).status).toBe(400)
    expect(pedidos).toEqual([])
  })
})

describe('Pagar.me', () => {
  it('em dia: troca reaproveitando o endereço atual e não cobra', async () => {
    op.faturas = [recusada({ status: 'paid', charge: { id: 'ch_1', status: 'paid', amount: 7900 } })]
    expect((await trocar()).status).toBe(200)
    expect(pedidos).toEqual([{ url: 'subscriptions/sub_1/card', chave: undefined, corpo: { card_token: 'token_ok', card: { billing_address: op.endereco } } }])
    expect(e.aplicados).toEqual([])
  })
  it('sem endereço no cartão atual: usa o do cadastro', async () => {
    op.endereco = null
    await trocar()
    expect(pedidos[0].corpo.card.billing_address).toEqual({ line_1: '9, Rua B, Centro', zip_code: '38000000', city: 'Uberaba', state: 'MG', country: 'BR' })
  })
  it('iniciar mostra só a chave pública e o valor em atraso', async () => {
    op.faturas = [recusada()]
    expect((await chamar({ acao: 'iniciar' })).corpo).toEqual({ gateway: 'pagarme', publicKey: 'pk_p', clientSecret: '', atraso: { valor: 79, moeda: 'BRL', valeAte: expect.stringMatching(/^\d{4}-/) } })
    expect(pedidos).toEqual([])
  })
  it('em atraso: troca, cobra no cartão novo e libera o plano pela fatura', async () => {
    e.linhas = [linha({ status: 'past_due' })]; op.faturas = [recusada()]
    const r = await trocar({ valorAtraso: 79 })
    expect(r.corpo.message).toContain('em dia')
    expect(pedidos.map(p => p.url)).toEqual(['subscriptions/sub_1/card', 'charges/ch_1/card'])
    expect(pedidos[1].corpo).toEqual({ card_id: 'card_novo', update_subscription: false })
    expect(e.aplicados).toMatchObject([{ type: 'subscription.activated', paymentId: 'in_1', gatewaySubscriptionId: 'sub_1' }])
  })
  it('nunca cobra um valor que a tela não mostrou', async () => {
    op.faturas = [recusada()]
    for (const valorAtraso of [undefined, 1, null]) expect(await trocar({ valorAtraso })).toMatchObject({ status: 409, corpo: { code: 'atraso_mudou' } })
    expect(pedidos).toEqual([])
  })
  it('só a fatura mais recente conta: ciclo antigo não pago não é cobrado', async () => {
    op.faturas = [recusada({ id: 'in_0', created_at: '2026-10-20T00:00:00Z' }), recusada({ status: 'paid', charge: { id: 'ch_2', status: 'paid', amount: 7900 } })]
    expect((await trocar()).status).toBe(200)
    expect(pedidos).toHaveLength(1)
  })
  it('cartão não aceito: 402 e não tenta cobrar', async () => {
    op.faturas = [recusada()]; op.trocar = 422
    expect((await trocar({ valorAtraso: 79 })).status).toBe(402)
    expect(pedidos).toHaveLength(1)
  })
  it('cobrança recusada no cartão novo: 402 e o plano não é liberado', async () => {
    op.faturas = [recusada()]; op.cobrar = { status: 200, corpo: { status: 'failed' } }
    const r = await trocar({ valorAtraso: 79 })
    expect(r.status).toBe(402)
    expect(r.corpo.error).toContain('foi recusada')
    expect(e.aplicados).toEqual([])
  })
  it.each([['412 (mudou no meio)', { status: 412, corpo: {} }], ['em processamento', { status: 200, corpo: { status: 'processing' } }]])('%s: não afirma que pagou', async (_n, cobrar) => {
    op.faturas = [recusada()]; op.cobrar = cobrar
    const r = await trocar({ valorAtraso: 79 })
    expect(r.corpo.message).toContain('sendo processada')
    expect(e.aplicados).toEqual([])
  })
  it('queda no meio da cobrança: pede para conferir antes de repetir', async () => {
    op.faturas = [recusada()]; op.cobrar = { cai: true }
    expect(await trocar({ valorAtraso: 79 })).toMatchObject({ status: 502, corpo: { code: 'cobranca_incerta' } })
  })
  it('pagou, mas o banco falhou: espera o aviso da operadora em vez de dizer que está em dia', async () => {
    op.faturas = [recusada()]; e.aplicarOk = false
    expect((await trocar({ valorAtraso: 79 })).corpo.message).toContain('sendo processada')
  })
})

describe('Stripe', () => {
  beforeEach(() => { e.linhas = [linha({ gateway: 'stripe', status: 'past_due' })]; op.cobrar = { status: 200, corpo: { status: 'paid' } } })
  it('em dia: anexa e define o cartão da assinatura, sem cobrar', async () => {
    expect((await trocar({ token: 'pm_123' })).status).toBe(200)
    expect(pedidos.map(p => [p.url, p.corpo])).toEqual([['payment_methods/pm_123/attach', { customer: 'cus_1' }], ['subscriptions/sub_1', { default_payment_method: 'pm_123' }]])
  })
  it('em atraso: paga a fatura aberta uma vez só, com o cartão novo', async () => {
    op.invoiceStripe = { id: 'in_9', status: 'open', amount_remaining: 1500, currency: 'usd' }
    expect((await chamar({ acao: 'iniciar' })).corpo).toMatchObject({ publicKey: 'pk_s', clientSecret: 'seti_x_secret_y', atraso: { valor: 15, moeda: 'USD' } })
    expect((await trocar({ token: 'pm_123', valorAtraso: 15 })).status).toBe(200)
    expect(pedidos.at(-1)).toEqual({ url: 'invoices/in_9/pay', corpo: { payment_method: 'pm_123' }, chave: 'stripe_pay_in_9_pm_123' })
    expect(e.aplicados).toMatchObject([{ type: 'subscription.renewed', paymentId: 'in_9' }])
  })
  it('vencida há 6 dias: na Stripe a data continua do fim anterior; na Pagar.me recomeça hoje', async () => {
    const fim = new Date(Date.now() - 6 * DIA), de = { status: 'expired', billing_cycle: 'monthly', current_period_end: fim.toISOString() }
    const diasAte = async () => Math.round((new Date((await chamar({ acao: 'iniciar' })).corpo.atraso.valeAte).getTime() - Date.now()) / DIA)
    op.invoiceStripe = { id: 'in_9', status: 'open', amount_remaining: 1500, currency: 'usd' }; op.faturas = [recusada()]
    e.linhas = [linha({ gateway: 'stripe', ...de })]
    expect(await diasAte()).toBeLessThanOrEqual(25)
    e.linhas = [linha(de)]
    expect(await diasAte()).toBeGreaterThanOrEqual(28)
  })
  it('recusas: do cartão (não anexa) e da fatura', async () => {
    op.invoiceStripe = { id: 'in_9', status: 'open', amount_remaining: 1500, currency: 'usd' }
    op.trocar = 402
    expect((await trocar({ token: 'pm_123', valorAtraso: 15 })).status).toBe(402)
    expect(pedidos).toHaveLength(1)
    op.trocar = 200; op.cobrar = { status: 402, corpo: {} }
    expect((await trocar({ token: 'pm_123', valorAtraso: 15 })).status).toBe(402)
    expect(e.aplicados).toEqual([])
  })
})
