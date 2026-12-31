import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ recusa: 0, linhas: [] as { key: string; value: string }[], erro: null as { message: string } | null, gravou: [] as { key: string; value: string }[], auditoria: vi.fn() }))
vi.mock('@/lib/seguranca/exigir-admin', () => ({ exigirAdmin: async () => h.recusa
  ? { erro: Response.json({ error: 'x' }, { status: h.recusa }), supabase: null, user: null }
  : { erro: null, supabase: {}, user: { id: 'adm' } } }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ from: () => ({
  select: async () => ({ data: h.erro ? null : h.linhas, error: h.erro }),
  upsert: async (l: typeof h.gravou) => { if (!h.erro) h.gravou.push(...l); return { error: h.erro } },
}) }) }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: h.auditoria }))
vi.mock('next/cache', () => ({ revalidateTag: () => {} }))
import { GET, POST } from './route'

const salvar = (settings: unknown, origin = 'http://localhost:3000') => POST(new Request('http://localhost:3000/api/admin/settings', {
  method: 'POST', headers: { origin, host: 'localhost:3000' }, body: JSON.stringify({ settings }) }))

beforeEach(() => {
  h.auditoria.mockClear()
  Object.assign(h, { recusa: 0, erro: null, gravou: [], linhas: [{ key: 'site_name', value: 'Tauze' }, { key: 'pagarme_api_key', value: 'sk_segredo' }, { key: 'stripe_secret_key', value: '' }] })
})

describe('configurações: leitura', () => {
  it('nunca devolve o valor de uma chave secreta, só se está preenchida', async () => {
    const texto = await (await GET()).text()
    expect(texto).not.toContain('sk_segredo')
    expect(JSON.parse(texto)).toMatchObject({ settings: { site_name: 'Tauze', pagarme_api_key: '' }, secretasPreenchidas: ['pagarme_api_key'] })
  })
  it('recusa quem não pode e informa erro do banco', async () => {
    h.erro = { message: 'fora' }
    expect((await GET()).status).toBe(500)
    h.recusa = 401
    expect((await GET()).status).toBe(401)
  })
})

describe('configurações: gravação', () => {
  it('chave secreta em branco não apaga a atual; __LIMPAR__ apaga; registro só com os nomes', async () => {
    const r = await salvar({ site_name: 'Novo', pagarme_api_key: '', stripe_secret_key: '__LIMPAR__', asaas_api_key: 'novo_segredo', ignorado: 3 })
    expect(await r.json()).toEqual({ success: true, updated: 3 })
    expect(h.gravou.map(g => [g.key, g.value])).toEqual([['site_name', 'Novo'], ['stripe_secret_key', ''], ['asaas_api_key', 'novo_segredo']])
    expect(JSON.stringify(h.auditoria.mock.calls)).not.toContain('novo_segredo')
    expect(h.auditoria.mock.calls[0][4]).toEqual({ keys: [{ key: 'site_name', secret: false }, { key: 'stripe_secret_key', secret: true }, { key: 'asaas_api_key', secret: true }] })
  })
  it('nada a mudar: não grava nem registra', async () => {
    expect(await (await salvar({ pagarme_api_key: '' })).json()).toEqual({ success: true, updated: 0 })
    expect([h.gravou, h.auditoria.mock.calls]).toEqual([[], []])
  })
  it('recusa outro site, conta sem permissão e formato errado', async () => {
    expect((await salvar({ a: 'b' }, 'https://evil.com')).status).toBe(403)
    expect((await salvar(['a'])).status).toBe(400)
    h.recusa = 403
    expect((await salvar({ a: 'b' })).status).toBe(403)
    expect(h.gravou).toEqual([])
  })
  it('erro do banco: avisa e não registra como feito', async () => {
    h.erro = { message: 'fora' }
    expect((await salvar({ a: 'b' })).status).toBe(500)
    expect(h.auditoria).not.toHaveBeenCalled()
  })
})
