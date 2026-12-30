// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { SWRConfig } from 'swr'
import fs from 'node:fs'
import path from 'node:path'

const anuncio = vi.hoisted(() => ({ atual: {} as Record<string, unknown> }))
vi.mock('@/lib/supabase', () => ({
  getMyAds: async () => ({ data: [anuncio.atual], total: 1 }), contarDestaques: async () => 0,
  alterarDestaque: vi.fn(), renovarAnuncio: vi.fn(), toggleAdStatus: vi.fn(),
}))
vi.mock('@/lib/supabase-panel', () => ({ deleteAd: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))
vi.mock('./(public)/painel/_components/AdQuotaGraceBanner', () => ({ AdQuotaGraceBanner: () => null }))

import { MyAdsTab } from './(public)/painel/_components/MyAdsTab'
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'

const abrir = (extra: object) => {
  anuncio.atual = { id: 'a1', title_pt: 'Touro', price: 1, currency: 'BRL', created_at: new Date().toISOString(), images: [], status: 'paused', ...extra }
  render(<SWRConfig value={{ provider: () => new Map() }}><ConfirmProvider><MyAdsTab userId="u1" /></ConfirmProvider></SWRConfig>)
}

describe('anúncio pausado no painel', () => {
  afterEach(cleanup)
  it('pausado pelo vendedor: pode reativar', async () => {
    abrir({ pausado_pela_equipe: false })
    expect(await screen.findByTitle('Reativar')).toBeTruthy()
    expect(screen.queryByText(/Pausado pela nossa equipe/)).toBeNull()
  })
  it('pausado pela equipe: explica e só deixa editar', async () => {
    abrir({ pausado_pela_equipe: true })
    expect(await screen.findByText(/Pausado pela nossa equipe/)).toBeTruthy()
    expect(screen.queryByTitle('Reativar')).toBeNull()
    expect(screen.getByTitle('Editar')).toBeTruthy()
  })
})

it('nenhuma tela usa classe de botão que não existe no CSS (btn-primary em vez de btn--primary)', () => {
  const arquivos = ['app', 'components'].flatMap(d => (fs.readdirSync(d, { recursive: true }) as string[]).map(f => path.join(d, f)))
    .filter(f => f.endsWith('.tsx') && !f.includes('.test.'))
  const errados = arquivos.filter(f => /\bbtn btn-(?!-)\w/.test(fs.readFileSync(f, 'utf8')))
  expect(errados).toEqual([])
})
