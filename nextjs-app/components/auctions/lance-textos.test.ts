import { expect, it } from 'vitest'
import { translateBidError } from './lance-textos'

it('freio de lances em sequência tem aviso próprio nas duas línguas', () => {
  const erro = 'O preço deste lote subiu muito em poucos minutos. Lance deve ser de no máximo 31500.00'
  expect(translateBidError(erro, 'pt')).toMatch(/poucos minutos\. Por enquanto o lance máximo é .*31\.500/)
  expect(translateBidError(erro, 'es')).toMatch(/puja máxima es .*31\.500/)
  expect(translateBidError('Lance deve ser de no máximo 100', 'pt')).toMatch(/zero a mais/)
})
