// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const ADM = '11111111-1111-1111-1111-111111111111', ANA = '22222222-2222-2222-2222-222222222222'
const h = vi.hoisted(() => ({ registros: [] as unknown[], filtros: [] as unknown[][] }))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ from: (t: string) => {
  const r = { data: t === 'admin_audit_log' ? h.registros : t === 'profiles' ? [{ id: ADM, name: 'Dono' }, { id: ANA, name: 'Ana' }] : [], count: h.registros.length, error: null }
  const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve(r).then(ok) }
  for (const m of ['select', 'order', 'range', 'in']) q[m] = () => q
  for (const m of ['eq', 'like', 'gte', 'lt']) q[m] = (...a: unknown[]) => { h.filtros.push([m, ...a]); return q }
  return q
} }) }))
vi.mock('@/lib/toast', () => ({ showToast: vi.fn() }))
import AdminRegistro from './page'

afterEach(cleanup)
beforeEach(() => {
  h.filtros = []
  h.registros = [{ id: 'r1', admin_id: ADM, action: 'block_user', target_type: 'user', target_id: ANA, details: { cobranca: { canceladas: 1, falhas: [] } }, created_at: '2026-12-30T12:00:00Z' }]
})

it('mostra quem fez, o que fez e com quem, sem código', async () => {
  render(<AdminRegistro />)
  expect(await screen.findByText('Dono')).toBeInTheDocument()
  expect(screen.getAllByText('Bloqueou conta').length).toBeGreaterThan(1) // opção do filtro e linha
  expect(screen.getByText('Ana')).toBeInTheDocument()
  expect(screen.getByRole('table').textContent).not.toMatch(/[{}"]/)
})

it('filtra por ação, por cadastro e por período; sem resultado, dá para limpar', async () => {
  h.registros = []
  render(<AdminRegistro />)
  expect(await screen.findByText('Nenhuma ação registrada ainda.')).toBeInTheDocument()
  const acao = screen.getByLabelText('Filtrar por ação')
  fireEvent.change(acao, { target: { value: 'block_user' } })
  await waitFor(() => expect(h.filtros).toContainEqual(['eq', 'action', 'block_user']))
  fireEvent.change(acao, { target: { value: 'ads' } })
  await waitFor(() => expect(h.filtros).toContainEqual(['like', 'action', 'ads.%']))
  fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-12-31' } })
  await waitFor(() => expect(h.filtros).toContainEqual(['lt', 'created_at', new Date(2027, 0, 1).toISOString()]))
  fireEvent.click(await screen.findByRole('button', { name: 'Limpar filtros' }))
  await waitFor(() => expect(acao).toHaveValue(''))
})
