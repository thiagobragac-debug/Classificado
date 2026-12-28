import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ desafio: vi.fn(), enviar: vi.fn(), limite: vi.fn(), pendente: [] as Promise<unknown>[] }))
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => Promise<unknown>) => { m.pendente.push(fn()) } }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { resetPasswordForEmail: m.desafio } }) }))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'http://x', SUPABASE_ANON: 'x' }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/emails/acesso-emails', () => ({ enviarRecuperacao: m.enviar }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: m.limite }))
vi.mock('@/lib/monitoring', () => ({ logError: vi.fn() }))

import { POST } from './route'

const pedir = async (corpo: object, headers: Record<string, string> = {}) => {
  const res = await POST(new NextRequest('http://localhost/api/auth/recuperar-senha', { method: 'POST', body: JSON.stringify(corpo), headers }))
  await Promise.all(m.pendente)
  return { status: res.status, corpo: await res.json() }
}
beforeEach(() => {
  m.pendente.length = 0
  m.desafio.mockReset().mockResolvedValue({ error: null })
  m.enviar.mockReset().mockResolvedValue('enviado')
  m.limite.mockReset().mockResolvedValue(true)
})

it('envia no idioma pedido e confere o desafio sem usar o e-mail da pessoa', async () => {
  expect((await pedir({ email: ' Ana@Fazenda.com ', captchaToken: 't', lang: 'es' })).status).toBe(200)
  expect(m.desafio).toHaveBeenCalledWith(expect.stringMatching(/\.invalid$/), { captchaToken: 't' })
  expect(m.enviar).toHaveBeenCalledWith({}, 'ana@fazenda.com', 'es')
})

it('responde igual com conta, sem conta e com o envio quebrado', async () => {
  const comConta = await pedir({ email: 'a@b.com' })
  m.enviar.mockResolvedValue('sem-conta')
  const semConta = await pedir({ email: 'a@b.com' })
  m.enviar.mockRejectedValue(new Error('fora do ar'))
  expect([semConta, await pedir({ email: 'a@b.com' })]).toEqual([comConta, comConta])
})

it('não envia sem o desafio, com e-mail inválido ou vindo de outro site', async () => {
  expect((await pedir({ email: 'sem-arroba' })).status).toBe(400)
  expect((await pedir({ email: 'a@b.com' }, { origin: 'https://golpe.example' })).status).toBe(403)
  m.desafio.mockResolvedValue({ error: { code: 'captcha_failed' } })
  expect((await pedir({ email: 'a@b.com' })).status).toBe(400)
  expect(m.enviar).not.toHaveBeenCalled()
})

it('para de enviar para o mesmo e-mail depois do limite, sem contar isso na resposta', async () => {
  m.limite.mockImplementation(async ({ bucket }: { bucket: string }) => !bucket.startsWith('recuperar_email_'))
  expect(await pedir({ email: 'a@b.com' })).toEqual({ status: 200, corpo: { ok: true } })
  expect(m.enviar).not.toHaveBeenCalled()
  expect(m.limite.mock.calls.flat().map((c: { bucket: string }) => c.bucket).join()).not.toContain('a@b.com')
})
