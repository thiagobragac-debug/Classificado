// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import GraficoDeBarras, { tetoDoEixo } from './GraficoDeBarras'
import { barrasPorDia, barrasPorHora } from '../_lib/acessos'

afterEach(cleanup)
const dias = (n: number) => Array.from({ length: n }, (_, i) => ({ dia: new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10), visitas: i % 3, pessoas: 1 }))

it('o eixo cabe o maior valor e a metade dele é inteira', () => {
  for (const n of [0, 1, 2, 3, 7, 11, 47, 99, 101, 950]) { const t = tetoDoEixo(n); expect(t).toBeGreaterThanOrEqual(n); expect(Number.isInteger(t / 2)).toBe(true) }
})
it('até 30 dias mostra por dia; acima, por semana, sem perder visitas', () => {
  expect(barrasPorDia(dias(30))).toHaveLength(30)
  const s = barrasPorDia(dias(180))
  expect(s).toHaveLength(26)
  expect(s.reduce((t, b) => t + b.valor, 0)).toBe(dias(180).reduce((t, d) => t + d.visitas, 0))
  expect(barrasPorDia(dias(7))[0].curto).toBe('01/07') // não vira a véspera por causa do fuso
})
it('tocar na barra mostra o número, e a tabela traz todas', () => {
  const { container } = render(<GraficoDeBarras titulo="T" colunaNome="Horário" unidade={['visita', 'visitas']} barras={barrasPorHora(Array.from({ length: 24 }, (_, h) => h === 9 ? 1 : 0))} />)
  fireEvent.click(container.querySelectorAll('.adm-grafico-coluna')[9])
  expect(screen.getByText('1 visita')).toBeTruthy()
  expect(container.querySelectorAll('tbody tr')).toHaveLength(24)
})
