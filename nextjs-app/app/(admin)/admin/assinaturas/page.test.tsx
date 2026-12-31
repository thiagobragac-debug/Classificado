// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }))
vi.mock('./PedidosDeLiberacao', () => ({ default: () => null }))
import { ConfirmProvider } from '@/components/ui/ConfirmProvider'
import AdminAssinaturas from './page'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('mostra a situação em português, sem a palavra do banco', async () => {
  const linha = (id: string, status: string) => ({ id, status, plan: 'Produtor PRO', gateway: 'pagarme', price: 79, currency: 'BRL', billing_cycle: 'monthly', current_period_end: null, profiles: { name: id } })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ subscriptions: [linha('a', 'expired'), linha('b', 'pending')], total: 2 }))))
  render(<ConfirmProvider><AdminAssinaturas /></ConfirmProvider>)
  expect(await screen.findByText('Expirada')).toBeInTheDocument()
  expect(screen.getByText('Pagamento pendente')).toBeInTheDocument()
  expect(screen.queryByText('expired')).toBeNull()
})
