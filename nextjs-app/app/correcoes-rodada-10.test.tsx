// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('next/navigation', () => ({ usePathname: () => '/listagem', useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams('preco_min=abc&preco_max=500') }))

import { ContatoClicavel } from '@/components/auctions/ContatoClicavel'
import ActiveFiltersList from '@/components/ads/ActiveFiltersList'
import AnuncioDetalheModal from '@/app/(admin)/admin/_components/AnuncioDetalheModal'
import { CampoValor } from '@/components/CampoValor'
import { createAnuncioSchema } from '@/app/(public)/anunciar/_components/schema'
import { consultaDeBusca } from '@/lib/anuncios/busca-texto'
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'
import { semConexao } from '@/lib/sem-conexao'
import { depoisDeFechar, useVoltarFecha } from '@/lib/telas/voltar-fecha'
import { instalarGuardaDoVoltar, segurarVoltar } from '@/lib/telas/segurar-saida'
import { exigirLeitura } from '@/lib/dados/exigir-leitura'

afterEach(cleanup)

it.each(['(34) 3333-0000 / (34) 99999-0000', '(34) 3333-0000 - (34) 99999-0000', '1234567'])('contato "%s" não vira um telefone que não existe', texto => {
  render(<ContatoClicavel texto={texto} />)
  expect(screen.queryByRole('link')).toBeNull()
})

it('preço digitado no endereço que não é número não vira "R$ NaN"', () => {
  const { container } = render(<ActiveFiltersList categories={[]} disableAutoGeo />)
  expect(container.textContent).toContain('500')
  expect(container.textContent).not.toContain('NaN')
})

it('a moderação mostra as palavras-chave antes de aprovar', () => {
  const nada = () => {}
  render(<ConfirmProvider><AnuncioDetalheModal categoria="Bovinos" onAprovar={nada} onRecusar={nada} onFechar={nada} ad={{
    slug: 's', title_pt: 'Touro', description: '', status: 'pending', rejection_reason: null, images: [], video_url: '', price: 1, currency: 'BRL', price_unit_pt: null,
    negotiable: false, subcategory_id: null, city: null, state: null, country: null, created_at: '2026-12-31T12:00:00Z', ficha_animal: null, profiles: null, tags_pt: ['nelore', 'golpe-aqui'], tags_es: ['nelore'],
  }} /></ConfirmProvider>)
  expect(screen.getByText('nelore, golpe-aqui')).toBeInTheDocument()
})

it('banco fora do ar lança em vez de virar "não encontrado"', () => {
  expect(() => exigirLeitura('ads', { message: 'timeout' })).toThrow(/ads.*timeout/)
  expect(() => exigirLeitura('ads', null)).not.toThrow()
})

describe('dinheiro: chegar ao campo pelo Tab', () => {
  const abrir = () => {
    const Caixa = () => { const [v, setV] = useState('2000'); return <><button>antes</button><CampoValor aria-label="Preço" value={v} onValueChange={setV} prefix="R$ " /><output>{v}</output></> }
    render(<Caixa />)
    return screen.getByLabelText('Preço') as HTMLInputElement
  }
  it('o valor fica todo selecionado: digitar substitui', () => {
    const campo = abrir()
    act(() => campo.focus())
    expect([campo.value, campo.selectionStart, campo.selectionEnd]).toEqual(['2000', 0, 4])
  })
  it('clicar no campo não seleciona tudo: dá para corrigir um número só', () => {
    const campo = abrir()
    const selecionou = vi.spyOn(campo, 'select')
    fireEvent.pointerDown(campo); act(() => campo.focus())
    expect(selecionou).not.toHaveBeenCalled()
  })
})

describe('o voltar fecha a janela', () => {
  const Janela = ({ fechar, travada }: { fechar: () => void; travada?: boolean }) => { useVoltarFecha(true, fechar, travada); return null }
  const voltar = () => { window.history.replaceState(null, ''); window.dispatchEvent(new PopStateEvent('popstate')) }
  it('entra uma parada no histórico, e voltar fecha em vez de sair', () => {
    const fechar = vi.fn(), push = vi.spyOn(window.history, 'pushState')
    render(<Janela fechar={fechar} />)
    expect(push).toHaveBeenCalledTimes(1)
    voltar()
    expect(fechar).toHaveBeenCalledTimes(1)
    push.mockRestore()
  })
  it('com o pagamento em andamento não fecha', () => {
    const fechar = vi.fn(), push = vi.spyOn(window.history, 'pushState')
    render(<Janela fechar={fechar} travada />)
    voltar()
    expect(fechar).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledTimes(2)
    push.mockRestore()
  })
  it('fechada pelo X, retira a parada; quem saiu por um link não volta', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    render(<Janela fechar={() => {}} />).unmount()
    await new Promise(r => setTimeout(r, 5))
    expect(back).toHaveBeenCalledTimes(1)
    const outra = render(<Janela fechar={() => {}} />)
    window.history.replaceState(null, '')
    outra.unmount()
    await new Promise(r => setTimeout(r, 5))
    expect(back).toHaveBeenCalledTimes(1)
    back.mockRestore()
  })
})

it('sem rede é reconhecido, erro comum não', () => {
  expect([new TypeError('Failed to fetch'), { message: 'TypeError: Failed to fetch' }, new Error('NetworkError when attempting')].map(semConexao)).toEqual([true, true, true])
  expect([new Error('Limite de 5'), null].map(semConexao)).toEqual([false, false])
})

it('preço maior do que o banco comporta é recusado com explicação', () => {
  const erros = (preco: string) => createAnuncioSchema('pt').safeParse({ preco }).error!.issues.filter(i => i.path[0] === 'preco').map(i => i.message)
  expect(erros('99999999999999999999')).toEqual(['Este preço é alto demais. Confira os números'])
  expect(erros('125000000000.50')).toEqual([])
})

it('"porco" e "suíno" procuram a mesma coisa', () => {
  for (const [a, b] of [['porco', 'suino'], ['suíno', 'porco'], ['suínos', 'porco'], ['cerdo', 'suino']]) expect(consultaDeBusca(a)).toContain(b)
})

it('a tela que segura o voltar é ouvida antes do Next, e solta ao sair', () => {
  instalarGuardaDoVoltar()
  const next = vi.fn(), guarda = vi.fn((e: PopStateEvent) => e.stopImmediatePropagation())
  window.addEventListener('popstate', next)
  const soltar = segurarVoltar(guarda)
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect([guarda.mock.calls.length, next.mock.calls.length]).toEqual([1, 0])
  soltar()
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect([guarda.mock.calls.length, next.mock.calls.length]).toEqual([1, 1])
  window.removeEventListener('popstate', next)
})

it('atualizar depois de fechar: espera a volta do histórico e roda uma vez só', async () => {
  const acao = vi.fn()
  depoisDeFechar(acao)
  expect(acao).not.toHaveBeenCalled()
  window.dispatchEvent(new PopStateEvent('popstate'))
  await new Promise(r => setTimeout(r, 450))
  expect(acao).toHaveBeenCalledTimes(1)
})
