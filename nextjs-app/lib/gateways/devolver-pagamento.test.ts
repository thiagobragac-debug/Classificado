import { afterEach, describe, expect, it, vi } from 'vitest'
import { pagarmeAdapter } from './pagarme'
import { stripeAdapter } from './stripe'

afterEach(() => vi.unstubAllGlobals())
/** Cada rota: [método, trecho do endereço, HTTP, corpo]. Guarda o que foi chamado. */
function servidor(rotas: Array<[string, string, number, unknown]>) {
  const chamadas: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const m = init?.method || 'GET'
    chamadas.push(`${m} ${String(url).split('/').slice(4).join('/').split('?')[0]}`)
    const r = [...rotas, ['GET', 'orders?', 200, { data: [] }] as [string, string, number, unknown]].find(([me, t]) => me === m && String(url).includes(t))
    if (!r) throw new Error(`chamada inesperada: ${m} ${url}`)
    return { ok: r[2] < 400, status: r[2], json: async () => r[3], text: async () => '' }
  }))
  return chamadas
}
const fat = (sub: string, ch: string, status = 'paid', canceled_amount = 0) => ({ subscription: { id: sub }, charge: { id: ch, status, canceled_amount } })
const devolvida = { status: 'canceled', canceled_amount: 7900 }

describe('Pagar.me', () => {
  const a = pagarmeAdapter('k')
  it('devolve só a cobrança paga desta assinatura, nunca a de outro cliente', async () => {
    const c = servidor([['GET', 'invoices?', 200, { data: [fat('OUTRA', 'ch_x'), fat('s', 'ch_1'), fat('s', 'ch_2', 'pending')] }], ['DELETE', 'charges/ch_1', 200, devolvida]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
    expect(c.filter(x => x.startsWith('DELETE'))).toEqual(['DELETE v5/charges/ch_1'])
  })
  it('já devolvida: não pede de novo', async () => {
    const c = servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1', 'canceled', 7900)] }]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
    expect(c.filter(x => x.startsWith('DELETE'))).toEqual([])
  })
  it('cobrança cancelada sem ter sido paga não conta como devolução', async () => {
    servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1', 'canceled')] }]])
    expect(await a.devolverPagamento!('s')).toBe('nada_pago')
  })
  it('recusa do pedido: vale o que a cobrança diz', async () => {
    servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1')] }], ['DELETE', 'ch_1', 412, {}], ['GET', 'charges/ch_1', 200, devolvida]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
    servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1')] }], ['DELETE', 'ch_1', 412, {}], ['GET', 'charges/ch_1', 200, { status: 'paid' }]])
    await expect(a.devolverPagamento!('s')).rejects.toThrow('não confirmada')
  })
  it('devolve também a diferença de quem subiu de plano, só a desta assinatura', async () => {
    const ped = (code: string, id: string) => ({ code, charges: [{ id, status: 'paid' }] })
    const c = servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1')] }], ['GET', 'orders?code=dif_s&', 200, { data: [ped('dif_s', 'ch_d'), ped('ERP', 'ch_x')] }], ['DELETE', 'charges/', 200, devolvida]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
    expect(c.filter(x => x.startsWith('DELETE'))).toEqual(['DELETE v5/charges/ch_d', 'DELETE v5/charges/ch_1'])
    // A diferença falhou: a fatura não é tocada (o estorno dela encerraria a assinatura e prenderia o resto).
    const f = servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1')] }], ['GET', 'orders?code=dif_s&', 200, { data: [ped('dif_s', 'ch_d')] }], ['DELETE', 'charges/', 500, {}], ['GET', 'charges/ch_d', 200, { status: 'paid' }]])
    await expect(a.devolverPagamento!('s')).rejects.toThrow('ch_d')
    expect(f.filter(x => x.startsWith('DELETE'))).toEqual(['DELETE v5/charges/ch_d'])
    servidor([['GET', 'invoices?', 200, { data: [fat('s', 'ch_1')] }], ['GET', 'orders?', 500, {}]])
    await expect(a.devolverPagamento!('s')).rejects.toThrow('HTTP 500')
  })
  it('sem a lista de faturas, lança', async () => {
    servidor([['GET', 'invoices?', 500, {}]])
    await expect(a.devolverPagamento!('s')).rejects.toThrow('HTTP 500')
  })
})

describe('Stripe', () => {
  const a = stripeAdapter('k')
  const pagas: Array<[string, string, number, unknown]> = [
    ['GET', '/invoices?', 200, { data: [{ id: 'in_1', amount_paid: 1990 }, { id: 'in_0', amount_paid: 0 }] }],
    ['GET', '/invoice_payments?', 200, { data: [{ payment: { type: 'payment_intent', payment_intent: 'pi_1' } }] }],
  ]
  it('devolve o que foi pago', async () => {
    const c = servidor([...pagas, ['POST', '/refunds', 200, { status: 'succeeded' }]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
    expect(c.filter(x => x.startsWith('POST'))).toHaveLength(1)
  })
  it('já devolvido antes conta como devolvido', async () => {
    servidor([...pagas, ['POST', '/refunds', 400, { error: { code: 'charge_already_refunded' } }]])
    expect(await a.devolverPagamento!('s')).toBe('devolvido')
  })
  it('falha ou resposta estranha: lança', async () => {
    servidor([...pagas, ['POST', '/refunds', 200, { status: 'failed' }]])
    await expect(a.devolverPagamento!('s')).rejects.toThrow('não confirmada')
  })
  describe('desistência só da troca para o anual', () => {
    const linha = (amount: number, proration: boolean) => ({ amount, parent: { subscription_item_details: { proration } } })
    const t = 1798642800, desde = new Date(t * 1000).toISOString()
    const mes = (id: string, d: number) => ({ id, amount_paid: 1990, created: t - d * 86400 })
    /** Cobrou 190,00 no anual com 15,00 de saldo do mensal; agosto a dezembro já usados. */
    const stripe = (devolucoes: unknown[] = [], recusar = '') => {
      const posts: string[] = [], ordem = { in_m2: 'pi_m2', in_m1: 'pi_m1', in_t: 'pi_t' } as Record<string, string>
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        const u = new URL(url), r = (x: unknown, status = 200) => ({ ok: status < 400, status, json: async () => x })
        if (init?.method === 'POST') {
          const b = new URLSearchParams(String(init.body)); posts.push(b.get('payment_intent') + ' ' + (b.get('amount') || 'tudo'))
          return b.get('payment_intent') === recusar ? r({ error: { code: 'x' } }, 400) : r({ status: 'succeeded' })
        }
        if (u.pathname.endsWith('/invoices')) return r({ data: [{ id: 'in_t', amount_paid: 17500, created: t + 5, lines: { data: [linha(-1500, true), linha(19000, false)] } }, mes('in_m1', 5), mes('in_m2', 35)] })
        if (u.pathname.endsWith('/refunds')) return r({ data: u.searchParams.get('payment_intent') === 'pi_m1' ? devolucoes : [] })
        return r({ data: [{ payment: { payment_intent: ordem[u.searchParams.get('invoice')!] } }] })
      }))
      return posts
    }
    it('volta o cobrado na troca e o saldo do mensal, nunca os meses usados', async () => {
      const p = stripe(); expect(await a.devolverPagamento!('s', desde)).toBe('devolvido')
      expect(p).toEqual(['pi_m1 1500', 'pi_t tudo'])
    })
    it('nova tentativa não devolve o saldo duas vezes', async () => {
      const p = stripe([{ status: 'succeeded', amount: 1500, metadata: { troca: 'in_t' } }]); await a.devolverPagamento!('s', desde)
      expect(p).toEqual(['pi_t tudo'])
    })
    it('devolução antiga no mesmo pagamento: usa também o mês anterior, sem passar do pago', async () => {
      const p = stripe([{ status: 'succeeded', amount: 1000 }, { status: 'failed', amount: 500 }]); await a.devolverPagamento!('s', desde)
      expect(p).toEqual(['pi_m1 990', 'pi_m2 510', 'pi_t tudo'])
    })
    it('saldo recusado: para antes de encerrar, para poder tentar de novo', async () => {
      const p = stripe([], 'pi_m1'); await expect(a.devolverPagamento!('s', desde)).rejects.toThrow('não confirmada')
      expect(p).toEqual(['pi_m1 1500'])
    })
    it('dentro dos 7 dias do mensal, volta tudo por inteiro', async () => {
      const p = stripe(); await a.devolverPagamento!('s')
      expect(p.sort()).toEqual(['pi_m1 tudo', 'pi_m2 tudo', 'pi_t tudo'])
    })
  })
  it('nada pago', async () => {
    servidor([['GET', '/invoices?', 200, { data: [] }]])
    expect(await a.devolverPagamento!('s')).toBe('nada_pago')
  })
})
