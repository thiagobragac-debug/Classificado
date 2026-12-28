import { describe, expect, it } from 'vitest'
import { telefoneParaWhatsApp, whatsappDigitado } from './telefone-whatsapp'

describe('telefoneParaWhatsApp', () => {
  it.each([
    ['(34) 99999-1234', 'Brasil', '5534999991234'],
    ['(34) 99999-1234', 'BR', '5534999991234'],
    ['11 2345-6789', 'AR', '5491123456789'],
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

it.each([
  ['(34) 99999-1234', '5534999991234'],
  ['+598 99 123 456', '59899123456'],
  ['+5534999991234', '5534999991234'],
  ['34 9999', null],
])('whatsappDigitado: %s vira %s, e reabrir com + não muda o número', (telefone, esperado) => {
  expect(whatsappDigitado(telefone)).toBe(esperado)
  if (esperado) expect(whatsappDigitado(`+${esperado}`)).toBe(esperado)
})
