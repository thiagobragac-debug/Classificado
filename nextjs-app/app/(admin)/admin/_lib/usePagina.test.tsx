// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { paginaAcabou, usePagina } from './usePagina'

describe('usePagina', () => {
  it('mudar o filtro volta à página 1 sem passar pela combinação errada', () => {
    const vistos: string[] = []
    const { result, rerender } = renderHook(({ f }) => {
      const r = usePagina(f)
      vistos.push(`${f}:${r[0]}`)
      return r
    }, { initialProps: { f: 'todos' } })
    act(() => result.current[1](3))
    expect(result.current[0]).toBe(3)
    vistos.length = 0
    rerender({ f: 'pendentes' })
    expect(result.current[0]).toBe(1)
    // O último desenho, o único que chega aos efeitos e à busca, já é o da página 1.
    expect(vistos.at(-1)).toBe('pendentes:1')
  })
  it('reconhece a página que ficou vazia', () => {
    expect(paginaAcabou(2, [])).toBe(true)
    expect(paginaAcabou(2, null, { code: 'PGRST103' })).toBe(true)
    expect(paginaAcabou(2, null, { code: '42501' })).toBe(false)
    expect(paginaAcabou(1, [])).toBe(false)
    expect(paginaAcabou(2, [1])).toBe(false)
  })
})
