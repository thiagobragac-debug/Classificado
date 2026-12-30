import { beforeEach, expect, it, vi } from 'vitest'

const e = vi.hoisted(() => ({ pedidos: [] as any[], removidos: [] as string[], limpos: [] as string[], fora: false }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({
  from: () => { const q: any = { select: () => q, in: () => q, lt: () => q, or: () => q, limit: async () => ({ data: e.pedidos, error: null }), update: () => ({ eq: async (_: string, id: string) => { e.limpos.push(id); return { error: null } } }) }; return q },
  storage: { from: () => ({ remove: async (l: string[]) => { if (e.fora) return { error: { message: 'fora' } }; e.removidos.push(...l); return { error: null } } }) },
}) }))
import { GET } from './route'
const pedir = (t = 's') => GET(new Request('http://x', { headers: { authorization: `Bearer ${t}` } }))
beforeEach(() => {
  process.env.CRON_SECRET = 's'
  Object.assign(e, { removidos: [], limpos: [], fora: false, pedidos: [{ id: 'r1', user_id: 'u1', document_front: 'u1/1_front.jpg', document_back: 'u2/rg.jpg', selfie: 'u1/../u2/x.jpg' }] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
it('apaga só o que está na pasta da própria pessoa', async () => {
  expect(await (await pedir()).json()).toEqual({ pedidos: 1, falhas: 0 })
  expect(e.removidos).toEqual(['u1/1_front.jpg']); expect(e.limpos).toEqual(['r1'])
})
it('arquivo que não saiu: o pedido fica para amanhã', async () => {
  e.fora = true
  expect(await (await pedir()).json()).toEqual({ pedidos: 0, falhas: 1 }); expect(e.limpos).toEqual([])
})
it('sem o segredo: 401', async () => expect((await pedir('x')).status).toBe(401))
