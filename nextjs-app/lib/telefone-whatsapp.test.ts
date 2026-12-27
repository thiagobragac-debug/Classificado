import { describe, expect, it } from 'vitest'
import { telefoneParaWhatsApp } from './telefone-whatsapp'

describe('telefoneParaWhatsApp', () => {
  it.each([
    ['(34) 99999-1234', 'Brasil', '5534999991234'],
    ['+55 34 99999-1234', 'Brasil', '5534999991234'],
    ['034 99999-1234', 'Brasil', '5534999991234'],
    ['11 2345-6789', 'Argentina', '5491123456789'],
    ['+54 9 11 2345-6789', 'Argentina', '5491123456789'],
    ['099 123 456', 'Uruguai', '59899123456'],
    ['0981 123 456', 'Paraguai', '595981123456'],
    ['+595 981 123456', 'Paraguai', '595981123456'],
    ['12345', 'Brasil', null],
    ['', 'Paraguai', null],
  ])('%s (%s) vira %s', (telefone, pais, esperado) => {
    expect(telefoneParaWhatsApp(telefone, pais)).toBe(esperado)
  })
})
