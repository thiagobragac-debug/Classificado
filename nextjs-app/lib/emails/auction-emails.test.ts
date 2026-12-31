import { beforeEach, describe, expect, it, vi } from 'vitest'

type Linha = Record<string, unknown>
const h = vi.hoisted(() => ({ db: {} as Record<string, Record<string, unknown>[]>, metas: {} as Record<string, unknown>, enviados: [] as { to: string; subject: string; text: string }[], falhar: false }))

// Banco em memória com só o que auction-emails usa.
function tabela(nome: string) {
  let linhas = h.db[nome] ?? [], patch: Linha | null = null
  const q: Record<string, unknown> = {
    select: () => q,
    update: (p: Linha) => { patch = p; return q },
    eq: (c: string, v: unknown) => { linhas = linhas.filter(l => l[c] === v); return q },
    in: (c: string, v: unknown[]) => { linhas = linhas.filter(l => v.includes(l[c])); return q },
    is: (c: string) => { linhas = linhas.filter(l => l[c] == null); return q },
    lt: (c: string, v: number) => { linhas = linhas.filter(l => (l[c] as number) < v); return q },
    gt: (c: string, v: number) => { linhas = linhas.filter(l => (l[c] as number) > v); return q },
    or: (f: string) => {
      const pares = [...f.matchAll(/lot_id\.eq\.([^,]+),amount\.eq\.([\d.]+)/g)]
      linhas = linhas.filter(l => pares.some(p => l.lot_id === p[1] && l.amount === Number(p[2]))); return q
    },
    order: (c: string, o: { ascending: boolean }) => { linhas = [...linhas].sort((a, b) => ((a[c] as number) - (b[c] as number)) * (o.ascending ? 1 : -1)); return q },
    limit: (n: number) => { linhas = linhas.slice(0, n); return q },
    maybeSingle: () => Promise.resolve({ data: linhas[0] ?? null, error: null }),
    then: (ok: (r: unknown) => unknown) => { if (patch) linhas.forEach(l => Object.assign(l, patch)); return Promise.resolve({ data: linhas.map(l => ({ ...l })), error: null }).then(ok) },
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({
  from: tabela,
  auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@teste.invalid`, user_metadata: h.metas[id] ?? {} } }, error: null }) } },
}) }))
vi.mock('@/lib/emails/send-email', () => ({ sendEmail: async (m: { to: string; subject: string; text: string }) => { if (h.falhar) throw new Error('smtp'); h.enviados.push(m) } }))

import { avisarCancelamento, avisarLanceSuperado, avisarVencedores } from './auction-emails'

const lance = (id: string, user_id: string, amount: number, x: Linha = {}): Linha => ({ id, lot_id: 'L1', user_id, amount, outbid_notified_at: null, winner_notified_at: null, ...x })
beforeEach(() => {
  h.enviados.length = 0; h.metas = {}; h.falhar = false
  h.db = {
    auction_events: [{ id: 'E1', slug: 'leilao-x', title: 'Leilão X', title_es: 'Remate X', status: 'live', organizer: 'Leiloeira Y', organizer_contact: '(34) 3333-0000' }],
    auction_lots: [
      { id: 'L1', auction_id: 'E1', lot_number: '01', title: 'Touro', title_es: 'Toro', current_bid: 1100 },
      { id: 'L2', auction_id: 'E1', lot_number: '02', title: 'Vaca', title_es: null, current_bid: 0 },
    ],
    auction_lot_bids: [lance('b1', 'ana', 1000), lance('b2', 'beto', 1100)],
    profiles: [{ id: 'ana', country: 'Brasil' }, { id: 'beto', country: 'Argentina' }],
  }
})

describe('avisarLanceSuperado', () => {
  it('avisa quem tinha o maior lance, uma vez só', async () => {
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('enviado')
    expect(h.enviados).toHaveLength(1)
    expect(h.enviados[0].to).toBe('ana@teste.invalid')
    expect(h.enviados[0].subject).toBe('Seu lance foi superado no LOTE 01 — Touro')
    expect(h.enviados[0].text).toContain('/leiloes/leilao-x')
    expect(h.enviados[0].text).not.toContain('beto')
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('avisado-ha-pouco')
    expect(h.enviados).toHaveLength(1)
  })
  it('não aceita lance de outra pessoa, nem o primeiro lance do lote', async () => {
    expect(await avisarLanceSuperado('b2', 'ana')).toBe('nao-se-aplica')
    expect(await avisarLanceSuperado('b1', 'ana')).toBe('nao-se-aplica')
    expect(h.enviados).toHaveLength(0)
  })
  it('disputa rápida: um aviso a cada 30 minutos por lote', async () => {
    await avisarLanceSuperado('b2', 'beto')
    h.db.auction_lot_bids.push(lance('b3', 'ana', 1200), lance('b4', 'beto', 1300))
    expect(await avisarLanceSuperado('b4', 'beto')).toBe('avisado-ha-pouco')
    h.db.auction_lot_bids[0].outbid_notified_at = new Date(Date.now() - 31 * 60_000).toISOString()
    expect(await avisarLanceSuperado('b4', 'beto')).toBe('enviado')
  })
  it('não avisa quem já cobriu, quem desligou, nem leilão que não está ao vivo', async () => {
    h.metas.ana = { notify_bid_email: false }
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('desligado')
    h.metas = {}
    h.db.auction_events[0].status = 'closed'
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('nao-se-aplica')
    h.db.auction_events[0].status = 'live'
    h.db.auction_lot_bids.push(lance('b3', 'ana', 1200))
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('nao-se-aplica')
  })
  it('falha no e-mail não lança, e a pessoa ainda é avisada na próxima', async () => {
    h.falhar = true
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('falhou')
    h.falhar = false
    expect(await avisarLanceSuperado('b2', 'beto')).toBe('enviado')
  })
  it('conta bloqueada não recebe aviso', async () => {
    h.db.user_secrets = [{ id: 'ana', is_blocked: true }]
    expect(await avisarLanceSuperado('b2', 'beto')).not.toBe('enviado')
    expect(h.enviados).toHaveLength(0)
  })
})

describe('avisarVencedores', () => {
  it('leilão ao vivo ou cancelado não avisa ninguém', async () => {
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 0, falhas: 0 })
    h.db.auction_events[0].status = 'cancelled'
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 0, falhas: 0 })
  })
  it('avisa só o maior lance, no idioma da pessoa, e não repete', async () => {
    h.db.auction_events[0].status = 'closed'
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 1, falhas: 0 })
    expect(h.enviados[0]).toMatchObject({ to: 'beto@teste.invalid', subject: 'Tu puja fue la más alta en el LOTE 01 — Toro' })
    expect(h.enviados[0].text).toContain('(34) 3333-0000')
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 0, falhas: 0 })
  })
  it('conta bloqueada não recebe e-mail de vencedor', async () => {
    h.db.user_secrets = [{ id: 'beto', is_blocked: true }]
    h.db.auction_events[0].status = 'closed'
    await avisarVencedores(['E1'])
    expect(h.enviados).toHaveLength(0)
  })
  it('junta os lotes da mesma pessoa em um e-mail', async () => {
    h.db.auction_events[0].status = 'closed'
    h.db.auction_lots[1].current_bid = 500
    h.db.auction_lot_bids.push(lance('b9', 'beto', 500, { lot_id: 'L2' }))
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 1, falhas: 0 })
    expect(h.enviados[0].text).toMatch(/LOTE 01[\s\S]*LOTE 02/)
  })
  it('se o e-mail falha, tenta de novo na próxima', async () => {
    h.db.auction_events[0].status = 'closed'
    h.falhar = true
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 0, falhas: 1 })
    h.falhar = false
    expect(await avisarVencedores(['E1'])).toEqual({ enviados: 1, falhas: 0 })
  })
})

describe('avisarCancelamento', () => {
  it('avisa cada pessoa uma vez, só se o leilão foi cancelado', async () => {
    expect(await avisarCancelamento(['E1'])).toEqual({ enviados: 0, falhas: 0 })
    h.db.auction_events[0].status = 'cancelled'
    h.db.auction_lot_bids.push(lance('b3', 'ana', 1200))
    expect(await avisarCancelamento(['E1'])).toEqual({ enviados: 2, falhas: 0 })
    expect(h.enviados.map(e => [e.to, e.subject])).toEqual([['ana@teste.invalid', 'Leilão cancelado: Leilão X'], ['beto@teste.invalid', 'Remate cancelado: Remate X']])
    expect(await avisarCancelamento(['E1'])).toEqual({ enviados: 0, falhas: 0 })
  })
  it('se o e-mail falha, tenta de novo na próxima; conta bloqueada não recebe', async () => {
    h.db.auction_events[0].status = 'cancelled'; h.db.user_secrets = [{ id: 'beto', is_blocked: true }]
    h.falhar = true
    expect(await avisarCancelamento(['E1'])).toEqual({ enviados: 0, falhas: 1 })
    h.falhar = false
    expect(await avisarCancelamento(['E1'])).toEqual({ enviados: 1, falhas: 0 })
  })
})
