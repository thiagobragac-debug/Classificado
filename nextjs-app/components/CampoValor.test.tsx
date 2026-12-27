// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { CampoValor } from './CampoValor'

afterEach(cleanup)

function Tela() {
  const [valor, setValor] = useState('')
  return <>
    <CampoValor aria-label="preço" prefix="R$ " value={valor} onValueChange={setValor} />
    <output>{valor}</output>
    <button onClick={() => setValor('')}>limpar</button>
  </>
}
const campo = () => screen.getByLabelText('preço') as HTMLInputElement
const digitar = (texto: string) => {
  fireEvent.focus(campo())
  for (let i = 1; i <= texto.length; i++) fireEvent.change(campo(), { target: { value: texto.slice(0, i) } })
}

describe('CampoValor', () => {
  it('85.000,00 digitado tecla a tecla guarda 85000, e não 85', () => {
    render(<Tela />)
    digitar('85.000,00')
    expect(campo().value).toBe('85.000,00')
    expect(screen.getByRole('status').textContent).toBe('85000')
    fireEvent.blur(campo())
    expect(campo().value).toBe('R$ 85.000,00')
  })
  it('reabre para edição sem pontos e aceita limpar por fora', () => {
    render(<Tela />)
    digitar('1.500,5')
    fireEvent.blur(campo())
    fireEvent.focus(campo())
    expect(campo().value).toBe('1500,5')
    fireEvent.click(screen.getByText('limpar'))
    expect(campo().value).toBe('')
  })
})
