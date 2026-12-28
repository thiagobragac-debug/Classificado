// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const sessao = { session: { access_token: 't' } }
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => sessao }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))
vi.mock('@stripe/stripe-js', () => ({ loadStripe: async () => ({}) }))
vi.mock('@stripe/react-stripe-js', () => ({ Elements: ({ children }: any) => <div>{children}</div>, PaymentElement: () => <div>formulario-stripe</div>, useStripe: () => ({}), useElements: () => ({}) }))

import TrocarCartaoModal from './TrocarCartaoModal'

let enviados: any[]
const abrir = (inicio: any, troca: any = {}, x: any = {}) => {
  enviados = []
  vi.stubGlobal('fetch', vi.fn(async (u: string, o: any) => {
    const corpo = JSON.parse(o.body)
    enviados.push([u, corpo])
    if (u.includes('api.pagar.me')) return new Response(JSON.stringify({ id: 'token_1' }))
    const r = corpo.acao === 'iniciar' ? inicio : troca
    if (r.cai) throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(r.corpo), { status: r.status || 200 })
  }))
  render(<TrocarCartaoModal onClose={() => {}} {...x} />)
}
const preencher = async () => {
  fireEvent.change(await screen.findByLabelText('Nome no cartão'), { target: { value: 'Ana' } })
  for (const [l, v] of [['Número do cartão', '4000 0000 0000 0010'], ['Mês', '12'], ['Ano', '30'], ['CVV', '123']]) fireEvent.change(screen.getByLabelText(l), { target: { value: v } })
}
const PAG = { gateway: 'pagarme', publicKey: 'pk', clientSecret: '', atraso: null }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('TrocarCartaoModal', () => {
  it('em dia: diz que nada é cobrado; o número só vai para a operadora', async () => {
    const onTrocado = vi.fn()
    abrir({ corpo: PAG }, { corpo: { message: 'Cartão trocado.' } }, { onTrocado })
    expect(await screen.findByText(/Nada será cobrado agora/)).toBeInTheDocument()
    await preencher()
    fireEvent.click(screen.getByText('Salvar cartão novo'))
    expect(await screen.findByText('Cartão trocado.')).toBeInTheDocument()
    expect(onTrocado).toHaveBeenCalled()
    expect(enviados[1][1].card).toMatchObject({ number: '4000000000000010', exp_month: 12, exp_year: 2030 })
    expect(JSON.stringify(enviados.filter(([u]) => !u.includes('pagar.me')))).not.toContain('4000')
  })
  it('em atraso: mostra o valor antes, no texto e no botão, e o envia ao servidor', async () => {
    abrir({ corpo: { ...PAG, atraso: { valor: 79, moeda: 'BRL' } } }, { status: 402, corpo: { error: 'Tente outro cartão.' } })
    await preencher()
    fireEvent.click(screen.getByText(/Trocar e pagar R\$\s?79,00/))
    expect(await screen.findByText(/Tente outro cartão/)).toBeInTheDocument()
    expect(enviados.find(([, c]) => c.acao === 'trocar')[1]).toEqual({ acao: 'trocar', token: 'token_1', valorAtraso: 79 })
    expect(screen.getByLabelText('Número do cartão')).toBeEnabled()
  })
  it('conexão caiu durante a cobrança: manda conferir antes de repetir', async () => {
    abrir({ corpo: { ...PAG, atraso: { valor: 79, moeda: 'BRL' } } }, { cai: true })
    await preencher()
    fireEvent.click(screen.getByText(/Trocar e pagar/))
    expect(await screen.findByText(/confira a situação da assinatura antes/)).toBeInTheDocument()
  })
  it('campo vazio não chama a operadora', async () => {
    abrir({ corpo: PAG })
    fireEvent.click(await screen.findByText('Salvar cartão novo'))
    expect(await screen.findByText(/Preencha todos os dados/)).toBeInTheDocument()
    expect(enviados).toHaveLength(1)
  })
  it('encerrada na operadora: oferece os planos', async () => {
    abrir({ status: 409, corpo: { error: 'Encerrada.', code: 'assinatura_encerrada' } })
    await waitFor(() => expect(screen.getByText('Ver planos')).toHaveAttribute('href', '/planos'))
  })
  it('exterior: usa o formulário da Stripe', async () => {
    abrir({ corpo: { ...PAG, gateway: 'stripe', clientSecret: 'cs' } })
    expect(await screen.findByText('formulario-stripe')).toBeInTheDocument()
  })
})
