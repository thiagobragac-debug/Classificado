// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FormProvider, useForm } from 'react-hook-form'

const m = vi.hoisted(() => ({ lista: vi.fn() }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }))
vi.mock('@/lib/local/cidades-br', async orig => ({ ...(await orig<object>()), carregarCidades: m.lista }))
import { StepLocation } from './StepLocation'

const avancar = async (valores: object) => {
  const proximo = vi.fn()
  const Tela = () => <FormProvider {...useForm({ defaultValues: { pais: 'Brasil', estado: '', cidade: '', ...valores } })}><StepLocation onNext={proximo} onPrev={() => {}} /></FormProvider>
  render(<Tela />)
  fireEvent.click(screen.getByText('Próximo Passo'))
  await new Promise(r => setTimeout(r, 30))
  return proximo
}
afterEach(cleanup)

it('recusa cidade que não é do estado e explica', async () => {
  m.lista.mockResolvedValue(['Cuiabá', 'Sinop'])
  expect(await avancar({ estado: 'Mato Grosso', cidade: 'Uberaba' })).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent('"Uberaba" não está na lista de cidades de Mato Grosso')
})
it('aceita sem acento e grava o nome da lista', async () => {
  m.lista.mockResolvedValue(['Cuiabá', 'Sinop'])
  expect(await avancar({ estado: 'Mato Grosso', cidade: 'cuiaba' })).toHaveBeenCalled()
  await waitFor(() => expect(screen.getByLabelText(/Cidade/)).toHaveValue('Cuiabá'))
})
it('lista fora do ar e países vizinhos não bloqueiam', async () => {
  m.lista.mockResolvedValue(null)
  expect(await avancar({ estado: 'Bahia', cidade: 'Qualquer' })).toHaveBeenCalled()
  cleanup(); m.lista.mockClear()
  expect(await avancar({ pais: 'Uruguai', estado: 'Salto', cidade: 'Termas del Daymán' })).toHaveBeenCalled()
  expect(m.lista).not.toHaveBeenCalled()
})
