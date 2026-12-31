// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = 'chave'
  return { props: {} as Record<string, (v?: string) => void> }
})
vi.mock('@marsidev/react-turnstile', () => ({ Turnstile: (p: typeof m.props) => { m.props = p; return null } }))
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }))

import { TurnstileWidget, verificacaoPendente } from './TurnstileWidget'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

it('diz para marcar a caixa, e some quando a verificação termina', () => {
  const onVerify = vi.fn()
  render(<TurnstileWidget onVerify={onVerify} />)
  expect(screen.getByRole('status').textContent).toContain('Aguarde')
  act(() => m.props.onBeforeInteractive())
  expect(screen.getByRole('status').textContent).toContain('Marque a caixa')
  act(() => { m.props.onSuccess('tok'); m.props.onAfterInteractive() })
  expect(screen.queryByRole('status')).toBeNull()
  act(() => { vi.advanceTimersByTime(60_000) })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(onVerify).toHaveBeenCalledWith('tok')
})

it('oferece ajuda quando fica girando sem terminar, inclusive depois de marcar a caixa', () => {
  render(<TurnstileWidget onVerify={vi.fn()} />)
  act(() => m.props.onBeforeInteractive())
  act(() => { vi.advanceTimersByTime(60_000) })
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => m.props.onAfterInteractive())
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(screen.getByRole('alert').textContent).toContain('Tentar de novo')
})

it('só deixa enviar com a verificação concluída', () => {
  expect(verificacaoPendente(undefined, 'pt')).toContain('Falta concluir')
  expect(verificacaoPendente('tok', 'pt')).toBeNull()
})

it('quando pede para marcar a caixa, não diz ao mesmo tempo que falhou', () => {
  render(<TurnstileWidget onVerify={vi.fn()} />)
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(screen.getByRole('alert')).toBeTruthy()
  act(() => m.props.onBeforeInteractive())
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('status').textContent).toContain('Marque a caixa')
})

it('a internet voltou: recomeça sozinha, sem recarregar a página', () => {
  render(<TurnstileWidget onVerify={vi.fn()} />)
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(screen.getByRole('alert')).toBeTruthy()
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => { vi.advanceTimersByTime(15_000) })
  expect(screen.getByRole('alert')).toBeTruthy()
})
