// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ db: {} as Record<string, Record<string, unknown>[]> }))
function tabela(nome: string) {
  let linhas = h.db[nome] ?? []
  const q: Record<string, unknown> = {
    eq: (c: string, v: unknown) => { linhas = linhas.filter(l => l[c] === v); return q },
    in: (c: string, v: unknown[]) => { linhas = linhas.filter(l => v.includes(l[c])); return q },
    maybeSingle: async () => ({ data: linhas[0] ?? null, error: null }),
    single: async () => ({ data: linhas[0] ?? null, error: null }),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: linhas, error: null }).then(ok),
  }
  for (const m of ['select', 'update', 'order', 'limit', 'range']) q[m] = () => q
  return q
}
vi.mock('@/lib/seguranca/admin-mfa', () => ({ sessaoComDuasEtapas: async () => true }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/contas/parar-cobranca', () => ({ pararCobranca: async () => ({ canceladas: 0, falhas: [] }) }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: async () => {} }))
vi.mock('@/lib/seguranca/csrf-origin', () => ({ isForbiddenOrigin: () => false }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ from: tabela, auth: { admin: { updateUserById: async () => ({ error: null }) } } }) }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ from: tabela, rpc: async () => ({ data: true, error: null }), auth: { getUser: async () => ({ data: { user: { id: 'adm' } }, error: null }) } }) }))
import { POST } from './route'
const bloquear = async (userIds: string[], blocked = true) => {
  const res = await POST(new Request('http://x/api/admin/block-user', { method: 'POST', body: JSON.stringify({ userIds, blocked }) }) as never)
  return { status: res.status, ...(await res.json()) }
}
beforeEach(() => {
  h.db = {
    user_secrets: [{ id: 'adm', is_admin: true }],
    auction_events: [{ id: 'E1', status: 'live' }, { id: 'E2', status: 'closed' }],
    auction_lots: [{ id: 'L1', auction_id: 'E1' }, { id: 'L2', auction_id: 'E2' }],
    auction_lot_bids: [{ user_id: 'ana', lot_id: 'L1' }, { user_id: 'ana', lot_id: 'L1' }, { user_id: 'beto', lot_id: 'L2' }],
  }
})
it('ao bloquear, diz quais contas têm lance em leilão ao vivo', async () => {
  expect(await bloquear(['ana', 'beto', 'caio'])).toMatchObject({ status: 200, lancesAoVivo: ['ana'] })
})
it('ao desbloquear, não pergunta nada', async () => expect((await bloquear(['ana'], false)).lancesAoVivo).toEqual([]))
