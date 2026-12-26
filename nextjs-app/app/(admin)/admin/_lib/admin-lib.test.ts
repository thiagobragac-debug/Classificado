import { describe, it, expect } from 'vitest'
import { escaparCsv, montarCsv } from './csv'
import { buscarTudo, contemParaOr, emLotes, intervaloPagina } from './listagem'
import { normalizarVideoDoLote } from './video'

describe('csv', () => {
  it('escapa aspas e mantém vírgula, # e quebra de linha dentro da célula', () => {
    expect(escaparCsv('Trator "novo", #1\nok')).toBe('"Trator ""novo"", #1\nok"')
  })
  it('neutraliza fórmula em texto, mas não mexe em número', () => {
    for (const s of ['=1+1', '+55', '-2', '@x', ' =1', '\t=1']) expect(escaparCsv(s)).toBe(`"'${s}"`)
    expect(escaparCsv(-5)).toBe('"-5"')
    expect(escaparCsv(null)).toBe('""')
  })
  it('monta cabeçalho e linhas', () => {
    expect(montarCsv(['a', 'b'], [['x', 1]])).toBe('"a","b"\r\n"x","1"')
  })
})

describe('listagem', () => {
  it('mostra 0 a 0 sem resultados', () => {
    expect(intervaloPagina(1, 15, 0)).toEqual({ de: 0, ate: 0 })
    expect(intervaloPagina(2, 15, 20)).toEqual({ de: 16, ate: 20 })
  })
  it('põe a busca entre aspas para o .or()', () => {
    expect(contemParaOr('a,b(c)')).toBe('"%a,b(c)%"')
    expect(contemParaOr('a"b\\')).toBe('"%a\\"b\\\\%"')
  })
  it('lê além de 1000 linhas', async () => {
    const base = Array.from({ length: 2300 }, (_, i) => i)
    const r = await buscarTudo(async (de, ate) => ({ data: base.slice(de, ate + 1), error: null }))
    expect(r).toEqual(base)
  })
  it('propaga o erro da consulta', async () => {
    await expect(buscarTudo(async () => ({ data: null, error: { message: 'falhou' } }))).rejects.toThrow('falhou')
  })
  it('divide em lotes', () => {
    expect(emLotes([1, 2, 3], 2)).toEqual([[1, 2], [3]])
  })
})

describe('vídeo do lote', () => {
  it('aceita YouTube e arquivo direto, recusa o resto', () => {
    expect(normalizarVideoDoLote('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(normalizarVideoDoLote('https://x.com/a.mp4?t=1')).toBe('https://x.com/a.mp4?t=1')
    expect(normalizarVideoDoLote('https://vimeo.com/123')).toBeNull()
  })
})
