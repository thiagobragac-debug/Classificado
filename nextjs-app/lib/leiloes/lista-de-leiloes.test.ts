import { describe, expect, it } from 'vitest'
import { ordenarLeiloes, periodoDoFiltro } from './lista-de-leiloes'

describe('lista de leilões', () => {
  it('o mês vale no horário de Brasília', () => {
    expect(periodoDoFiltro('2026-12')).toEqual({ de: '2026-12-01T03:00:00.000Z', ate: '2027-01-01T03:00:00.000Z' })
    expect(periodoDoFiltro('2026-12-05')).toEqual({ de: '2026-12-05T03:00:00.000Z' })
    for (const v of [undefined, '', '2026-13', '2026-00', '2026-12-40', 'abc', "2026-12'--"]) expect(periodoDoFiltro(v)).toEqual({})
  })
  it('ao vivo, próximos em ordem e encerrados do mais novo para o mais antigo', () => {
    const l = [['closed', '2026-01-01'], ['scheduled', '2027-03-01'], ['closed', '2026-06-01'], ['live', '2026-12-30'], ['scheduled', '2027-01-01']]
    expect(ordenarLeiloes(l.map(([status, date]) => ({ status, date }))).map(e => e.date)).toEqual(['2026-12-30', '2027-01-01', '2027-03-01', '2026-06-01', '2026-01-01'])
  })
})
