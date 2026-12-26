import { describe, it, expect } from 'vitest'
import { consultaDeBusca } from './busca-texto'

describe('consultaDeBusca', () => {
  it('ignora acentos e maiúsculas', () => {
    expect(consultaDeBusca('Égua')).toBe('egua')
    expect(consultaDeBusca('sêmen')).toBe(consultaDeBusca('SEMEN'))
  })
  it('busca singular e plural de -ão', () => {
    expect(consultaDeBusca('ração')).toBe('(racao | racoes)')
    expect(consultaDeBusca('caminhões')).toBe('(caminhoes | caminhao)')
  })
  it('exige todas as palavras', () => {
    expect(consultaDeBusca('fazenda goiás')).toBe('fazenda & goias')
  })
  it('não deixa passar operadores nem quebra com lixo', () => {
    expect(consultaDeBusca("a' | !b:* <-> (c")).toBe('a & b & c')
    expect(consultaDeBusca('()&|!')).toBe('')
  })
})
