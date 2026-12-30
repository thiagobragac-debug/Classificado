import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ user: null as any, claims: null as any, limite: true, excluir: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ auth: {
  getUser: async () => ({ data: { user: m.user } }), getClaims: async () => ({ data: { claims: m.claims } }),
} }) }))
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => m.limite }))
vi.mock('@/lib/seguranca/csrf-origin', () => ({ isForbiddenOrigin: (r: Request) => r.headers.get('origin') === 'https://outro.site' }))
vi.mock('@/lib/contas/excluir-conta', () => ({ excluirConta: m.excluir }))
import { POST } from './route'

const agora = () => Math.floor(Date.now() / 1000)
const pedir = async (email = 'Ana@Exemplo.com ', headers = {}) => {
  const r = await POST(new Request('http://localhost/api/account/delete', { method: 'POST', headers, body: JSON.stringify({ email }) }))
  return [r.status, (await r.json()).error]
}

describe('excluir a própria conta', () => {
  beforeEach(() => {
    m.user = { id: 'u1', email: 'ana@exemplo.com' }; m.limite = true
    m.claims = { sub: 'u1', aal: 'aal1', amr: [{ method: 'password', timestamp: agora() - 60 }] }
    m.excluir.mockReset().mockResolvedValue({ ok: true, arquivos: 0, arquivosFalharam: false })
  })
  it('exclui a conta de quem pediu, e só ela', async () => {
    expect(await pedir()).toEqual([200, undefined])
    expect(m.excluir).toHaveBeenCalledWith(expect.anything(), 'u1')
  })
  it.each([
    ['outro site', () => {}, 403, 'forbidden', undefined, { origin: 'https://outro.site' }],
    ['sem login', () => { m.user = null }, 401, 'sem_login'],
    ['tentativas demais', () => { m.limite = false }, 429, 'muitas'],
    ['e-mail errado', () => {}, 400, 'email_diferente', 'bia@exemplo.com'],
    ['entrou há mais de 30 minutos', () => { m.claims.amr = [{ method: 'password', timestamp: agora() - 1900 }] }, 403, 'entrar_de_novo'],
    ['sessão sem hora de entrada', () => { m.claims.amr = undefined }, 403, 'entrar_de_novo'],
    ['duas etapas pela metade', () => { m.user.factors = [{ status: 'verified' }] }, 403, 'entrar_de_novo'],
  ] as [string, () => void, number, string, string?, object?][])('recusa: %s', async (_n, preparar, status, erro, email, headers) => {
    preparar()
    expect(await pedir(email, headers)).toEqual([status, erro])
    expect(m.excluir).not.toHaveBeenCalled()
  })
  it('devolve o motivo do impedimento', async () => {
    m.excluir.mockResolvedValue({ ok: false, status: 409, erro: 'x', motivo: 'compra_em_andamento' })
    expect(await pedir()).toEqual([409, 'compra_em_andamento'])
  })
})
