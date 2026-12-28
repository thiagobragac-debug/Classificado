import { describe, expect, it } from 'vitest'
import { montarEmailDecisao, type DadosDecisao } from './ad-decision-email'

const base: DadosDecisao = { decisao: 'aprovado', idioma: 'pt', adId: 'id1', slug: 'bode-1', titulo: 'Bode & cia', motivo: 'Foto <b>escura</b>\nEnvie outra' }

describe('montarEmailDecisao', () => {
  it('aprovado: verde, link do anúncio e WhatsApp, sem motivo antigo', () => {
    const m = montarEmailDecisao(base)
    expect(m.html).toContain('#16A34A')
    expect(m.html).not.toContain('#DC2626')
    expect(m.html).toContain('/anuncio/bode-1"')
    expect(m.text).toContain('https://wa.me/?text=Bode%20%26%20cia%0A')
    expect(m.html + m.text).not.toContain('escura')
  })
  it('recusado: vermelho, link para corrigir e motivo escapado', () => {
    const m = montarEmailDecisao({ ...base, decisao: 'recusado' })
    expect(m.html).toContain('#DC2626')
    expect(m.html).toContain('/anunciar?id=id1"')
    expect(m.html).toContain('Foto &lt;b&gt;escura&lt;/b&gt;<br>Envie outra')
    expect(m.html).not.toContain('wa.me')
  })
  it('recusado sem motivo: sem o quadro vazio', () => {
    expect(montarEmailDecisao({ ...base, decisao: 'recusado', motivo: null }).html).not.toContain('O que corrigir')
  })
  it('espanhol: textos e links em /es', () => {
    const m = montarEmailDecisao({ ...base, idioma: 'es' })
    expect(m.subject).toBe('Aprobado · Tu anuncio "Bode & cia" está publicado')
    expect(m.html).toContain('/es/anuncio/bode-1"')
  })
})
