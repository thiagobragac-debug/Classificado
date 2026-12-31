// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const updateProfile = vi.hoisted(() => vi.fn().mockResolvedValue({}))
const consulta: any = new Proxy({}, {
  get: (_, k) => k === 'auth' ? consulta : k === 'then' ? (ok: any) => Promise.resolve({ data: null }).then(ok) : () => consulta,
})
const atualizarTela = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: atualizarTela }) }))
vi.mock('@/lib/supabase', () => ({ updateProfile, getSupabase: () => consulta, safeFileExt: () => 'png' }))
vi.mock('@/lib/supabase-panel', () => ({ resendVerificationEmail: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))

import { ProfileTab } from './(public)/painel/_components/ProfileTab'
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'

const abrir = (perfil = {}) => render(<ConfirmProvider><ProfileTab user={{ id: 'u1', email: 'a@b.c', email_confirmed_at: 'x', profile: { name: 'Maria Teste', country: 'BR', ...perfil } }} /></ConfirmProvider>)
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

describe('selo de verificado e troca de nome', () => {
  beforeEach(() => updateProfile.mockClear())
  afterEach(cleanup)
  const nome = () => document.querySelector<HTMLInputElement>('[name="name"]')!

  it('avisa que o selo sai, e cancelar não salva', async () => {
    abrir({ kyc_status: 'approved' })
    fireEvent.change(nome(), { target: { value: 'Fazenda Famosa' } })
    salvar()
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByText('Cancelar'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(updateProfile).not.toHaveBeenCalled()
  })
  it('não pergunta quando só mudam maiúsculas, acentos ou espaços', async () => {
    abrir({ kyc_status: 'approved', name: 'José da Silva' })
    fireEvent.change(nome(), { target: { value: 'JOSE  da Silva' } })
    salvar()
    await waitFor(() => expect(updateProfile).toHaveBeenCalled())
    await waitFor(() => expect(atualizarTela).toHaveBeenCalled()) // nome ao lado e quadro do WhatsApp
  })
})

describe('WhatsApp no perfil', () => {
  beforeEach(() => updateProfile.mockClear())
  afterEach(cleanup)
  const fone = () => document.querySelector<HTMLInputElement>('[name="phone_whatsapp"]')!

  it('recusa número sem DDD e mostra o motivo no campo', async () => {
    for (const v of ['123', '99999-0000']) {
      abrir()
      fireEvent.change(fone(), { target: { value: v } })
      salvar()
      expect((await screen.findByRole('alert')).textContent).toMatch(/WhatsApp inválido/)
      expect(updateProfile).not.toHaveBeenCalled()
      cleanup()
    }
  })
  it('aceita número completo, vazio, de outro país e o antigo que não mudou', async () => {
    for (const [perfil, v] of [[{}, '(31) 99999-0000'], [{ phone_whatsapp: '31999990000' }, ''], [{ country: 'UY' }, '99123456'], [{ phone_whatsapp: '123' }, null]] as const) {
      abrir(perfil)
      if (v !== null) fireEvent.change(fone(), { target: { value: v } })
      salvar()
      await waitFor(() => expect(updateProfile).toHaveBeenCalled())
      updateProfile.mockClear(); cleanup()
    }
  })
})
