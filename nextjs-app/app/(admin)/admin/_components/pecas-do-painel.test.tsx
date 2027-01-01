// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
// A janela baixa esta peça pesada só quando abre; já carregada, o teste não depende da velocidade da máquina.
import '@/lib/seguranca/sanitize'
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'
import LinhaVazia from './LinhaVazia'
import NovoTerminoModal from './NovoTerminoModal'
import Paginacao from './Paginacao'
import RetratoDaDenunciaModal from './RetratoDaDenunciaModal'
import { paraCampoDeData } from '../_lib/reabrir-leilao'

afterEach(cleanup)

describe('Paginacao', () => {
  const botoes = () => screen.getAllByRole('button').map(b => b.textContent)
  it('mostra o intervalo e troca de página', () => {
    const onMudar = vi.fn()
    const { container } = render(<Paginacao pagina={2} porPagina={15} total={40} onMudar={onMudar} nome="anúncios" />)
    expect(container).toHaveTextContent('Mostrando de 16 até 30 de 40 anúncios')
    expect(botoes()).toEqual(['Anterior', '1', '2', '3', 'Próxima'])
    for (const nome of ['Anterior', '3', 'Próxima']) fireEvent.click(screen.getByRole('button', { name: nome }))
    expect(onMudar.mock.calls).toEqual([[1], [3], [3]])
  })
  it('com muitas páginas, abrevia; sem resultado, trava os dois lados', () => {
    const { container, rerender } = render(<Paginacao pagina={10} porPagina={10} total={200} onMudar={() => {}} />)
    expect(botoes()).toEqual(['Anterior', '1', '9', '10', '11', '20', 'Próxima'])
    expect(container.textContent).toContain('1...91011...20')
    rerender(<Paginacao pagina={1} porPagina={10} total={0} onMudar={() => {}} />)
    expect(container).toHaveTextContent('Mostrando de 0 até 0 de 0 itens')
    screen.getAllByRole('button').forEach(b => expect(b).toBeDisabled())
  })
})

describe('LinhaVazia', () => {
  const linha = (props: Partial<React.ComponentProps<typeof LinhaVazia>>) => render(<table><tbody><LinhaVazia colunas={3} {...props} /></tbody></table>)
  it('com filtro, oferece limpar; sem filtro, só avisa', () => {
    const onLimpar = vi.fn()
    linha({ filtrado: true, onLimpar, texto: 'Nenhum cupom criado.' })
    expect(screen.getByRole('cell')).toHaveTextContent('Nenhum resultado')
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(onLimpar).toHaveBeenCalled()
    cleanup()
    linha({ onLimpar })
    expect(screen.getByRole('cell')).toHaveTextContent('Nenhum resultado.')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('NovoTerminoModal', () => {
  const abrir = (onConfirmar = vi.fn(async () => {})) => {
    render(<ConfirmProvider><NovoTerminoModal leilao={{ title: 'Nelore', date: '2026-01-01T12:00:00Z', ends_at: null }} aoVivo={false} onConfirmar={onConfirmar} onFechar={() => {}} /></ConfirmProvider>)
    return onConfirmar
  }
  it('sem data ou com data passada: não segue', async () => {
    const onConfirmar = abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao ar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('ainda não passaram')
    fireEvent.change(screen.getByLabelText('Novo término *'), { target: { value: '2020-01-01T10:00' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar ao ar' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(onConfirmar).not.toHaveBeenCalled()
  })
  it('com data no futuro: entrega o horário certo', async () => {
    const onConfirmar = abrir()
    const futuro = new Date(Date.now() + 864e5); futuro.setSeconds(0, 0)
    fireEvent.change(screen.getByLabelText('Novo término *'), { target: { value: paraCampoDeData(futuro) } })
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao ar' }))
    await waitFor(() => expect(onConfirmar).toHaveBeenCalledWith(futuro.toISOString()))
  })
})

describe('RetratoDaDenunciaModal', () => {
  const retrato = { title_pt: 'Touro barato', description: 'Pague adiantado', price: 100, images: [], city: 'Uberaba', state: 'MG' }
  const abrir = (atual: React.ComponentProps<typeof RetratoDaDenunciaModal>['atual']) =>
    render(<ConfirmProvider><RetratoDaDenunciaModal retrato={retrato} atual={atual} motivo="Golpe" denunciadoEm="2026-12-30T12:00:00Z" onFechar={() => {}} /></ConfirmProvider>)
  it('avisa o que mudou e mostra os dois valores', async () => {
    abrir({ ...retrato, title_pt: 'Touro', price: null })
    expect(screen.getByRole('status')).toHaveTextContent('mudou depois da denúncia: título e preço.')
    expect(screen.getByRole('dialog')).toHaveTextContent('Touro barato')
    expect(screen.getByRole('dialog')).toHaveTextContent('Agora: Sem preço informado')
    expect(await screen.findByText('Pague adiantado')).toBeInTheDocument()
  })
  it('sem mudança, diz que continua igual', () => {
    abrir(retrato)
    expect(screen.getByRole('status')).toHaveTextContent('continuam iguais')
    expect(screen.queryByText('Agora:')).toBeNull()
  })
})
