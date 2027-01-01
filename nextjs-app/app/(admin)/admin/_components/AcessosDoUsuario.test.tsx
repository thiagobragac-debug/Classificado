// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AcessosDoUsuario, porDia, resumoDeVisitas } from './AcessosDoUsuario'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const v = (inicio: string, aparelho: 'celular' | 'computador' = 'celular') => ({ inicio, aparelho })

it('agrupa por dia sem mudar a ordem', () => {
  const d = porDia([v('2027-01-02T12:00:00'), v('2027-01-01T18:00:00'), v('2027-01-01T09:00:00')])
  expect(d.map(x => x.visitas.length)).toEqual([1, 2])
})
it('escreve visitas e dias no singular e no plural', () => {
  expect(resumoDeVisitas({ ultimo: null, visitas: 1, dias: 1 })).toBe('1 visita em 1 dia')
  expect(resumoDeVisitas({ ultimo: null, visitas: 5, dias: 3 })).toBe('5 visitas em 3 dias')
  expect(resumoDeVisitas({ ultimo: null, visitas: 0, dias: 0 })).toBe('sem visitas em 30 dias')
})
it('mostra o histórico com hora e aparelho', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ visitas: [v('2027-01-01T18:05:00', 'computador')], total: 90 }))))
  render(<AcessosDoUsuario userId="u" acessos={{ ultimo: '2027-01-01T18:05:00', visitas: 1, dias: 1 }} />)
  expect(await screen.findByText('18:05 no computador')).toBeInTheDocument()
  expect(screen.getByText('01/01/2027 às 18:05')).toBeInTheDocument()
  expect(screen.getByText('Mostrando as 1 mais recentes de 90.')).toBeInTheDocument()
})
it('falha ao carregar não vira "nenhuma visita"', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
  render(<AcessosDoUsuario userId="u" acessos={null} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar')
})
