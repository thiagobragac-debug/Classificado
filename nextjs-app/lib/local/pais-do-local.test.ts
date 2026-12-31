import { expect, it } from 'vitest'
import { siglaDoPais } from './pais-do-local'

it.each([
  ['Soriano, Uruguay', 'UY'], ['Prado, Uruguai', 'UY'], ['San Nicolás, Argentina', 'AR'], ['Armstrong (Argentina)', 'AR'],
  ['Santa Cruz - Bolívia', 'BO'], ['Mariano Roque Alonso, Paraguay', 'PY'],
  ['Uruguaiana, RS', 'BR'], ['Não-Me-Toque, RS', 'BR'], ['São Paulo, Brasil', 'BR'], ['', 'BR'], [undefined, 'BR'],
])('%s fica em %s', (local, sigla) => expect(siglaDoPais(local)).toBe(sigla))
