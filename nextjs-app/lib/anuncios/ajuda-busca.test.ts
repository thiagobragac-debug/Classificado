import { describe, expect, it } from 'vitest'
import { nomesParecidos, valorNaBusca } from './ajuda-busca'

describe('valorNaBusca', () => {
  it.each([
    ['R$ 5000', '5000'], ['5.000', '5000'], ['5 mil', '5000'], ['r$ 1.500.000,00', '1500000'], ['2 milhões', '2000000'],
    ['US$ 300', '300'], ['80 mil reais', '80000'], ['Gs. 900.000', '900000'],
  ])('%s é o valor %s', (texto, valor) => expect(valorNaBusca(texto)?.valor).toBe(valor))
  it('reconhece a moeda pelo sinal', () => expect(['R$ 10', 'US$ 10', 'Gs. 10', '10'].map(t => valorNaBusca(t)?.moeda)).toEqual(['BRL', 'USD', 'PYG', '']))
  it.each(['trator', 'trator 50000', 'mf 290', '', 'R$', '0', '4x4'])('%s não é um valor', texto => expect(valorNaBusca(texto)).toBeNull())
})

describe('nomesParecidos', () => {
  const nomes = ['Bovinos', 'Equinos', 'Máquinas', 'Aves', 'Ovinos', 'Imóveis Rurais']
  const achar = (t: string) => nomesParecidos(t, nomes, n => n)
  it.each([['bovinu', 'Bovinos'], ['maqinas', 'Máquinas'], ['equno', 'Equinos'], ['imoves', 'Imóveis Rurais']])('%s sugere %s', (t, n) => expect(achar(t)[0]).toBe(n))
  it('não sugere nada para palavra sem semelhança', () => expect([achar('geladeira'), achar('R$ 5000'), achar('')]).toEqual([[], [], []]))
})
