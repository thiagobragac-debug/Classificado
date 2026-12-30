import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ sendEmail: vi.fn(async (_: { to: string; subject: string; text: string }) => {}) }))
vi.mock('@/lib/emails/send-email', () => ({ sendEmail: m.sendEmail }))

import { criarConta, filtrarPerfil } from './criar-conta'
import { enviarConfirmacao, linkDeAcesso } from '@/lib/emails/acesso-emails'

// Imita o Supabase: trocar a senha anula os links já gerados.
function falso(o: { existe?: boolean; confirmada?: boolean; docRepetido?: boolean; antes?: Record<string, string | null> } = {}) {
  let n = 0, valido = ''
  const gravado: Record<string, unknown>[] = []
  const passos: string[] = []
  const admin = {
    auth: { admin: {
      createUser: vi.fn(async (d: { password: string }) => { passos.push('criar'); return o.existe ? { data: {}, error: { code: 'email_exists' } } : { data: { user: { id: 'u1', ...d } }, error: null } }),
      updateUserById: vi.fn(async (_: string, _d: { password: string }) => { passos.push('senha'); valido = ''; return { error: null } }),
      generateLink: vi.fn(async () => { passos.push('link'); valido = `tok${++n}`; return { data: { properties: { hashed_token: valido }, user: { id: 'u1', email_confirmed_at: o.confirmada ? 'x' : null } }, error: null } }),
    } },
    from: (t: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.antes ?? null, error: null }) }) }), update: (d: Record<string, unknown>) => ({ eq: async () => {
      if (o.docRepetido && 'document_number' in d) return { error: { code: '23505' } }
      gravado.push({ t, ...d }); return { error: null }
    } }) }),
  }
  return { admin: admin as never, api: admin.auth.admin, gravado, passos, valido: () => valido }
}
const dados = { email: 'ana@x.com', nome: 'Ana', perfil: { city: 'Uberaba', phone_whatsapp: '34999', document_number: '1' }, idioma: 'pt' as const, destino: '/anunciar' }
beforeEach(() => m.sendEmail.mockClear())

it('conta nova nasce sem confirmar, com o perfil gravado e um link que vale', async () => {
  const f = falso()
  await criarConta(f.admin, dados)
  expect(f.api.createUser).toHaveBeenCalledWith(expect.objectContaining({ email_confirm: false }))
  expect(f.gravado).toEqual([{ t: 'profiles', name: 'Ana', city: 'Uberaba' }, { t: 'user_secrets', phone_whatsapp: '34999', document_number: '1' }])
  expect(m.sendEmail).toHaveBeenCalledOnce()
  expect(m.sendEmail.mock.calls[0][0].text).toContain(`mode=confirmar&next=%2Fanunciar#token_hash=${f.valido()}`)
})
it('cadastro repetido sem confirmar: a senha que estava lá deixa de valer, e o link enviado é posterior', async () => {
  const f = falso({ existe: true })
  await criarConta(f.admin, dados)
  expect(f.passos).toEqual(['criar', 'link', 'senha', 'link'])
  expect(m.sendEmail.mock.calls[0][0].text).toContain(f.valido())
})
it('ninguém conhece a senha até o dono do e-mail criar a dele, nem repetindo o cadastro', async () => {
  const f = falso(), g = falso({ existe: true })
  await criarConta(f.admin, { ...dados, senha: 'DoAtacante1' } as never)
  await criarConta(g.admin, { ...dados, senha: 'DoAtacante1' } as never)
  const senhas = [f.api.createUser.mock.calls[0][0].password, g.api.updateUserById.mock.calls[0][1].password]
  expect(new Set(senhas).size).toBe(2)
  for (const s of senhas) { expect(s).not.toContain('DoAtacante1'); expect(s.length).toBeGreaterThan(40); expect(s.length).toBeLessThanOrEqual(72) }
})
it('cadastro repetido com dados diferentes: o que diverge fica vazio, o que bate continua', async () => {
  const f = falso({ existe: true, antes: { phone_whatsapp: '34999', document_number: '2' } })
  await criarConta(f.admin, dados)
  expect(f.gravado.find(g => g.t === 'user_secrets')).toMatchObject({ phone_whatsapp: '34999', document_number: null })
})
it('e-mail que já tem conta: nada muda nela, e o dono só recebe um aviso sem código', async () => {
  const f = falso({ existe: true, confirmada: true })
  await criarConta(f.admin, dados)
  expect(f.api.updateUserById).not.toHaveBeenCalled()
  expect(f.gravado).toEqual([])
  expect(m.sendEmail.mock.calls[0][0].subject).toContain('já tem conta')
  expect(m.sendEmail.mock.calls[0][0].text).not.toContain('token_hash')
})
it('CPF de outra conta não impede o cadastro nem perde o telefone', async () => {
  const f = falso({ docRepetido: true })
  await criarConta(f.admin, dados)
  expect(f.gravado).toContainEqual({ t: 'user_secrets', phone_whatsapp: '34999' })
  expect(m.sendEmail).toHaveBeenCalledOnce()
})
it('reenviar para quem já confirmou não manda nada', async () => {
  expect(await enviarConfirmacao(falso({ confirmada: true }).admin, 'ana@x.com', 'pt')).toBe('ja-confirmada')
  expect(m.sendEmail).not.toHaveBeenCalled()
})
it('só aceita os campos do cadastro', () => {
  expect(filtrarPerfil({ city: ' Uberaba ', is_admin: 'true', verified: 'true', plan: 'premium', country: 3, state: 'x'.repeat(300) })).toEqual({ city: 'Uberaba' })
})
it('o link nunca leva para fora do site', () => {
  for (const d of ['//golpe.com', '/\\golpe.com', 'https://golpe.com']) expect(linkDeAcesso('confirmacao', 't', 'pt', d)).not.toContain('golpe')
})
