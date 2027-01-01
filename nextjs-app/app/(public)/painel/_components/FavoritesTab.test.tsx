// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const h = vi.hoisted(() => ({ conta: [] as unknown[], liberar: () => {} }))
vi.mock('@/lib/supabase', () => ({ rpcToggleFav: vi.fn(), getMyFavorites: async () => ({ ads: h.conta, foraDoAr: 0 }) }))
vi.mock('@/lib/hooks/useFavorites', () => ({ definirFavorito: vi.fn(), garantirCarga: () => new Promise<void>(ok => {
  h.liberar = () => { h.conta = [{ id: 'a', title_pt: 'Touro marcado antes', price: 10, currency: 'BRL' }]; ok() }
}) }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))
import { FavoritesTab } from './FavoritesTab'

afterEach(cleanup)

it('espera o que foi marcado antes de entrar em vez de dizer que não há favoritos', async () => {
  render(<FavoritesTab />)
  await new Promise(r => setTimeout(r, 50))
  expect(screen.queryByText('Nenhum favorito salvo')).toBeNull()
  h.liberar()
  expect((await screen.findAllByText('Touro marcado antes')).length).toBeGreaterThan(0)
})
