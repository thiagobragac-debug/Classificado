// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TraduzirAnuncio } from './TraduzirAnuncio'

const g = globalThis as { Translator?: unknown }
afterEach(() => { cleanup(); delete g.Translator })
const tela = () => render(<><h1 data-traduzir>Vaca</h1><div data-traduzir><p>Boa <b>de leite</b></p></div><TraduzirAnuncio urlEmPortugues="https://x.br/anuncio/a" /></>)

it('sem tradutor no navegador, oferece o Google com a página em português', () => {
  tela()
  expect(screen.getByRole('link').getAttribute('href')).toContain('u=https%3A%2F%2Fx.br%2Fanuncio%2Fa')
})
it('com tradutor, troca só os textos e mantém a formatação', async () => {
  g.Translator = { availability: async () => 'available', create: async () => ({ translate: async (t: string) => ` [${t.trim()}]` }) }
  tela()
  const botao = await screen.findByRole('button')
  await act(async () => { fireEvent.click(botao) })
  expect(document.querySelector('h1')!.textContent).toBe('[Vaca]')
  expect(document.querySelector('p')!.innerHTML).toBe('[Boa] <b>[de leite]</b>')
  expect(screen.getByRole('status').textContent).toBe('Traducción automática del portugués.')
})
it('se falhar no meio, o anúncio fica como estava', async () => {
  let n = 0
  g.Translator = { availability: async () => 'available', create: async () => ({ translate: async (t: string) => { if (n++) throw new Error('x'); return `[${t}]` } }) }
  tela()
  const botao = await screen.findByRole('button')
  await act(async () => { fireEvent.click(botao) })
  expect(document.querySelector('h1')!.textContent).toBe('Vaca')
  expect(screen.getByRole('link')).toBeTruthy()
})
