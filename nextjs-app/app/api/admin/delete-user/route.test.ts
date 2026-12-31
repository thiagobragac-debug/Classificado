import { beforeEach, describe, expect, it, vi } from 'vitest'

const ALVO = '11111111-1111-1111-1111-111111111111', ADM = '22222222-2222-2222-2222-222222222222'
const h = vi.hoisted(() => ({ recusa: 0, conta: null as { email: string } | null, resultado: null as unknown, excluir: vi.fn(), auditoria: vi.fn(), revalidar: vi.fn() }))
vi.mock('@/lib/seguranca/exigir-admin', () => ({ exigirAdmin: async () => h.recusa
  ? { erro: Response.json({ error: 'x' }, { status: h.recusa }), supabase: null, user: null }
  : { erro: null, supabase: {}, user: { id: ADM } } }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ auth: { admin: { getUserById: async () => ({ data: { user: h.conta }, error: null }) } } }) }))
vi.mock('@/lib/contas/excluir-conta', () => ({ excluirConta: h.excluir }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: h.auditoria }))
vi.mock('next/cache', () => ({ revalidatePath: h.revalidar }))
import { POST } from './route'

const excluir = (corpo: unknown, origin = 'http://localhost:3000') => POST(new Request('http://localhost:3000/api/admin/delete-user', {
  method: 'POST', headers: { origin, host: 'localhost:3000' }, body: JSON.stringify(corpo) }))

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(h, { recusa: 0, conta: { email: 'Ana@x.com' } })
  h.excluir.mockResolvedValue({ ok: true, arquivos: 3, arquivosFalharam: 0 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('excluir conta pelo admin', () => {
  it('com o e-mail certo: exclui, limpa o cache e registra sem guardar o e-mail', async () => {
    const r = await excluir({ userId: ALVO, email: ' ana@X.com ' })
    expect([r.status, await r.json()]).toEqual([200, { success: true, arquivosFalharam: 0 }])
    expect(h.excluir).toHaveBeenCalledWith(expect.anything(), ALVO)
    expect(h.revalidar).toHaveBeenCalled()
    expect(h.auditoria).toHaveBeenCalledWith(expect.anything(), 'delete_account', 'user', ALVO, { arquivos: 3, arquivosFalharam: 0 })
  })
  it.each<[string, () => void, unknown, number]>([
    ['sem permissão', () => { h.recusa = 403 }, { userId: ALVO, email: 'ana@x.com' }, 403],
    ['e-mail de outra pessoa', () => {}, { userId: ALVO, email: 'beto@x.com' }, 400],
    ['identificador inválido', () => {}, { userId: 'x', email: 'ana@x.com' }, 400],
    ['a própria conta', () => {}, { userId: ADM, email: 'ana@x.com' }, 400],
    ['conta inexistente', () => { h.conta = null }, { userId: ALVO, email: 'ana@x.com' }, 404],
  ])('%s: recusa e não exclui', async (_n, preparar, corpo, status) => {
    preparar()
    expect((await excluir(corpo)).status).toBe(status)
    expect(h.excluir).not.toHaveBeenCalled()
  })
  it('pedido vindo de outro site: recusa', async () => {
    expect((await excluir({ userId: ALVO, email: 'ana@x.com' }, 'https://evil.com')).status).toBe(403)
    expect(h.excluir).not.toHaveBeenCalled()
  })
  it('impedimento da exclusão chega à tela; falha inesperada não vaza detalhe', async () => {
    h.excluir.mockResolvedValue({ ok: false, erro: 'Há leilão ao vivo.', status: 409 })
    const r = await excluir({ userId: ALVO, email: 'ana@x.com' })
    expect([r.status, await r.json()]).toEqual([409, { error: 'Há leilão ao vivo.' }])
    h.excluir.mockRejectedValue(new Error('segredo interno'))
    const f = await excluir({ userId: ALVO, email: 'ana@x.com' })
    expect(f.status).toBe(500)
    expect((await f.json()).error).not.toContain('segredo')
    expect(h.auditoria).not.toHaveBeenCalled()
  })
})
