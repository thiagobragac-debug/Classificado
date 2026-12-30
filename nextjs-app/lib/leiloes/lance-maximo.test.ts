import { expect, it } from 'vitest'
import { lanceMaximo, lancesRapidos } from './lance-minimo'

it('barra o zero a mais sem impedir a disputa', () => {
  expect(lanceMaximo(20_000, 5_000, 500)).toBe(30_000)
  expect(lanceMaximo(null, 0, 0)).toBe(10_000)
  expect(lanceMaximo(100, 50, 1_000)).toBe(10_100)
  expect(lanceMaximo(null, 300, 50)).toBe(1_300)
})
it('os botões prontos sempre cabem no teto', () => {
  for (const [a, i, p] of [[null, 0, 0], [null, 0, 5_000], [900, 100, 0], [48_000, 0, 0], [0, 80_000, 20_000]] as const)
    expect(Math.max(...lancesRapidos(a, i, p))).toBeLessThanOrEqual(lanceMaximo(a, i, p))
})
