// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ telefone: null as string | null, aplicar: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('next/navigation', () => ({ usePathname: () => '/listagem', useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/components/AdBanner', () => ({ AdBanner: () => null, default: () => null }))
vi.mock('@/lib/supabase', async orig => {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq']) q[k] = () => q
  q.maybeSingle = async () => ({ data: { phone_whatsapp: m.telefone }, error: null })
  return { ...(await orig<object>()), getSupabase: () => ({ from: () => q }) }
})

import LotBiddingModal, { type LotData } from '@/components/auctions/LotBiddingModal'
import { ContatoClicavel } from '@/components/auctions/ContatoClicavel'
import { lembrarLista, VoltarAosResultados } from '@/components/ads/VoltarAosResultados'
import { AdsFilterContext, type AdsFilterContextType } from '@/components/ads/AdsFilterContext'
import AdsSidebar from '@/components/ads/AdsSidebar'

beforeEach(() => { m.aplicar.mockReset(); sessionStorage.clear() })
afterEach(cleanup)

describe('lance sem telefone cadastrado', () => {
  const abrir = () => render(<LotBiddingModal lot={{ id: 'l', lot_number: '1', title: 'T', min_bid: 10, current_bid: null, image: null, video: null } as unknown as LotData} onClose={() => {}} userId="u" step={5} />)
  it('avisa antes de escolher o valor, com atalho para o perfil', async () => {
    m.telefone = null
    abrir()
    expect((await screen.findByText('Cadastrar telefone')).closest('a')).toHaveAttribute('href', '/painel#profile')
    expect(screen.queryByText('Lances Rápidos')).toBeNull()
  })
  it('com telefone, os lances aparecem', async () => {
    m.telefone = '(34) 99999-0000'
    abrir()
    expect(await screen.findByText('Lances Rápidos')).toBeInTheDocument()
    expect(screen.queryByText('Cadastrar telefone')).toBeNull()
  })
})

describe('voltar aos resultados', () => {
  const href = () => screen.getByText('Voltar').getAttribute('href')
  it('leva à lista de onde a pessoa veio', () => {
    window.history.replaceState(null, '', '/listagem?busca=vaca&page=2')
    lembrarLista()
    render(<VoltarAosResultados lang="pt">Voltar</VoltarAosResultados>)
    expect(href()).toBe('/listagem?busca=vaca&page=2')
  })
  it.each([[null], ['//site.ruim/x'], ['/es/listagem?busca=vaca']])('sem lista válida no mesmo idioma (%s), vai para todos', guardado => {
    if (guardado) sessionStorage.setItem('tc_ultima_lista', guardado)
    render(<VoltarAosResultados lang="pt">Voltar</VoltarAosResultados>)
    expect(href()).toBe('/listagem')
  })
})

describe('contato da leiloeira', () => {
  it.each([['(34) 3333-0000', 'tel:3433330000'], ['+55 34 3333-0000', 'tel:+553433330000'], ['vendas@x.com', 'mailto:vendas@x.com'], ['(34) 99999-0000', 'tel:34999990000']])('%s vira link', (texto, href) => {
    render(<ContatoClicavel texto={texto} />)
    expect(screen.getByText(texto)).toHaveAttribute('href', href)
  })
  it('outro texto continua texto', () => {
    render(<ContatoClicavel texto="Falar com o João" />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('filtros', () => {
  const abrir = (x: Partial<AdsFilterContextType> = {}) => render(
    <AdsFilterContext.Provider value={{ total: 1204, lang: 'pt', categories: [], subcategories: [], subcategoryCounts: {}, countries: [], states: [], cities: [], moeda: 'BRL', precoMin: '', precoMax: '', categoria: '', subcategoria: '', busca: '', applyFilters: m.aplicar, ...x } as unknown as AdsFilterContextType}>
      <AdsSidebar />
    </AdsFilterContext.Provider>)
  it('a gaveta tem um botão que mostra quantos anúncios há e fecha', () => {
    const { container } = abrir()
    fireEvent.click(container.querySelector('.ads-sidebar-fab')!)
    expect(container.querySelector('.ads-sidebar-drawer--open')).not.toBeNull()
    fireEvent.click(screen.getByText('Ver 1.204 anúncios'))
    expect(container.querySelector('.ads-sidebar-drawer--open')).toBeNull()
  })
  it('mínimo maior que o máximo avisa em vez de mostrar lista vazia', () => {
    abrir({ precoMin: '50000', precoMax: '1000' })
    fireEvent.click(screen.getAllByText(/Faixa de Preço/)[0])
    expect(screen.getByRole('alert')).toHaveTextContent('O mínimo está maior que o máximo')
  })
})
