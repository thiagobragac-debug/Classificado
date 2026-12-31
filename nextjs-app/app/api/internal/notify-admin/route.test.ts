import { beforeEach, describe, expect, it, vi } from 'vitest'

const e = vi.hoisted(() => ({ envia: true, gravado: null as any, pend: null as any, enviados: [] as any[], jaRegistrada: 0, falhas: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({
  createAdminClient: () => ({
    from: (t: string) => t === 'webhook_failures' ? {
      select: () => ({ eq: () => ({ gte: async () => ({ count: e.jaRegistrada }) }) }),
      insert: async (v: any) => { e.falhas.push(v.reason); return { error: null } },
    } : ({
      select: () => t === 'avisos_admin'
        ? { single: async () => ({ data: { ate: '2026-12-27T00:00:00Z' }, error: null }) }
        : { eq: async () => ({ data: [{ id: 'adm' }], error: null }) },
      update: (v: any) => ({ eq: async () => { e.gravado = v; return { error: null } } }),
    }),
    rpc: async () => ({ data: e.pend, error: null }),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'adm@teste.invalid' } } }) } },
  }),
}))
vi.mock('@/lib/emails/subscription-emails', () => ({
  enviarSemBloquear: async (to: string, m: any) => { e.enviados.push([to, m.subject]); return e.envia },
}))
import { GET } from './route'

const chama = (segredo = 'x') => GET(new Request('http://l/', { headers: { authorization: `Bearer ${segredo}` } }))

describe('GET /api/internal/notify-admin', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'x'
    Object.assign(e, { envia: true, gravado: null, enviados: [], jaRegistrada: 0, falhas: [], pend: { agora: 'AGORA', novos: [{ tipo: 'cadastro', titulo: 'Ana' }], total_novos: 1, pendentes: {} } })
  })
  it('recusa sem o segredo', async () => {
    expect((await chama('errado')).status).toBe(401)
    expect(e.enviados).toEqual([])
  })
  it('envia e avança a marca', async () => {
    expect((await chama()).status).toBe(200)
    expect(e.enviados).toEqual([['adm@teste.invalid', 'Cadastro novo no Tauze Class']])
    expect(e.gravado).toEqual({ ate: 'AGORA' })
  })
  it('e-mail falhou: não avança, para repetir depois', async () => {
    e.envia = false
    expect((await chama()).status).toBe(500)
    expect(e.gravado).toBeNull()
    expect(e.falhas).toEqual(['admin_notice_not_sent'])
    // A chamada se repete a cada 10 minutos: um registro por dia.
    e.jaRegistrada = 1
    await chama()
    expect(e.falhas).toHaveLength(1)
  })
})
