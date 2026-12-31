import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const h = vi.hoisted(() => ({ user: null as { id: string } | null, linha: {} as { data: unknown; error: unknown }, aal: 'aal2' }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: h.user } }), getClaims: async () => ({ data: { claims: { aal: h.aal } } }) },
  from: () => ({ select: () => ({ eq: () => ({ single: async () => h.linha }) }) }),
}) }))
import { exigirAdmin } from './exigir-admin'

beforeEach(() => Object.assign(h, { user: { id: 'adm' }, linha: { data: { is_admin: true }, error: null }, aal: 'aal2' }))

describe('exigirAdmin', () => {
  it('admin com as duas etapas: entra', async () => {
    const r = await exigirAdmin()
    expect(r.erro).toBeNull()
    expect(r.user).toEqual({ id: 'adm' })
    expect(r.supabase).toBeTruthy()
  })
  it.each<[string, object, number, string]>([
    ['sem login', { user: null }, 401, 'Não autenticado'],
    ['conta comum', { linha: { data: { is_admin: false }, error: null } }, 403, 'Acesso negado'],
    ['admin bloqueado', { linha: { data: { is_admin: true, is_blocked: true }, error: null } }, 403, 'Acesso negado'],
    ['admin sem as duas etapas', { aal: 'aal1' }, 403, 'Acesso negado'],
    ['erro do banco', { linha: { data: null, error: { message: 'banco fora' } } }, 403, 'Acesso negado'],
    ['erro do banco com linha', { linha: { data: { is_admin: true }, error: { message: 'x' } } }, 403, 'Acesso negado'],
  ])('%s: recusa', async (_n, estado, status, error) => {
    Object.assign(h, estado)
    const r = await exigirAdmin()
    expect(r.erro?.status).toBe(status)
    expect(await r.erro?.json()).toEqual({ error })
    expect([r.supabase, r.user]).toEqual([null, null])
  })
})

describe('rotas /api/admin', () => {
  const raiz = join(import.meta.dirname, '..', '..', 'app', 'api', 'admin')
  const rotas = readdirSync(raiz, { recursive: true }).map(String).filter(f => /(^|[\\/])route\.tsx?$/.test(f))
  it('encontra as rotas', () => expect(rotas.length).toBeGreaterThanOrEqual(21))
  it.each(rotas)('%s: toda função publicada passa por exigirAdmin antes do acesso total ao banco', rota => {
    const codigo = readFileSync(join(raiz, rota), 'utf8')
    expect(codigo).toContain("import { exigirAdmin } from '@/lib/seguranca/exigir-admin'")
    // `export const POST = ...` escaparia da conferência abaixo.
    expect(codigo).not.toMatch(/export (const|let|\{)[^\n]*\b(GET|POST|PUT|PATCH|DELETE)\b/)
    const funcoes = codigo.split(/^export async function (?=GET|POST|PUT|PATCH|DELETE)/m).slice(1)
    expect(funcoes.length).toBeGreaterThan(0)
    for (const f of funcoes) {
      expect(f).toMatch(/await exigirAdmin\(\)\s+if \(erro\) return erro\s/)
      const banco = f.indexOf('createAdminClient()')
      if (banco > -1) expect(f.indexOf('await exigirAdmin()')).toBeLessThan(banco)
    }
  })
})
