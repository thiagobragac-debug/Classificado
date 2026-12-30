// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ updateUser: vi.fn(), signOut: vi.fn(async () => ({})), apagar: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('@/lib/seguranca/jwt-payload', () => ({ sessaoDoJwt: () => 's1' }))
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { updateUser: m.updateUser, signOut: m.signOut, getSession: async () => ({ data: { session: { access_token: 'x' } } }) },
    from: () => ({ delete: () => ({ eq: m.apagar }) }),
  }),
}))
import { ResetPasswordForm } from './ResetPasswordForm'

const enviar = (props: object) => {
  const onSuccess = vi.fn()
  const { container } = render(<ResetPasswordForm onSetAlert={() => {}} onSuccess={onSuccess} onBack={() => {}} {...props} />)
  for (const id of ['reset-password', 'reset-confirm-password']) fireEvent.input(container.querySelector('#' + id)!, { target: { value: 'Senha1234' } })
  fireEvent.submit(container.querySelector('form')!)
  return onSuccess
}
beforeEach(() => { vi.clearAllMocks(); m.updateUser.mockResolvedValue({ error: null }); m.apagar.mockResolvedValue({ error: null }); window.location.hash = '' })
afterEach(cleanup)

it('cadastro: cria a senha, continua conectado e vai para onde estava', async () => {
  const onSuccess = enviar({ origem: 'cadastro', destino: '#anunciar' })
  expect(screen.getByText('E-mail confirmado')).toBeInTheDocument()
  await waitFor(() => expect(window.location.hash).toBe('#anunciar'))
  expect(m.updateUser).toHaveBeenCalledWith({ password: 'Senha1234' })
  expect(m.signOut).not.toHaveBeenCalled()
  expect(onSuccess).not.toHaveBeenCalled()
})
it('cadastro em que a marca não saiu: segue para o login, sem ficar preso', async () => {
  m.apagar.mockResolvedValue({ error: { code: 'x' } })
  const onSuccess = enviar({ origem: 'cadastro', destino: '#anunciar' })
  await waitFor(() => expect(onSuccess).toHaveBeenCalled())
  expect(window.location.hash).toBe('')
})
it('recuperação de senha continua encerrando a sessão', async () => {
  const onSuccess = enviar({})
  await waitFor(() => expect(onSuccess).toHaveBeenCalled())
  expect(m.signOut).toHaveBeenCalled()
})
