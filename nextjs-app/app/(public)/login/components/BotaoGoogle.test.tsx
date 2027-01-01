// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ redirect: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/supabase', () => ({ loginWithGoogleIdToken: vi.fn(), loginWithGoogle: m.redirect }))

import { BotaoGoogle } from './BotaoGoogle'

afterEach(cleanup)

it('no iPhone vai direto pra página do Google e, ao voltar dela, o botão não fica travado', async () => {
  m.redirect.mockResolvedValue(undefined)
  const alerta = vi.fn()
  render(<BotaoGoogle onSetAlert={alerta} />)
  const botao = screen.getByRole('button')
  fireEvent.click(botao)
  await waitFor(() => expect(m.redirect).toHaveBeenCalledTimes(1))
  expect(document.querySelector('script[src*="accounts.google.com"]')).toBeNull()
  expect(botao).toBeDisabled()
  act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
  expect(botao).toBeEnabled()
  expect(alerta).not.toHaveBeenCalledWith(expect.anything(), 'error')
})
