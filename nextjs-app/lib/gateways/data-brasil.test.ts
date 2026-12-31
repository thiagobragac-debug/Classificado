import { expect, it } from 'vitest'
import { inicioDoDiaNoBrasil } from './data-brasil'
import { somarCiclo } from '@/lib/datas/somar-meses'

it('quem renova no dia 1º continua no dia 1º, e não cai para o fim do mês anterior', () => {
  const fim = inicioDoDiaNoBrasil('2027-03-01T00:00:00Z')
  expect(fim).toBe('2027-03-01T03:00:00.000Z')
  expect(somarCiclo(new Date(fim), 'monthly', 1, '2027-01-01T15:00:00Z').toISOString()).toBe('2027-04-01T03:00:00.000Z')
})
it('data que já vem com hora não muda', () => expect(inicioDoDiaNoBrasil('2027-03-01T14:30:00Z')).toBe('2027-03-01T14:30:00.000Z'))
