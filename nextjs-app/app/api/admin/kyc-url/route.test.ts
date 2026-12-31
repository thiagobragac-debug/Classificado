import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ recusa: 0, pedido: null as Record<string, string | null> | null, assinados: [] as string[], falhaAssinar: false, auditoria: vi.fn() }))
vi.mock('@/lib/seguranca/exigir-admin', () => ({ exigirAdmin: async () => h.recusa
  ? { erro: Response.json({ error: 'x' }, { status: h.recusa }), supabase: null, user: null }
  : { erro: null, supabase: {}, user: { id: 'adm' } } }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({
  from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: h.pedido, error: h.pedido ? null : { message: 'não achou' } }) }) }) }),
  storage: { from: (balde: string) => ({ createSignedUrl: async (path: string, ttl: number) => {
    if (h.falhaAssinar) return { data: null, error: { message: 'fora' } }
    h.assinados.push(path)
    return { data: { signedUrl: `https://s/${balde}/${path}?t=${ttl}` }, error: null }
  } }) },
}) }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: h.auditoria }))
import { POST } from './route'

const abrir = (corpo: unknown, origin = 'http://localhost:3000') => POST(new Request('http://localhost:3000/api/admin/kyc-url', {
  method: 'POST', headers: { origin, host: 'localhost:3000' }, body: JSON.stringify(corpo) }))

beforeEach(() => {
  h.auditoria.mockClear()
  Object.assign(h, { recusa: 0, assinados: [], falhaAssinar: false, pedido: { document_front: 'u1/frente.jpg', document_back: 'https://p.supabase.co/storage/v1/object/public/kyc-docs/u1/verso.jpg?x=1', selfie: null } })
})

describe('documentos de verificação', () => {
  it('assina por 5 minutos o caminho novo e o antigo, e registra quem abriu', async () => {
    const r = await abrir({ requestId: 'r1' })
    expect(await r.json()).toEqual({ expiresIn: 300, urls: { document_front: 'https://s/kyc-docs/u1/frente.jpg?t=300', document_back: 'https://s/kyc-docs/u1/verso.jpg?t=300', selfie: null } })
    expect(h.auditoria).toHaveBeenCalledWith(expect.anything(), 'kyc_view', 'verification_request', 'r1')
  })
  it('endereço de fora ou caminho que sobe de pasta: não assina nem devolve', async () => {
    h.pedido = { document_front: 'https://evil.com/doc.jpg', document_back: 'u1/../u2/frente.jpg', selfie: 'u1/%2e%2e/u2.jpg' }
    expect((await (await abrir({ requestId: 'r1' })).json()).urls).toEqual({ document_front: null, document_back: null, selfie: null })
    expect(h.assinados).toEqual([])
  })
  it.each<[string, () => void, unknown, string | undefined, number]>([
    ['sem permissão', () => { h.recusa = 403 }, { requestId: 'r1' }, undefined, 403],
    ['outro site', () => {}, { requestId: 'r1' }, 'https://evil.com', 403],
    ['sem identificador', () => {}, {}, undefined, 400],
    ['pedido inexistente', () => { h.pedido = null }, { requestId: 'r1' }, undefined, 404],
  ])('%s: recusa e não registra abertura', async (_n, preparar, corpo, origin, status) => {
    preparar()
    expect((await abrir(corpo, origin)).status).toBe(status)
    expect([h.assinados, h.auditoria.mock.calls]).toEqual([[], []])
  })
  it('falha ao assinar: devolve vazio em vez de endereço quebrado', async () => {
    h.falhaAssinar = true
    expect((await (await abrir({ requestId: 'r1' })).json()).urls.document_front).toBeNull()
  })
})
