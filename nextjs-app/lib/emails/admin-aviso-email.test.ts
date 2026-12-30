import { describe, expect, it } from 'vitest'
import { montarEmailAdmin, type PendenciasAdmin } from './admin-aviso-email'

const base: PendenciasAdmin = { agora: '2026-12-28T10:00:00Z', novos: [], total_novos: 0, pendentes: {} }

describe('montarEmailAdmin', () => {
  it('sem novidade nem pendência não manda nada', () => {
    expect(montarEmailAdmin(base)).toBeNull()
  })
  it('uma novidade: assunto diz qual', () => {
    const e = montarEmailAdmin({ ...base, novos: [{ tipo: 'anuncio', titulo: 'Mini\nbode' }], total_novos: 1, pendentes: { anuncio: 1 } })!
    expect(e.subject).toBe('Anúncio para aprovar no Tauze Class')
    expect(e.text).toContain('- Anúncio para aprovar: Mini bode')
    expect(e.text).toMatch(/- 1 anúncio para aprovar: https?:\/\/\S+\/admin\/anuncios/)
  })
  it('várias novidades, com o que passou do limite', () => {
    const e = montarEmailAdmin({ ...base, novos: [{ tipo: 'cadastro', titulo: 'Ana' }, { tipo: 'denuncia', titulo: null }], total_novos: 5 })!
    expect(e.subject).toBe('5 novidades no Tauze Class')
    expect(e.text).toContain('e mais 3')
    expect(e.text).toContain('/admin/usuarios')
  })
  it('desistência repetida e assinatura para liberar levam às Assinaturas', () => {
    const e = montarEmailAdmin({ ...base, novos: [{ tipo: 'desistencia', titulo: 'Ana' }], total_novos: 1, pendentes: { assinatura: 1 } })!
    expect(e.text).toContain('Desistiu de novo (valor já devolvido): Ana')
    expect(e.text).toMatch(/- 1 assinatura para liberar: \S+\/admin\/assinaturas/)
  })
  it('só pendências antigas vira lembrete', () => {
    const e = montarEmailAdmin({ ...base, pendentes: { denuncia: 2, verificacao: 1 } })!
    expect(e.subject).toMatch(/^Lembrete/)
    expect(e.text).toContain('- 2 denúncias')
  })
})
