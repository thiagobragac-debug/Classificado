// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useUmaVez } from './useUmaVez'

afterEach(cleanup)

it('dois cliques seguidos gravam uma vez; depois de terminar, grava de novo', async () => {
  let gravacoes = 0
  let terminar = () => {}
  function Tela() {
    const [salvar] = useUmaVez(() => { gravacoes++; return new Promise<void>(ok => { terminar = ok }) })
    return <button onClick={salvar}>Salvar</button>
  }
  render(<Tela />)
  fireEvent.click(screen.getByText('Salvar'))
  fireEvent.click(screen.getByText('Salvar'))
  expect(gravacoes).toBe(1)
  await act(async () => terminar())
  fireEvent.click(screen.getByText('Salvar'))
  expect(gravacoes).toBe(2)
})
