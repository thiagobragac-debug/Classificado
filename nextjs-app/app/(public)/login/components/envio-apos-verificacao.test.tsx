// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = 'chave'
  return { props: {} as Record<string, (v?: string) => void>, login: vi.fn(), reset: vi.fn(), google: vi.fn() }
})
vi.mock('@marsidev/react-turnstile', () => ({ Turnstile: (p: typeof m.props) => { m.props = p; return null } }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/supabase', () => ({ loginWithEmail: m.login, resetPassword: m.reset, loginWithGoogle: m.google }))
vi.mock('@/lib/supabase-panel', () => ({ resendVerificationEmail: vi.fn() }))

import { LoginForm } from './LoginForm'
import { ForgotPasswordForm } from './ForgotPasswordForm'

const alerta = vi.fn()
const escrever = (c: HTMLElement, id: string, value: string) => fireEvent.input(c.querySelector('#' + id)!, { target: { value } })
const abrirLogin = () => {
  const { container } = render(<LoginForm onSetAlert={alerta} onNavigateToForgot={() => {}} />)
  escrever(container, 'login-email', 'a@b.com'); escrever(container, 'login-password', 'segredo')
  fireEvent.submit(container.querySelector('form')!)
  return container
}
const botao = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button[type=submit]')!

beforeEach(() => { vi.clearAllMocks(); m.login.mockRejectedValue(new Error('Invalid login credentials')); m.reset.mockResolvedValue(undefined); m.google.mockReturnValue(new Promise(() => {})) })
afterEach(() => { cleanup(); vi.useRealTimers() })

it('um clique basta: espera a verificação e envia sozinho, uma vez só, com o texto atual', async () => {
  const c = abrirLogin()
  await waitFor(() => expect(botao(c)).toHaveTextContent('auth_verificando'))
  expect(botao(c)).toBeDisabled()
  expect(m.login).not.toHaveBeenCalled()
  escrever(c, 'login-email', 'corrigido@b.com')
  act(() => m.props.onSuccess('tok'))
  await waitFor(() => expect(m.login).toHaveBeenCalledWith('corrigido@b.com', 'segredo', 'tok'))
  // Senha errada: o token já foi gasto e nada é reenviado sem um novo clique.
  await waitFor(() => expect(botao(c)).toHaveTextContent('auth_login_btn'))
  act(() => m.props.onSuccess('tok2'))
  await new Promise(r => setTimeout(r, 50))
  expect(m.login).toHaveBeenCalledTimes(1)
  fireEvent.submit(c.querySelector('form')!)
  await waitFor(() => expect(m.login).toHaveBeenLastCalledWith('corrigido@b.com', 'segredo', 'tok2'))
})

it('verificação que não termina libera o botão e diz o que falta', async () => {
  const c = abrirLogin()
  await waitFor(() => expect(botao(c)).toBeDisabled())
  act(() => { m.props.onError(); m.props.onError() })
  expect(botao(c)).toBeEnabled()
  expect(alerta).toHaveBeenLastCalledWith(expect.stringContaining('Falta concluir'), 'error')
  act(() => m.props.onSuccess('tok'))
  await new Promise(r => setTimeout(r, 50))
  expect(m.login).not.toHaveBeenCalled()
})

it('sem resposta nenhuma, libera em 30 segundos', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const c = abrirLogin()
  await act(async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); vi.advanceTimersByTime(1) } })
  expect(botao(c)).toBeDisabled()
  act(() => { vi.advanceTimersByTime(30_000) })
  expect(botao(c)).toBeEnabled()
})

it('entrar com o Google desiste do envio por e-mail que estava esperando', async () => {
  const c = abrirLogin()
  await waitFor(() => expect(botao(c)).toBeDisabled())
  fireEvent.click(screen.getByText('auth_google'))
  act(() => m.props.onSuccess('tok'))
  await new Promise(r => setTimeout(r, 50))
  expect(m.login).not.toHaveBeenCalled()
  expect(m.google).toHaveBeenCalledWith('/painel')
})

it('voltar do Google pelo botão do navegador libera o botão', () => {
  abrirLogin()
  const g = screen.getByText('auth_google').closest('button')!
  fireEvent.click(g)
  expect(g).toBeDisabled()
  act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
  expect(g).toBeEnabled()
})

it('recuperar senha: também envia sozinho', async () => {
  const { container: c } = render(<ForgotPasswordForm onSetAlert={alerta} onBack={() => {}} />)
  escrever(c, 'forgot-email', 'a@b.com')
  fireEvent.submit(c.querySelector('form')!)
  await waitFor(() => expect(botao(c)).toHaveTextContent('auth_verificando'))
  act(() => m.props.onSuccess('tok'))
  await waitFor(() => expect(m.reset).toHaveBeenCalledWith('a@b.com', 'tok', 'pt'))
})
