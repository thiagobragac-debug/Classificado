// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ avaliacoes: [] as { id: string }[], apagadas: [] as unknown[], toast: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ from: (t: string) => {
  let apagar = false
  const q: Record<string, unknown> = {
    delete: () => { apagar = true; return q },
    eq: (_c: string, v: unknown) => { if (apagar) { h.apagadas.push(v); h.avaliacoes = h.avaliacoes.filter(a => a.id !== v) } return q },
    then: (ok: (r: unknown) => unknown) => Promise.resolve({
      data: apagar ? [{ id: 'x' }] : t === 'profiles' ? [{ id: 'ana', name: 'Ana', display_name: null, slug: null }, { id: 'loja', name: 'José', display_name: 'Loja Boa', slug: 'loja-boa' }] : h.avaliacoes,
      count: h.avaliacoes.length, error: null }).then(ok),
  }
  for (const m of ['select', 'order', 'range', 'in', 'or', 'limit']) q[m] = () => q
  return q
} }) }))
vi.mock('@/lib/toast', () => ({ showToast: h.toast }))
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'
import AdminAvaliacoes from './page'

afterEach(cleanup)
beforeEach(() => {
  h.apagadas = []; h.toast.mockClear()
  h.avaliacoes = [{ id: 'r1', seller_id: 'loja', reviewer_id: 'ana', rating: 1, comment: 'Ofensa', created_at: '2026-12-30T12:00:00Z' } as { id: string }]
})

it('lista a avaliação e só apaga depois da confirmação', async () => {
  render(<ConfirmProvider><AdminAvaliacoes /></ConfirmProvider>)
  expect(await screen.findByText('Ofensa')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Loja Boa' })).toHaveAttribute('href', '/vendedor/loja-boa')
  fireEvent.click(screen.getByRole('button', { name: 'Apagar' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(h.apagadas).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Apagar' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))
  expect(await screen.findByText('Nenhuma avaliação recebida.')).toBeInTheDocument()
  expect(h.apagadas).toEqual(['r1'])
  expect(h.toast).toHaveBeenCalledWith('Avaliação apagada.', 'success')
})
