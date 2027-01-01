// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'

vi.mock('next/navigation', () => ({ usePathname: () => '/painel', useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/lib/supabase', async original => {
  const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok) }
  for (const m of ['select', 'not', 'eq', 'in', 'is', 'neq']) q[m] = () => q
  return { ...(await original<object>()), getSession: async () => null, getSupabase: () => ({ from: () => q }) }
})
import Header from './Header'
import { LangProvider } from '@/lib/idioma/lang-context'

let menu: HTMLElement, botao: HTMLElement
beforeEach(() => {
  const { container } = render(<Header initialIsLoggedIn initialUserInitials="AV" />)
  menu = container.querySelector('#mobile-menu')!; botao = container.querySelector('.hamburger')!
  menu.addEventListener('click', e => e.preventDefault())
  fireEvent.click(botao)
  expect(menu).toHaveClass('open')
})
afterEach(cleanup)

it('tocar fora do menu fecha', () => {
  fireEvent.click(document.querySelector('.mobile-menu-fundo')!)
  expect(menu).not.toHaveClass('open')
  expect(document.querySelector('.mobile-menu-fundo')).toBeNull()
})

it('tocar no espaço vazio do próprio menu fecha', () => {
  fireEvent.click(menu)
  expect(menu).not.toHaveClass('open')
})

it('tocar no link da página em que já se está fecha', () => {
  fireEvent.click(menu.querySelector('.btn-login-mobile')!)
  expect(menu).not.toHaveClass('open')
})

it('sem conta conectada, Entrar e Criar conta são os primeiros itens do menu', () => {
  cleanup()
  const { container } = render(<LangProvider initialLang="pt"><Header initialIsLoggedIn={false} initialUserInitials="" /></LangProvider>)
  const links = [...container.querySelectorAll('#mobile-menu a')].slice(0, 2)
  expect(links.map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Entrar', '/login'], ['Criar conta', '/login?mode=register']])
})
