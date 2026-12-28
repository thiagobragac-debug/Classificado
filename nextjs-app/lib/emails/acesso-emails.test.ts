import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ sendEmail: vi.fn(async (_: { to: string; html: string; text: string }) => {}) }))
vi.mock('@/lib/emails/send-email', () => ({ sendEmail: m.sendEmail }))

import { enviarRecuperacao, linkDeAcesso, montarEmailAcesso } from './acesso-emails'

const admin = (resposta: object) => {
  const generateLink = vi.fn(async () => resposta)
  return { generateLink, cliente: { auth: { admin: { generateLink } } } as never }
}
beforeEach(() => m.sendEmail.mockClear())

it('põe o código depois do #, nunca na parte que vai ao servidor', () => {
  const pt = new URL(linkDeAcesso('recuperacao', 'abc123', 'pt'))
  expect([pt.pathname, pt.search, pt.hash]).toEqual(['/login', '?mode=reset', '#token_hash=abc123'])
  const es = new URL(linkDeAcesso('convite', 'abc123', 'es'))
  expect([es.pathname, es.search]).toEqual(['/es/login', '?mode=convite'])
})

it.each([['recuperacao', 'pt'], ['recuperacao', 'es'], ['convite', 'pt'], ['convite', 'es']] as const)('e-mail de %s em %s leva o link no texto e no HTML', (tipo, idioma) => {
  const link = linkDeAcesso(tipo, 'abc123', idioma)
  const e = montarEmailAcesso(tipo, link, idioma)
  expect(e.text).toContain(link)
  expect(e.html).toContain(`href="${link}"`)
  expect(e.subject).toContain('Tauze Class')
})

it('envia o link de recuperação para quem tem conta', async () => {
  const a = admin({ data: { properties: { hashed_token: 'tok' } }, error: null })
  expect(await enviarRecuperacao(a.cliente, 'a@b.com', 'pt')).toBe('enviado')
  expect(a.generateLink).toHaveBeenCalledWith({ type: 'recovery', email: 'a@b.com' })
  expect(m.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: 'a@b.com', text: expect.stringContaining('#token_hash=tok') }))
})

it('não envia nada quando não há conta, e acusa qualquer outra falha', async () => {
  expect(await enviarRecuperacao(admin({ data: {}, error: { code: 'user_not_found', status: 404 } }).cliente, 'a@b.com', 'pt')).toBe('sem-conta')
  await expect(enviarRecuperacao(admin({ data: {}, error: { code: 'unexpected_failure', status: 500 } }).cliente, 'a@b.com', 'pt')).rejects.toThrow('unexpected_failure')
  expect(m.sendEmail).not.toHaveBeenCalled()
})
