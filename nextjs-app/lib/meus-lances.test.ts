import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/supabase', () => ({ getSession: vi.fn(), getSupabase: vi.fn() }))
import { agruparLances, type LinhaLance } from './meus-lances'

const linha = (lote: string, valor: number, atual: number, status: string, quando = '2026-12-28T10:00:00Z'): LinhaLance => ({
  lot_id: lote, amount: valor, created_at: quando,
  auction_lots: { lot_number: lote, title: 'Touro', title_es: null, image: null, current_bid: atual, auction_events: { slug: 's', title: 'L', title_es: null, status, organizer: null, organizer_contact: null } },
})

describe('agruparLances', () => {
  it('um item por lote, com o maior lance da pessoa', () => {
    const r = agruparLances([linha('1', 1000, 1200, 'live'), linha('1', 1200, 1200, 'live'), linha('1', 1100, 1200, 'live')])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ meuMaior: 1200, atual: 1200, situacao: 'vencendo' })
  })
  it.each([
    ['live', 1000, 'superado'], ['live', 1200, 'vencendo'], ['closed', 1200, 'maior'], ['closed', 1000, 'nao_foi_o_maior'],
    ['cancelled', 1200, 'cancelado'], ['scheduled', 1200, 'pausado'],
  ])('leilão %s com lance %d vira %s', (status, valor, situacao) => {
    expect(agruparLances([linha('1', valor, 1200, status)])[0].situacao).toBe(situacao)
  })
  it('põe na frente o que ainda dá para disputar', () => {
    const r = agruparLances([linha('a', 5, 5, 'closed', '2026-12-28T12:00:00Z'), linha('b', 5, 5, 'live'), linha('c', 4, 5, 'live')])
    expect(r.map(x => x.loteId)).toEqual(['c', 'b', 'a'])
  })
  it('ignora lote que a pessoa não pode mais ver', () => {
    expect(agruparLances([{ lot_id: 'x', amount: 1, created_at: '', auction_lots: null }])).toEqual([])
  })
})
