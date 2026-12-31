import { beforeEach, expect, it, vi } from 'vitest'

// O selo vale para os nomes que o admin leu: trocar o nome com o pedido na fila não pode passar.
const e = vi.hoisted(() => ({ perfil: {} as any, gravou: [] as any[], filtros: [] as any[] }))
const tabela = (t: string) => {
  let op = 'select', dados: any
  const q: any = {
    select: () => q, order: () => q, limit: () => q,
    eq: (c: string, v: any) => { if (op === 'update') e.filtros.push([t, c, v]); return q },
    update: (v: any) => { op = 'update'; dados = v; return q },
    maybeSingle: async () => ({ data: t === 'profiles' ? e.perfil : t === 'user_secrets' ? { document_number: '1', is_admin: true } : { id: 'ped', cpf_cnpj: '1' }, error: null }),
    single: async () => ({ data: { is_admin: true }, error: null }),
    then: (ok: any) => { if (op === 'update') e.gravou.push([t, dados]); return Promise.resolve({ data: [{ id: 'u' }], error: null }).then(ok) },
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ from: tabela }) }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ from: tabela, auth: { getUser: async () => ({ data: { user: { id: 'adm' } } }) } }) }))
vi.mock('@/lib/seguranca/csrf-origin', () => ({ isForbiddenOrigin: () => false }))
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: async () => {} }))
vi.mock('@/lib/seguranca/admin-mfa', () => ({ sessaoComDuasEtapas: async () => true }))
vi.mock('@/lib/emails/verificacao-email', () => ({ avisarResultadoVerificacao: async () => {} }))
import { POST } from './route'

const decidir = (o: any) => POST(new Request('http://l/', { method: 'POST', body: JSON.stringify({ userId: 'u', verified: true, requestId: 'ped', ...o }) }) as any)
beforeEach(() => { e.perfil = { name: 'João da Silva', display_name: 'João' }; e.gravou = []; e.filtros = [] })

it('nome igual ao que o admin viu: concede', async () => {
  expect((await decidir({ nomes: { name: 'João da Silva', display_name: 'João' } })).status).toBe(200)
  expect(e.gravou[0]).toEqual(['profiles', { verified: true, kyc_status: 'approved' }])
  // A solicitação encerrada tem de ser desta pessoa.
  expect(e.filtros).toContainEqual(['verification_requests', 'user_id', 'u'])
})
it('nome trocado depois: recusa, mostra os dois nomes e não grava nada', async () => {
  e.perfil = { name: 'JBS S.A.', display_name: 'João' }
  const r = await decidir({ nomes: { name: 'João da Silva', display_name: 'João' } }), corpo = await r.json()
  expect([r.status, corpo.code, e.gravou]).toEqual([409, 'nome_mudou', []])
  expect(corpo.error).toContain('JBS S.A.')
})
it('recusar o pedido não depende do nome', async () => {
  e.perfil = { name: 'JBS S.A.', display_name: 'João' }
  expect((await decidir({ verified: false, nomes: { name: 'x', display_name: null } })).status).toBe(200)
})
