// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React, { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ busca: 'ordem=price_asc', login: vi.fn(), salvar: vi.fn().mockResolvedValue({}), sair: vi.fn().mockResolvedValue(undefined) }))
const consulta: any = vi.hoisted(() => {
  const c: any = new Proxy({}, { get: (_, k) => k === 'auth' ? c : k === 'then' ? (ok: any) => Promise.resolve({ data: null }).then(ok) : () => c })
  return c
})
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/listagem', useSearchParams: () => new URLSearchParams(h.busca) }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => consulta, loginWithEmail: h.login, updateProfile: h.salvar, safeFileExt: () => 'png' }))
vi.mock('@/lib/supabase-panel', () => ({ resendVerificationEmail: vi.fn() }))
vi.mock('@/lib/dados/conta', () => ({ logout: h.sair }))
vi.mock('@/app/(public)/login/components/BotaoGoogle', () => ({ BotaoGoogle: () => null }))

import EditorDePagina from '@/components/EditorDePagina'
import ListagemPagination from '@/components/ads/ListagemPagination'
import { AdReportModal } from '@/components/ads/AdReportModal'
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmProvider'
import { LoginForm } from '@/app/(public)/login/components/LoginForm'
import { ProfileTab } from '@/app/(public)/painel/_components/ProfileTab'
import { ExcluirMinhaConta } from '@/app/(public)/painel/_components/ExcluirMinhaConta'

beforeEach(() => { vi.clearAllMocks(); h.busca = 'ordem=price_asc' })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('editor de páginas: abrir não muda nada, e digitar mantém caixas, cores e perguntas fechadas', () => {
  const html = '<div class="faq-section"><h2>Conta</h2><details class="faq-item"><summary>Como?</summary><div class="faq-answer" style="color:red"><p>Texto</p></div></details></div>'
  const mudou = vi.fn()
  function Tela() { const [v, setV] = useState(html); return <EditorDePagina rotulo="Conteúdo" value={v} onChange={x => { mudou(x); setV(x) }} /> }
  render(<Tela />)
  const caixa = screen.getByRole('textbox', { name: 'Conteúdo' })
  expect(caixa.querySelector('details')!.hasAttribute('open')).toBe(true) // aberta só para editar
  expect(mudou).not.toHaveBeenCalled()
  caixa.querySelector('p')!.textContent = 'Texto novo'
  fireEvent.input(caixa)
  expect(mudou).toHaveBeenLastCalledWith(html.replace('Texto', 'Texto novo'))
})

it('Próxima e Anterior levam a ordem que está na tela, inclusive logo depois de trocar', () => {
  const { container, rerender } = render(<ListagemPagination hasMore totalPages={3} />)
  const proxima = () => [...container.querySelectorAll('a')].pop()!.getAttribute('href')
  expect(proxima()).toBe('/listagem?ordem=price_asc&page=2')
  h.busca = 'ordem=price_desc&preco_max=500'
  rerender(<ListagemPagination hasMore totalPages={3} />)
  expect(proxima()).toContain('ordem=price_desc')
  expect(proxima()).toContain('preco_max=500')
})

it('denunciar: o Tab não sai da janela e o foco volta para o botão', async () => {
  // happy-dom não calcula a tela: sem isto todo elemento parece escondido.
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentNode } })
  function Tela() { const [a, setA] = useState(false); return <><button onClick={() => setA(true)}>Denunciar</button><AdReportModal adId="1" isOpen={a} onClose={() => setA(false)} /></> }
  render(<Tela />)
  const abrir = screen.getByText('Denunciar')
  abrir.focus(); fireEvent.click(abrir)
  const janela = await screen.findByRole('dialog')
  const ativos = [...janela.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea, select')]
  ativos[ativos.length - 1].focus()
  fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
  expect(document.activeElement).toBe(ativos[0])
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(document.activeElement).toBe(abrir))
})

it('confirmação: botões dizem o que fazem, e o segundo toque não passa para a tela de trás', async () => {
  function Tela() { const { confirm } = useConfirm(); return <button onClick={() => void confirm('Cancelar a assinatura?', 'Confirmação', { cancel: 'Manter plano', confirm: 'Cancelar assinatura' })}>Abrir</button> }
  const { container } = render(<ConfirmProvider><Tela /></ConfirmProvider>)
  fireEvent.click(screen.getByText('Abrir'))
  expect(await screen.findByText('Manter plano')).toBeInTheDocument()
  vi.useFakeTimers()
  fireEvent.click(screen.getByText('Cancelar assinatura'))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  const escudo = () => container.querySelector('div[aria-hidden="true"]')
  expect(escudo()).not.toBeNull()
  act(() => { vi.advanceTimersByTime(450) })
  expect(escudo()).toBeNull()
})

it('login: conta suspensa e excesso de tentativas têm explicação própria', async () => {
  const aviso = vi.fn()
  const { container } = render(<LoginForm onSetAlert={aviso} onNavigateToForgot={() => {}} />)
  const tentar = async (erro: object, texto: RegExp) => {
    h.login.mockRejectedValueOnce(Object.assign(new Error('User is banned'), erro))
    fireEvent.input(container.querySelector('#login-email')!, { target: { value: 'a@b.com' } })
    fireEvent.input(container.querySelector('#login-password')!, { target: { value: 'segredo' } })
    fireEvent.submit(container.querySelector('form')!)
    await waitFor(() => expect(aviso).toHaveBeenLastCalledWith(expect.stringMatching(texto), 'error'))
  }
  await tentar({ code: 'user_banned' }, /suspensa.*seguranca@/)
  await tentar({ status: 429, code: 'over_request_rate_limit' }, /Muitas tentativas/)
})

it('CEP: só passar pelo campo não apaga a rua; CEP novo sem rua também não', async () => {
  const buscar = vi.fn(async () => ({ json: async () => ({ logradouro: '', bairro: '', localidade: 'Uberaba', uf: 'MG' }) }))
  vi.stubGlobal('fetch', buscar)
  render(<ConfirmProvider><ProfileTab user={{ id: 'u', email: 'a@b.c', email_confirmed_at: 'x', profile: { name: 'Maria', country: 'BR', zip_code: '38000-000', street: 'Rua das Flores', neighborhood: 'Centro', city: 'Delta' } }} /></ConfirmProvider>)
  const campo = (n: string) => document.querySelector<HTMLInputElement>(`[name="${n}"]`)!
  fireEvent.blur(campo('zip_code'))
  expect(buscar).not.toHaveBeenCalled()
  fireEvent.change(campo('zip_code'), { target: { value: '38010-000' } })
  fireEvent.blur(campo('zip_code'))
  await waitFor(() => expect(campo('city').value).toBe('Uberaba'))
  expect(campo('street').value).toBe('Rua das Flores')
  expect(campo('neighborhood').value).toBe('Centro')
})

it('conta excluída: a pessoa lê que deu certo antes de voltar ao início', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })))
  render(<ExcluirMinhaConta email="a@b.c" />)
  fireEvent.click(screen.getByText('Quero excluir minha conta'))
  fireEvent.change(screen.getByLabelText(/digite o e-mail/), { target: { value: 'a@b.c' } })
  fireEvent.click(screen.getByText('Excluir para sempre'))
  expect(await screen.findByText('Sua conta foi excluída.')).toBeInTheDocument()
  expect(h.sair).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Ir para a página inicial'))
  expect(h.sair).toHaveBeenCalled()
})
