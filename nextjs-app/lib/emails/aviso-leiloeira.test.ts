import { beforeEach, expect, it, vi } from 'vitest'

const e = vi.hoisted(() => ({ limite: true, admins: [{ id: 'a' }, { id: 'b' }], erro: null as null | { message: string }, envia: vi.fn() }))
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => e.limite }))
vi.mock('@/lib/emails/send-email', () => ({ sendEmail: e.envia }))
vi.mock('@/lib/supabase-admin', () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: async () => ({ data: e.admins, error: e.erro }) }) }),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: id + '@teste.invalid' } }, error: null }) } },
  }),
}))
import { avisarPedidoLeiloeira, montarEmailPedidoLeiloeira } from './aviso-leiloeira'

const pedido = { nome: 'Boa Vista\r\nBcc: x', telefone: '(34) 98888-7777', mensagem: 'Leilão: Noite do Nelore' }
beforeEach(() => { Object.assign(e, { limite: true, erro: null }); e.envia.mockReset().mockResolvedValue(undefined); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) })

it('assunto em uma linha só, pedido e atalhos no texto', () => {
  const m = montarEmailPedidoLeiloeira(pedido)
  expect(m.subject).toBe('Pedido de leilão: Boa Vista Bcc: x')
  expect(m.text).toContain('Noite do Nelore')
  expect(m.text).toContain('https://wa.me/5534988887777')
  expect(m.text).toContain('/admin/mensagens-contato')
})
it('um administrador sem entrega não impede o outro', async () => {
  e.envia.mockRejectedValueOnce(new Error('caixa cheia'))
  expect(await avisarPedidoLeiloeira(pedido)).toBe(1)
  expect(e.envia).toHaveBeenCalledTimes(2)
})
it('passou do limite por hora ou o banco falhou: não envia e não lança', async () => {
  e.limite = false
  expect(await avisarPedidoLeiloeira(pedido)).toBe(0)
  Object.assign(e, { limite: true, erro: { message: 'fora do ar' } })
  expect(await avisarPedidoLeiloeira(pedido)).toBe(0)
  expect(e.envia).not.toHaveBeenCalled()
})
