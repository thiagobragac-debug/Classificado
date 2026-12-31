// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ respostas: [] as unknown[], filtros: [] as string[] }))
vi.mock('@/lib/seguranca/api-auth', async original => ({
  ...(await original<object>()),
  authenticateApiKey: async () => ({ ok: true, apiKey: { id: 'k', rate_limit: 100, permissions: ['read_ads', 'read_users'], environment: 'production' } }),
  checkRateLimit: async () => ({ allowed: true, remaining: 9, resetAt: '' }),
  logRequest: () => {},
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: () => {
  const resposta = h.respostas.shift()
  const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve(resposta).then(ok) }
  for (const m of ['select', 'order', 'range', 'textSearch', 'not', 'limit']) q[m] = () => q
  q.in = (c: string, v: unknown[]) => { h.filtros.push(`${c}=${v}`); return q }
  q.eq = (c: string, v: unknown) => { h.filtros.push(`${c}=${v}`); return q }
  return q
} }) }))
import { GET } from './route'
import { GET as usuarios } from '../users/route'
const pedir = (qs: string) => GET(new Request('http://x/api/v1/ads?' + qs) as never)
beforeEach(() => { h.filtros = []; process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://x'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'x' })

it('página além da última: lista vazia com o total certo e o mesmo filtro', async () => {
  h.respostas = [{ data: null, count: null, error: { code: 'PGRST103' } }, { data: null, count: 45, error: null }]
  const res = await pedir('page=999&limit=20&city=Uberaba')
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ data: [], meta: { page: 999, limit: 20, total: 45, total_pages: 3, has_more: false } })
  expect(h.filtros).toEqual(['status=active', 'city=Uberaba', 'status=active', 'city=Uberaba'])
})
it('lista de usuários: página além da última também vem vazia', async () => {
  h.respostas = [{ data: null, count: null, error: { code: 'PGRST103' } }, { data: null, count: 3, error: null }]
  const res = await usuarios(new Request('http://x/api/v1/users?page=9') as never)
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ data: [], meta: { total: 3, has_more: false } })
})
it('outro erro do banco continua 500', async () => {
  h.respostas = [{ data: null, count: null, error: { code: '57014' } }]
  expect((await pedir('page=1')).status).toBe(500)
})

it('lista de usuários: só quem já anunciou, sem devolver os anúncios junto', async () => {
  h.respostas = [{ data: [{ id: 'u', name: 'Ana', ads: [{ id: 'a' }], user_secrets: { plan: 'free' } }], count: 1, error: null }]
  const corpo = await (await usuarios(new Request('http://x/api/v1/users') as never)).json()
  expect(h.filtros).toContain('ads.status=active,paused,expired')
  expect(corpo.data[0]).toMatchObject({ id: 'u' })
  expect(corpo.data[0]).not.toHaveProperty('ads')
})
