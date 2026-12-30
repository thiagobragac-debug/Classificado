import { beforeEach, expect, it, vi } from 'vitest'

const e = vi.hoisted(() => ({ perfil: '' as string | null, gravou: [] as any[], email: vi.fn() }))
const consulta = (t: string): any => {
  let dados: any = null
  const q: any = {
    select: () => q, eq: () => q, order: () => q, limit: () => q,
    update: (d: any) => { dados = d; e.gravou.push([t, d]); return q },
    single: async () => ({ data: { is_admin: true } }),
    maybeSingle: async () => ({ data: t === 'verification_requests' ? { id: 'r1', cpf_cnpj: '529.982.247-25' } : { document_number: e.perfil } }),
    then: (ok: any) => Promise.resolve({ data: dados ? [{ id: 'u1' }] : [], error: null }).then(ok),
  }
  return q
}
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'adm' } } }) }, from: consulta }) }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ from: consulta }) }))
vi.mock('@/lib/seguranca/admin-mfa', () => ({ sessaoComDuasEtapas: async () => true }))
vi.mock('@/lib/seguranca/csrf-origin', () => ({ isForbiddenOrigin: () => false }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: async () => {} }))
vi.mock('@/lib/emails/verificacao-email', () => ({ avisarResultadoVerificacao: e.email }))
import { POST } from './route'

const pedir = (x: object) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ userId: 'u1', requestId: 'r1', verified: true, ...x }) }))
beforeEach(() => { e.perfil = '52998224725'; e.gravou = []; e.email.mockClear() })

it('mesmo documento, com ou sem pontos: aprova e avisa a pessoa', async () => {
  expect((await pedir({})).status).toBe(200)
  expect(e.gravou.map(g => g[0])).toEqual(['profiles', 'verification_requests'])
  expect(e.email).toHaveBeenCalledWith(expect.anything(), 'u1', true, null)
})
it('documento diferente do perfil: nada é gravado até o admin confirmar', async () => {
  e.perfil = '11144477735'
  const r = await pedir({})
  expect(r.status).toBe(409)
  expect(await r.json()).toMatchObject({ code: 'documento_divergente', documentoPedido: '529.982.247-25', documentoPerfil: '11144477735' })
  expect(e.gravou).toEqual([]); expect(e.email).not.toHaveBeenCalled()
  expect((await pedir({ usarDocumentoDoPedido: true })).status).toBe(200)
  expect(e.gravou[0]).toEqual(['user_secrets', { document_number: '529.982.247-25' }])
})
it('recusa leva o motivo no e-mail', async () => {
  await pedir({ verified: false, reason: 'Foto escura' })
  expect(e.email).toHaveBeenCalledWith(expect.anything(), 'u1', false, 'Foto escura')
})
