import { describe, expect, it } from 'vitest'
import { somarCiclo, somarMeses } from './somar-meses'

// Meio-dia UTC = 9h em Brasília: mesma data nos dois.
const d = (s: string) => new Date(`${s}T12:00:00Z`)
const dia = (x: Date) => x.toISOString().slice(0, 10)

describe('somarMeses', () => {
  it.each([
    ['2027-01-31', 1, '2027-02-28'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2027-03-31', 1, '2027-04-30'],
    ['2027-01-15', 1, '2027-02-15'],
    ['2026-12-30', 1, '2027-01-30'],
    ['2027-03-31', -1, '2027-02-28'],
    ['2028-02-29', 12, '2029-02-28'],
  ])('%s %+d mês(es) = %s', (de, n, para) => expect(dia(somarMeses(d(de), n))).toBe(para))

  it('quem assinou no dia 31 volta ao dia 31 depois de fevereiro', () => {
    const inicio = d('2027-01-31')
    let fim = somarCiclo(inicio, 'monthly', 1, inicio)
    const datas = [dia(fim)]
    for (let i = 0; i < 3; i++) datas.push(dia(fim = somarCiclo(fim, 'monthly', 1, inicio)))
    expect(datas).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'])
  })

  it('a âncora não puxa quem não está no fim do mês', () => {
    expect(dia(somarMeses(d('2027-02-10'), 1, d('2027-01-31')))).toBe('2027-03-10')
  })

  it('conta no calendário de Brasília e mantém a hora', () => {
    // 31/01 às 22h em Brasília já é 01/02 em UTC.
    expect(somarMeses(new Date('2027-02-01T01:00:00Z'), 1).toISOString()).toBe('2027-03-01T01:00:00.000Z')
  })

  it('soma ano no ciclo anual', () => expect(dia(somarCiclo(d('2026-12-30'), 'annual'))).toBe('2027-12-30'))
})
