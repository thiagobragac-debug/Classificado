import { expect, it } from 'vitest'
import { fimDoLeilao, terminoPorExtenso } from './termino'

it('usa o término informado; sem ele, estima 4 horas', () => {
  expect(fimDoLeilao({ date: '2030-12-14T23:00:00Z', ends_at: '2030-12-15T01:30:00Z' }).toISOString()).toBe('2030-12-15T01:30:00.000Z')
  expect(fimDoLeilao({ date: '2030-12-14T23:00:00Z' }).toISOString()).toBe('2030-12-15T03:00:00.000Z')
})
it('escreve o término no horário de Brasília', () => {
  expect(terminoPorExtenso('2030-12-15T01:30:00Z', 'pt')).toBe('Termina em 14 de dezembro de 2030, às 22h30 (Brasília)')
  expect(terminoPorExtenso('2030-12-15T01:00:00Z', 'es')).toBe('Termina el 14 de diciembre de 2030, a las 22:00 (Brasilia)')
  expect(terminoPorExtenso(null, 'pt')).toBeNull()
})
