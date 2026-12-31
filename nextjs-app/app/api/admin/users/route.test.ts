import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ recusa: 0, erro: null as { message: string } | null, rpc: vi.fn() }))
vi.mock('@/lib/seguranca/exigir-admin', () => ({ exigirAdmin: async () => h.recusa
  ? { erro: Response.json({ error: 'x' }, { status: h.recusa }), supabase: null, user: null }
  : { erro: null, supabase: {}, user: { id: 'adm' } } }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ rpc: async (...a: unknown[]) => { h.rpc(...a); return { data: h.erro ? null : [{ id: 'u1', total: 2 }, { id: 'u2', total: 2 }], error: h.erro } } }) }))
import { GET } from './route'
const pedir = (q: string) => GET(new Request(`http://x/api/admin/users?${q}`))
beforeEach(() => { Object.assign(h, { recusa: 0, erro: null }); h.rpc.mockClear() })

it('busca de vendedor para a tela de anúncios: devolve só os identificadores', async () => {
  expect(await (await pedir('ids=true&search=Ana')).json()).toEqual({ ids: ['u1', 'u2'] })
  expect(h.rpc).toHaveBeenCalledWith('admin_filtrar_usuarios', expect.objectContaining({ p_busca: 'Ana', p_limite: 500 }))
})
it('sem texto não procura ninguém; erro e falta de permissão são repassados', async () => {
  expect(await (await pedir('ids=true&search=')).json()).toEqual({ ids: [] })
  expect(h.rpc).not.toHaveBeenCalled()
  h.erro = { message: 'fora' }
  expect((await pedir('ids=true&search=Ana')).status).toBe(500)
  h.recusa = 403
  expect((await pedir('ids=true&search=Ana')).status).toBe(403)
})
