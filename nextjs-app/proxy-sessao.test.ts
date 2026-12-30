import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Supabase de mentira com o limite real de /token: por endereço, 30 de uma vez e 150 a cada
// 5 minutos, contando também os pedidos inválidos. Para ele, todo visitante é o servidor do site.
const s = vi.hoisted(() => ({ fichas: 30, pedidos: 0, baldes: new Map<string, number>() }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({
  dentroDoLimiteFallback: async ({ bucket, limit }: { bucket: string; limit: number }) => {
    const n = (s.baldes.get(bucket) ?? 0) + 1
    s.baldes.set(bucket, n)
    return n <= limit
  },
}))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'https://prova.supabase.co', SUPABASE_ANON: 'anon' }))

import { proxy } from './proxy'

const b64 = (v: object | ArrayBuffer) => Buffer.from(v instanceof ArrayBuffer ? new Uint8Array(v) : JSON.stringify(v)).toString('base64url')
const chaves = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const jwk = { ...(await crypto.subtle.exportKey('jwk', chaves.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' }
const agora = () => Math.floor(Date.now() / 1000)

async function token(sub: string, exp: number, assinatura?: string) {
  const corpo = `${b64({ alg: 'ES256', kid: 'k1', typ: 'JWT' })}.${b64({ sub, exp, session_id: `s-${sub}`, is_blocked: false, role: 'authenticated' })}`
  return `${corpo}.${assinatura ?? b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chaves.privateKey, new TextEncoder().encode(corpo)))}`
}
const cookie = (access_token: string, refresh_token: string) =>
  `sb-prova-auth-token=base64-${b64({ access_token, refresh_token, expires_at: agora() - 60, expires_in: 3600, token_type: 'bearer', user: { id: 'x' } })}`
const visitar = (c: string, ip: string, pagina = '/painel') => proxy(new NextRequest(`https://www.tauzeclass.com.br${pagina}`, { headers: { cookie: c, 'cf-connecting-ip': ip } }))
const apagouSessao = (r: Response) => r.headers.getSetCookie().some(c => /^sb-prova-auth-token(\.\d+)?=;/.test(c))

beforeEach(() => {
  s.fichas = 30; s.pedidos = 0; s.baldes.clear()
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url)
    const json = (corpo: object, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } })
    if (u.includes('jwks.json')) return json({ keys: [jwk] })
    if (u.includes('/auth/v1/token')) {
      s.pedidos++
      if (s.fichas-- <= 0) return json({ code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 429)
      const { refresh_token } = JSON.parse(String(init?.body))
      if (!refresh_token.startsWith('valido')) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400)
      return json({ access_token: await token('ana', agora() + 3600), refresh_token: 'valido2', expires_in: 3600, expires_at: agora() + 3600, token_type: 'bearer', user: { id: 'ana' } })
    }
    if (u.includes('/auth/v1/user')) return json({ code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }, 403)
    return json([])
  })
})

it('renova a sessão vencida de quem volta ao site', async () => {
  const r = await visitar(cookie(await token('ana', agora() - 60), 'valido1'), '200.1.1.1')
  expect(r.status).toBe(200)
  expect(apagouSessao(r)).toBe(false)
})

it('um computador com cookies falsos não desconecta quem está logado', async () => {
  for (let i = 0; i < 60; i++) await visitar(cookie(await token(`falso${i}`, agora() - 60, 'AAAA'), `lixo${i}`), '203.0.113.9')
  const r = await visitar(cookie(await token('ana', agora() - 60), 'valido1'), '200.1.1.1')
  expect(apagouSessao(r)).toBe(false)
  expect(r.status).toBe(200)
})

it('trocar de endereço a cada pedido também não adianta', async () => {
  for (let i = 0; i < 60; i++) await visitar(cookie(await token(`falso${i}`, agora() - 60, 'AAAA'), `lixo${i}`), `203.0.113.${i}`)
  expect((await visitar(cookie(await token('ana', agora() - 60), 'valido1'), '200.1.1.1')).status).toBe(200)
})

it('uma conta real repetindo a própria sessão vencida não gasta o limite de todos', async () => {
  const vencido = await token('mal', agora() - 60)
  for (let i = 0; i < 60; i++) await visitar(cookie(vencido, `lixo${i}`), `203.0.113.${i}`)
  expect((await visitar(cookie(await token('ana', agora() - 60), 'valido1'), '200.1.1.1')).status).toBe(200)
})

it('com o limite do Supabase cheio, a sessão fica guardada para a próxima tentativa', async () => {
  s.fichas = 0
  const c = cookie(await token('ana', agora() - 60), 'valido1')
  expect(apagouSessao(await visitar(c, '200.1.1.1', '/planos'))).toBe(false)
  s.fichas = 5
  expect((await visitar(c, '200.1.1.1')).status).toBe(200)
})

it('sessão recusada de verdade continua sendo apagada', async () => {
  expect(apagouSessao(await visitar(cookie(await token('ana', agora() - 60), 'revogado'), '200.1.1.1', '/planos'))).toBe(true)
})
