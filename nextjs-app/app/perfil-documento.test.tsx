// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const updateProfile = vi.hoisted(() => vi.fn().mockResolvedValue({}))
const consulta: any = new Proxy({}, {
  get: (_, k) => k === 'auth' ? consulta : k === 'then' ? (ok: any) => Promise.resolve({ data: null }).then(ok) : () => consulta,
})
vi.mock('@/lib/supabase', () => ({ updateProfile, getSupabase: () => consulta, safeFileExt: () => 'png' }))
vi.mock('@/lib/supabase-panel', () => ({ resendVerificationEmail: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))

import { ProfileTab } from './(public)/painel/_components/ProfileTab'

const abrir = (perfil = {}) => render(<ProfileTab user={{ id: 'u1', email: 'a@b.c', email_confirmed_at: 'x', profile: { name: 'Maria Teste', country: 'BR', ...perfil } }} />)
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar Perfil' }))
const doc = () => screen.getByLabelText('CPF / CNPJ')

describe('CPF/CNPJ no perfil', () => {
  beforeEach(() => updateProfile.mockClear())
  afterEach(cleanup)

  it('recusa CPF falso e mostra o motivo no campo', async () => {
    abrir()
    fireEvent.change(doc(), { target: { value: '111.111.111-11' } })
    salvar()
    expect((await screen.findByRole('alert')).textContent).toMatch(/CPF ou CNPJ inválido/)
    expect(updateProfile).not.toHaveBeenCalled()
  })
  it('salva CPF válido só com os dígitos', async () => {
    abrir()
    fireEvent.change(doc(), { target: { value: '529.982.247-25' } })
    salvar()
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith('u1', expect.objectContaining({ document_number: '52998224725' })))
  })
  it('sem documento, com documento antigo ou fora do Brasil, não trava o resto do perfil', async () => {
    for (const p of [{}, { document_number: '11111111111' }]) {
      abrir(p); salvar()
      await waitFor(() => expect(updateProfile).toHaveBeenCalled())
      updateProfile.mockClear(); cleanup()
    }
    abrir({ country: 'AR' })
    fireEvent.change(doc(), { target: { value: '20-1234' } })
    salvar()
    await waitFor(() => expect(updateProfile).toHaveBeenCalled())
  })
})
