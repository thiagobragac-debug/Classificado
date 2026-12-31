// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const m = vi.hoisted(() => ({ feita: null as null | { id: string; rating: number }, log: [] as unknown[], afeta: [{ id: 'r1' }] as object[] }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))
vi.mock('@/lib/toast', () => ({ showToast: (t: string) => m.log.push(t) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/lib/telas/voltar-fecha', () => ({ useVoltarFecha: () => {}, depoisDeFechar: (f: () => void) => f() }))
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'eu' } } } }), getUser: async () => ({ data: { user: { id: 'eu' } }, error: null }) },
    from: () => {
      const alterar = (nome: string) => (v?: object) => { m.log.push([nome, v]); return { eq: () => ({ select: async () => ({ data: m.afeta, error: null }) }) } }
      const q = { eq: () => q, maybeSingle: async () => ({ data: m.feita, error: null }) }
      return { select: () => q, update: alterar('update'), delete: alterar('delete'), insert: async (v: object) => { m.log.push(['insert', v]); return { error: null } } }
    },
  }),
}))
import ReviewModal from './ReviewModal'

const abrir = () => { const fechou = vi.fn(); render(<ReviewModal sellerId="v1" onClose={fechou} />); return fechou }
beforeEach(() => { m.feita = { id: 'r1', rating: 2 }; m.log = []; m.afeta = [{ id: 'r1' }] })
afterEach(cleanup)

it('quem já avaliou abre a janela preenchida e atualiza a nota', async () => {
  const fechou = abrir()
  await waitFor(() => expect(screen.getByLabelText('2 estrelas')).toBeChecked())
  fireEvent.click(screen.getByLabelText('5 estrelas'))
  fireEvent.click(screen.getByText('Atualizar'))
  await waitFor(() => expect(fechou).toHaveBeenCalled())
  expect(m.log).toEqual([['update', { rating: 5 }], 'Avaliação atualizada.'])
})
it('apagar pede um segundo toque', async () => {
  abrir()
  fireEvent.click(await screen.findByText('Apagar avaliação'))
  expect(m.log).toEqual([])
  fireEvent.click(screen.getByText('Toque de novo para apagar'))
  await waitFor(() => expect(m.log).toEqual([['delete', undefined], 'Avaliação apagada.']))
})
it('se o banco não alterou nada, avisa em vez de dizer que deu certo', async () => {
  m.afeta = []
  const fechou = abrir()
  fireEvent.click(await screen.findByText('Atualizar'))
  expect(await screen.findByText(/Não foi possível salvar/)).toBeInTheDocument()
  expect(fechou).not.toHaveBeenCalled()
})
it('quem ainda não avaliou envia uma avaliação nova', async () => {
  m.feita = null
  abrir()
  fireEvent.click(screen.getByLabelText('4 estrelas'))
  fireEvent.click(screen.getByText('Enviar Avaliação'))
  await waitFor(() => expect(m.log[0]).toEqual(['insert', { seller_id: 'v1', reviewer_id: 'eu', rating: 4 }]))
})
