import { describe, expect, it } from 'vitest'
import { precoDoAnuncio } from './preco'
import { encerraSozinhoEm, precisaDeNovoTermino } from './reabrir-leilao'
import { emLista, mudouDesdeADenuncia } from './retrato-denuncia'

describe('preço do anúncio', () => {
  it('sem preço não vira R$ 0,00', () => {
    for (const vazio of [null, undefined, 0, '']) expect(precoDoAnuncio(vazio, 'BRL')).toBe('Sem preço informado')
    expect(precoDoAnuncio(1500, 'BRL')).toBe('R$ 1.500,00')
  })
})

describe('reabrir leilão', () => {
  const agora = new Date('2026-12-31T12:00:00Z')
  it('sem término, o prazo é 48 h depois do início', () => {
    expect(encerraSozinhoEm({ date: '2026-12-29T12:00:00Z', ends_at: null }).toISOString()).toBe('2026-12-31T12:00:00.000Z')
  })
  it.each([
    [{ date: '2026-12-30T00:00:00Z', ends_at: '2026-12-31T10:00:00Z' }, 'scheduled', true],
    [{ date: '2026-12-30T00:00:00Z', ends_at: '2026-12-31T10:00:00Z' }, 'live', true],
    [{ date: '2026-12-29T12:00:00Z', ends_at: null }, 'scheduled', true],
    [{ date: '2026-12-30T00:00:00Z', ends_at: null }, 'scheduled', false],
    [{ date: '2026-12-20T00:00:00Z', ends_at: '2027-01-02T00:00:00Z' }, 'scheduled', false],
    [{ date: '2026-12-20T00:00:00Z', ends_at: null }, 'closed', false],
    [{ date: '2026-12-20T00:00:00Z', ends_at: null }, 'cancelled', false],
  ])('%o para %s: pede novo término = %s', (leilao, status, pede) => expect(precisaDeNovoTermino(leilao, status, agora)).toBe(pede))
})

describe('o que mudou depois da denúncia', () => {
  const antes = { title_pt: 'Touro', description: 'Bom  touro', price: 100, images: ['a', 'b'] }
  it('igual, mesmo com espaços e número em texto: nada mudou', () => {
    expect(mudouDesdeADenuncia(antes, { ...antes, description: 'Bom touro ', price: '100.00' })).toEqual([])
  })
  it('aponta cada campo trocado, inclusive a ordem das fotos', () => {
    expect(mudouDesdeADenuncia(antes, { title_pt: 'Vaca', description: 'x', price: null, images: ['b', 'a'] })).toEqual(['título', 'texto', 'preço', 'fotos'])
  })
  it('denúncia antiga, sem cópia ou com cópia incompleta: não acusa mudança', () => {
    expect(mudouDesdeADenuncia(undefined, antes)).toEqual([])
    expect(mudouDesdeADenuncia(antes, null)).toEqual([])
    expect(mudouDesdeADenuncia({ title_pt: 'Touro' }, antes)).toEqual([])
  })
  it('moeda ou vídeo trocado também conta', () => {
    expect(mudouDesdeADenuncia({ ...antes, currency: 'BRL', video_url: null }, { ...antes, currency: 'USD', video_url: 'v' })).toEqual(['preço', 'vídeo'])
  })
  it('junta em português', () => {
    expect([emLista(['título']), emLista(['título', 'texto', 'preço'])]).toEqual(['título', 'título, texto e preço'])
  })
})
