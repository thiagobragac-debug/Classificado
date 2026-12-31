// @vitest-environment happy-dom
import React, { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))

import { createAnuncioSchema } from '@/app/(public)/anunciar/_components/schema'
import { useVoltarFecha } from '@/lib/telas/voltar-fecha'
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'
import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import { useJanela as useJanelaDaCompra } from '@/components/ui/checkout-modal/hooks'
import { diaEmBrasilia } from '@/lib/datas/dia-brasilia'
import { montarEmailAdmin } from '@/lib/emails/admin-aviso-email'
import { periodoIso } from '@/lib/leiloes/event-date'
import { instalarGuardaDoVoltar, passoNoHistorico } from '@/lib/telas/segurar-saida'

afterEach(cleanup)

const esc = (alvo: Element) => fireEvent.keyDown(alvo, { key: 'Escape' })

it('Esc na pergunta fecha só a pergunta; a janela de baixo fica', async () => {
  function Tela() {
    const [aberta, setAberta] = useState(true)
    const janela = useJanela(aberta, () => setAberta(false))
    return aberta ? <div ref={janela}><h3>Cupom</h3><input aria-label="Código" /></div> : null
  }
  // Como no Next: o React escuta no próprio document.
  render(<ConfirmProvider><Tela /></ConfirmProvider>, { container: document as unknown as HTMLElement, baseElement: document.documentElement })
  fireEvent.input(screen.getByLabelText('Código'), { target: { value: 'X' } })
  esc(screen.getByRole('dialog'))
  await screen.findByRole('alertdialog')
  esc(screen.getByText('Cancelar'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await act(async () => { await new Promise(r => setTimeout(r, 30)) })
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('duas janelas: cada Esc fecha uma, de cima para baixo', async () => {
  function Janela({ nome, fechar }: { nome: string; fechar: () => void }) {
    const j = useJanela(true, fechar)
    return <div ref={j}><h3>{nome}</h3></div>
  }
  function Tela() {
    const [n, setN] = useState(2)
    return <>{n > 0 && <Janela nome="baixo" fechar={() => setN(0)} />}{n > 1 && <Janela nome="cima" fechar={() => setN(1)} />}</>
  }
  render(<ConfirmProvider><Tela /></ConfirmProvider>)
  esc(document.body)
  await waitFor(() => expect(screen.queryByText('cima')).toBeNull())
  expect(screen.getByText('baixo')).toBeTruthy()
  esc(document.body)
  await waitFor(() => expect(screen.queryByText('baixo')).toBeNull())
})

it('voltar do celular com a troca de cartão aberta por cima da compra', async () => {
  const fecharTroca = vi.fn(), onClose = vi.fn()
  const Compra = (p: { troca: boolean; ocupada: boolean; pagando?: boolean }) => {
    useJanelaDaCompra({ loading: !!p.pagando, trocandoCartao: p.troca, trocaOcupada: p.ocupada, fecharTroca, onClose })
    return null
  }
  const voltar = async () => { await act(async () => { window.history.replaceState({}, ''); window.dispatchEvent(new PopStateEvent('popstate')) }) }
  const { rerender } = render(<Compra troca ocupada />)
  await voltar()
  expect([fecharTroca.mock.calls.length, onClose.mock.calls.length]).toEqual([0, 0]) // cobrando: nada fecha
  rerender(<Compra troca ocupada={false} />)
  await voltar()
  expect([fecharTroca.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 0]) // só a de cima
  rerender(<Compra troca={false} ocupada={false} pagando />)
  await voltar()
  expect(onClose).toHaveBeenCalledTimes(0)
  rerender(<Compra troca={false} ocupada={false} />)
  await voltar() // a compra ainda segura o voltar
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('distingue o avançar do voltar', () => {
  const nav = Object.assign(new EventTarget(), { currentEntry: { index: 5 } })
  Object.assign(window, { navigation: nav })
  expect(passoNoHistorico()).toBe(-1)
  instalarGuardaDoVoltar()
  const andar = (de: number, para: number, navigationType = 'traverse') => {
    nav.currentEntry = { index: para }
    nav.dispatchEvent(Object.assign(new Event('currententrychange'), { from: { index: de }, navigationType }))
  }
  andar(4, 5); expect(passoNoHistorico()).toBe(1)
  andar(5, 4); expect(passoNoHistorico()).toBe(-1)
  andar(4, 5, 'push'); expect(passoNoHistorico()).toBe(-1)
})

it('datas de feira com ano de dois dígitos e só com o mês', () => {
  const dias = (s: string) => { const p = periodoIso(s, Date.UTC(2026, 11, 31)); return p && [p.inicio.slice(0, 10), new Date(Date.parse(p.fim) - 3 * 3600000).toISOString().slice(0, 10)] }
  expect(dias('13/03/27 a 15/03/27')).toEqual(['2027-03-13', '2027-03-15'])
  expect(dias('28/12/26 a 03/01/27')).toEqual(['2026-12-28', '2027-01-03'])
  expect(dias('Março de 2027')).toEqual(['2027-03-01', '2027-03-31'])
  expect(dias('13/13/27')).toBeNull()
})

it('a data da cobrança é a de Brasília, em qualquer fuso', () => {
  expect(diaEmBrasilia('2027-02-10T03:30:00Z', 'pt')).toBe('10/02/2027') // 23h30 do dia 9 no Amazonas
  expect(diaEmBrasilia('2027-02-10T02:30:00Z', 'pt')).toBe('09/02/2027')
})

it('tipo de aviso desconhecido não impede o e-mail do administrador', () => {
  const m = montarEmailAdmin({ agora: '', novos: [{ tipo: 'novidade' as never, titulo: 'x' }], total_novos: 1, pendentes: { novidade: 2 } as never })
  expect(m!.subject).toContain('Item para conferir')
  expect(m!.text).toContain('2 itens para conferir')
})

it('anúncio: só espaços não é texto, e o preço respeita o limite do banco', () => {
  const erros = (x: object) => {
    const r = createAnuncioSchema('pt').safeParse({ titulo: 'Touro Nelore', categoria: 'c', subcategoria: 's', descricao: 'Animal muito bom', moeda: 'BRL', aNegociar: false, pais: 'Brasil', estado: 'MG', cidade: 'Uberaba', fotos: [], preco: '10', ...x })
    return r.success ? [] : r.error.issues.map(i => i.path[0])
  }
  expect(erros({})).toEqual([])
  expect(erros({ titulo: '       ', descricao: '<p>&nbsp; &nbsp; &nbsp; </p>', cidade: '   ' })).toEqual(['titulo', 'descricao', 'cidade'])
  expect(erros({ cidade: 'x'.repeat(151) })).toEqual(['cidade'])
  expect([erros({ preco: '999999999999.99' }), erros({ preco: '1000000000000' })]).toEqual([[], ['preco']])
})

it('filtros: a parada do voltar é refeita quando o endereço muda', async () => {
  const fechar = vi.fn()
  const Gaveta = ({ endereco }: { endereco: string }) => { useVoltarFecha(true, fechar, false, endereco); return null }
  const { rerender } = render(<Gaveta endereco="" />)
  const marcada = () => 'janelaAberta' in (window.history.state ?? {})
  expect(marcada()).toBe(true)
  window.history.replaceState({}, '', '?categoria=x') // o que o Next faz ao trocar o filtro
  rerender(<Gaveta endereco="categoria=x" />)
  expect(marcada()).toBe(true)
  expect(fechar).not.toHaveBeenCalled()
})
