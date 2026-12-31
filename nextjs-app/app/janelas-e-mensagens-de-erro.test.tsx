// @vitest-environment happy-dom
import React, { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ existe: false }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('@/lib/dados/cliente', () => {
  const consulta = {
    update: () => ({ eq: () => consulta }), select: () => consulta, eq: () => consulta,
    single: async () => ({ data: null, error: { code: 'PGRST116', message: '0 rows' } }),
    maybeSingle: async () => ({ data: h.existe ? { id: 'a' } : null, error: null }),
  }
  return { getSupabase: () => ({ from: () => consulta }) }
})

vi.mock('@/lib/dados/conta', () => ({ getSession: async () => ({ user: { id: 'u' } }) }))

import { anoDoCartao, erroNoCartao } from '@/components/ui/checkout-modal/validar-cartao'
import CampoCupom from '@/components/ui/checkout-modal/CampoCupom'
import { TRANSLATIONS } from '@/components/ui/checkout-textos'
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmProvider'
import { ContactForm } from '@/app/(public)/institucional/ContactForm'
import { erroDoBanco } from '@/app/(admin)/admin/_lib/erro-banco'
import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import { corDeSelo } from '@/lib/anuncios/cor-de-selo'
import { CAT_COLORS } from '@/lib/constants'
import { RascunhoDeOutraConta, RascunhoJaEnviado, updateAd } from '@/lib/dados/anuncios'

beforeEach(() => { h.existe = false })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('cartão: aponta o erro de digitação antes de chamar a operadora', () => {
  const hoje = new Date(2026, 11, 31)
  const bom = { numero: '4000 0000 0000 0010', mes: '12', ano: '2030', cvv: '123' }
  expect(erroNoCartao(bom, 'pt', hoje)).toBe('')
  expect(erroNoCartao({ ...bom, ano: '30' }, 'pt', hoje)).toBe('')
  expect(erroNoCartao({ ...bom, mes: '12', ano: '26' }, 'pt', hoje)).toBe('') // vale até o fim do mês
  expect(erroNoCartao({ ...bom, mes: '11', ano: '26' }, 'pt', hoje)).toMatch(/vencido/)
  expect(erroNoCartao({ ...bom, mes: '13' }, 'pt', hoje)).toMatch(/01 a 12/)
  expect(erroNoCartao({ ...bom, ano: 'abcd' }, 'pt', hoje)).toMatch(/ano/)
  expect(erroNoCartao({ ...bom, numero: '4000 0000 0000 0011' }, 'es', hoje)).toMatch(/número/)
  expect(erroNoCartao({ ...bom, cvv: 'abc' }, 'pt', hoje)).toMatch(/CVV/)
  expect(anoDoCartao('31')).toBe(2031)
})

it('cupom junto da promoção: explica que ele não será gasto', () => {
  const t = TRANSLATIONS.pt
  const props = { couponCode: 'DEZ', setCouponCode: vi.fn(), couponError: '', loadingCoupon: false, setCoupon: vi.fn(), handleApplyCoupon: vi.fn(), couponInapplicable: false, displayCurrency: 'BRL', couponFixedUsdAmount: null, currencySymbol: 'R$', recorrente: false, lang: 'pt' as const, t }
  const coupon = { id: 'c', code: 'DEZ', discount_type: 'percentage', discount_value: 10 } as never
  const { rerender } = render(<CampoCupom {...props} coupon={coupon} promoVenceu />)
  expect(document.body.textContent).toContain('não será gasto')
  expect(document.body.textContent).not.toContain('aplicado!')
  rerender(<CampoCupom {...props} coupon={coupon} promoVenceu={false} />)
  expect(document.body.textContent).toContain('aplicado!')
})

it('contato: mensagem curta diz o que falta e nem chega ao servidor', async () => {
  const buscar = vi.fn(async () => { throw new TypeError('Failed to fetch') })
  vi.stubGlobal('fetch', buscar)
  const { container } = render(<ContactForm />)
  const campo = (id: string, value: string) => fireEvent.change(container.querySelector(id)!, { target: { value } })
  campo('#cf-nome', 'Ana'); campo('#cf-email', 'ana@teste.com'); campo('#cf-assunto', 'Outro'); campo('#cf-msg', 'curta')
  fireEvent.submit(container.querySelector('form')!)
  expect(screen.getByRole('alert').textContent).toMatch(/10 letras/)
  expect(buscar).not.toHaveBeenCalled()
  campo('#cf-msg', 'uma mensagem de tamanho normal')
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Sem conexão/))
})

it('clique duplo não abre a mesma pergunta duas vezes', async () => {
  const acao = vi.fn()
  function Botao() {
    const { confirm } = useConfirm()
    return <button onClick={async () => { if (await confirm('Aprovar?')) acao() }}>Aprovar</button>
  }
  render(<ConfirmProvider><Botao /></ConfirmProvider>)
  const abrir = screen.getByText('Aprovar')
  fireEvent.click(abrir); fireEvent.click(abrir)
  fireEvent.click(await screen.findByText('Confirmar'))
  await waitFor(() => expect(acao).toHaveBeenCalledTimes(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  // Depois de respondida, a pergunta pode voltar.
  fireEvent.click(abrir)
  fireEvent.click(await screen.findByText('Confirmar'))
  await waitFor(() => expect(acao).toHaveBeenCalledTimes(2))
})

it('janela do admin: foco, nome, Esc, e pergunta se algo foi digitado', async () => {
  function Tela() {
    const [aberta, setAberta] = useState(false)
    const janela = useJanela(aberta, () => setAberta(false))
    return <><button onClick={() => setAberta(true)}>Abrir</button>{aberta && <div ref={janela}><h3>Novo cupom</h3><input aria-label="Código" /></div>}</>
  }
  render(<ConfirmProvider><Tela /></ConfirmProvider>)
  fireEvent.click(screen.getByText('Abrir'))
  const janela = screen.getByRole('dialog', { name: 'Novo cupom' })
  expect(document.activeElement).toBe(janela)
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.click(screen.getByText('Abrir'))
  fireEvent.input(screen.getByLabelText('Código'), { target: { value: 'X' } })
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.click(await screen.findByText('Cancelar'))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('erros do banco aparecem em português', () => {
  expect(erroDoBanco({ message: 'duplicate key value violates unique constraint "coupons_code_key"' })).toMatch(/já existe um cupom/)
  expect(erroDoBanco({ message: 'ads: limite de 0 destaques simultaneos do plano deste vendedor atingido' })).toMatch(/não inclui destaque/)
  expect(erroDoBanco({ message: 'ads: limite de 2 destaques simultaneos do plano deste vendedor atingido' })).toMatch(/permite 2 destaques/)
  expect(erroDoBanco({ message: 'TypeError: Failed to fetch' })).toMatch(/Sem conexão/)
  expect(erroDoBanco({ message: 'texto novo' })).toBe('texto novo')
})

it('selo de categoria: contraste de 4,5 sobre o fundo claro de cada categoria', () => {
  const lum = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
  for (const { bg, clr } of Object.values(CAT_COLORS)) expect((lum(bg) + 0.05) / (lum(corDeSelo(clr, 5.2)!) + 0.05), clr).toBeGreaterThanOrEqual(4.5)
})

it('rascunho: separa "já enviado" de "é de outra conta"', async () => {
  h.existe = true
  await expect(updateAd('a', {} as never, true)).rejects.toBeInstanceOf(RascunhoJaEnviado)
  h.existe = false
  await expect(updateAd('a', {} as never, true)).rejects.toBeInstanceOf(RascunhoDeOutraConta)
})
