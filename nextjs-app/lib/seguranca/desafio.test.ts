import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ supabase: vi.fn(), log: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { resetPasswordForEmail: m.supabase } }) }))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'http://x', SUPABASE_ANON: 'x' }))
vi.mock('@/lib/monitoring', () => ({ logError: m.log }))
import { conferirDesafio } from './desafio'

const cloudflare = vi.fn()
const responde = (corpo: object) => cloudflare.mockResolvedValue(new Response(JSON.stringify(corpo)))
beforeEach(() => {
  vi.stubGlobal('fetch', cloudflare.mockReset())
  m.log.mockReset()
  m.supabase.mockReset().mockResolvedValue({ error: null })
  vi.stubEnv('TURNSTILE_SECRET_KEY', 'segredo')
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('com a chave, confere na Cloudflare e não gasta a cota do Supabase', async () => {
  responde({ success: true })
  expect(await conferirDesafio('t', 'x', '1.2.3.4')).toBe('ok')
  expect(JSON.parse(cloudflare.mock.calls[0][1].body)).toEqual({ secret: 'segredo', response: 't', remoteip: '1.2.3.4' })
  responde({ success: false, 'error-codes': ['invalid-input-response'] })
  expect(await conferirDesafio('lixo', 'x', null)).toBe('recusado')
  expect(await conferirDesafio(undefined, 'x', null)).toBe('recusado')
  expect(m.supabase).not.toHaveBeenCalled()
})

it('chave errada ou Cloudflare fora do ar: avisa e confere pelo Supabase, sem liberar', async () => {
  responde({ success: false, 'error-codes': ['invalid-input-secret'] })
  m.supabase.mockResolvedValue({ error: { status: 400, code: 'captcha_failed' } })
  expect(await conferirDesafio('t', 'x', null)).toBe('recusado')
  cloudflare.mockRejectedValue(new Error('fora do ar'))
  expect(await conferirDesafio('t', 'x', null)).toBe('recusado')
  expect(m.log).toHaveBeenCalledTimes(2)
})

it('sem a chave usa o Supabase e separa limite cheio de desafio recusado', async () => {
  vi.stubEnv('TURNSTILE_SECRET_KEY', '')
  expect(await conferirDesafio('t', 'x', null)).toBe('ok')
  m.supabase.mockResolvedValue({ error: { status: 429, code: 'over_request_rate_limit' } })
  expect(await conferirDesafio('t', 'x', null)).toBe('ocupado')
  expect(cloudflare).not.toHaveBeenCalled()
})
