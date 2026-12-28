import { describe, it, expect } from 'vitest'
import { documentoValido } from './documento'

describe('documentoValido', () => {
  it('aceita CPF e CNPJ corretos, com ou sem pontuação', () => {
    expect(documentoValido('529.982.247-25')).toBe(true)
    expect(documentoValido('11144477735')).toBe(true)
    expect(documentoValido('11.222.333/0001-81')).toBe(true)
  })
  it('recusa repetidos, dígito errado, tamanho errado e vazio', () => {
    for (const v of ['11111111111', '00000000000000', '52998224724', '11222333000180', '123', '', null, undefined]) {
      expect(documentoValido(v)).toBe(false)
    }
  })
})
