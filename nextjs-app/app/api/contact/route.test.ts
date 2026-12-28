import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ insert: vi.fn(), aviso: vi.fn(async () => 1) }))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => unknown) => { void fn() } }))
vi.mock('@/lib/emails/aviso-leiloeira', () => ({ avisarPedidoLeiloeira: m.aviso }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ from: () => ({ insert: m.insert }) }) }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => true }))

import { POST } from './route'

const enviar = (corpo: object) => POST(new NextRequest('http://localhost/api/contact', {
  method: 'POST', body: JSON.stringify({ name: 'Leiloeira X', subject: 'Divulgar leilão', message: 'WhatsApp: (34) 99999-0000', ...corpo }),
}))

beforeEach(() => { m.aviso.mockClear(); m.insert.mockReset().mockResolvedValue({ error: null }) })

it('aceita sem e-mail quando há um WhatsApp válido, e grava o e-mail como vazio', async () => {
  expect((await enviar({ phone: '(34) 99999-0000' })).status).toBe(200)
  expect(m.insert).toHaveBeenCalledWith(expect.objectContaining({ email: null, phone: '(34) 99999-0000' }))
})

it.each([{}, { phone: '9999' }, { email: 'sem-arroba', phone: '(34) 99999-0000' }])('recusa sem nenhum contato que funcione: %o', async corpo => {
  expect((await enviar(corpo)).status).toBe(400)
  expect(m.insert).not.toHaveBeenCalled()
})

it('avisa o administrador só quando é pedido de leiloeira e ele foi gravado', async () => {
  await enviar({ phone: '(34) 99999-0000' })
  expect(m.aviso).toHaveBeenCalledExactlyOnceWith({ nome: 'Leiloeira X', telefone: '(34) 99999-0000', mensagem: 'WhatsApp: (34) 99999-0000' })
  await enviar({ subject: 'Dúvida', email: 'a@teste.invalid' })
  m.insert.mockResolvedValue({ error: { message: 'x' } })
  expect((await enviar({ phone: '(34) 99999-0000' })).status).toBe(500)
  expect(m.aviso).toHaveBeenCalledTimes(1)
})
