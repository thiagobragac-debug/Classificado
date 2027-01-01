// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AcoesDoAnuncio } from './AcoesDoAnuncio'

afterEach(cleanup)
const nada = () => {}
const botoes = (status: string, destacado = false) => {
  cleanup()
  render(<AcoesDoAnuncio status={status} destacado={destacado} onVer={nada} onAprovar={nada} onPausar={nada} onDestacar={nada} onRejeitar={nada} />)
  return screen.getAllByRole('button').map(b => b.textContent)
}

it('oferece só o que vale para cada situação', () => {
  expect(botoes('active')).toEqual(['Ver', 'Pausar', 'Destacar', 'Rejeitar'])
  expect(botoes('active', true)).toContain('Destacado')
  expect(botoes('pending')).toEqual(['Ver', 'Aprovar', 'Rejeitar'])
  expect(botoes('rejected')).toEqual(['Ver', 'Aprovar'])
  expect(botoes('deleted')).toEqual(['Ver'])
  expect(botoes('draft')).toEqual(['Ver'])
})
it('cada botão chama a sua ação', () => {
  const f = { onVer: vi.fn(), onAprovar: vi.fn(), onPausar: vi.fn(), onDestacar: vi.fn(), onRejeitar: vi.fn() }
  const { rerender } = render(<AcoesDoAnuncio status="active" destacado={false} {...f} />)
  for (const n of ['Ver', 'Pausar', 'Destacar', 'Rejeitar']) fireEvent.click(screen.getByText(n))
  rerender(<AcoesDoAnuncio status="pending" destacado={false} {...f} />)
  fireEvent.click(screen.getByText('Aprovar'))
  for (const fn of Object.values(f)) expect(fn).toHaveBeenCalledTimes(1)
})
it('a coluna presa à direita herda a cor da linha selecionada', () => {
  const css = readFileSync('app/(admin)/admin/admin-v2.css', 'utf8')
  expect(css).toMatch(/td:last-child:not\(:first-child\) \{[^}]*background: inherit/)
  for (const t of ['anuncios', 'denuncias', 'leiloes', 'usuarios']) expect(readFileSync(`app/(admin)/admin/${t}/page.tsx`, 'utf8')).toContain("'adm-linha-marcada'")
})
