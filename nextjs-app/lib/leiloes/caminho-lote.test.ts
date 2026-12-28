import { expect, it } from 'vitest'
import { acharLote, caminhoDoLote, slugDoLote } from './caminho-lote'

const l = (id: string, lot_number: string) => ({ id, lot_number })

it('monta o endereço a partir do número, com ou sem a palavra lote', () => {
  expect(['01', 'Lote 01', '01A', '10/B', 'Lote  Único'].map(slugDoLote)).toEqual(['lote-01', 'lote-01', 'lote-01a', 'lote-10-b', 'lote-unico'])
})

it('número repetido ou vazio usa o id, e os dois caminhos levam ao lote certo', () => {
  const lotes = [l('a', '01'), l('b', 'Lote 01'), l('c', '02'), l('d', '')]
  expect(lotes.map(x => caminhoDoLote('x', x, lotes))).toEqual(['/leiloes/x/a', '/leiloes/x/b', '/leiloes/x/lote-02', '/leiloes/x/d'])
  for (const x of lotes) expect(acharLote(lotes, caminhoDoLote('x', x, lotes).split('/').pop()!)?.id).toBe(x.id)
  expect(acharLote(lotes, 'LOTE-02')?.id).toBe('c')
  expect(acharLote(lotes, 'lote-99')).toBeUndefined()
})
