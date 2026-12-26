import { SITE_URL } from '@/lib/locale'
import type { Idioma } from '@/lib/message-emails'

/** Texto do aviso de anúncio recusado. Sem HTML: título e motivo são texto livre. */
export function montarEmailRecusa(d: { idioma: Idioma; titulo: string; motivo?: string | null; adId: string }): { subject: string; text: string } {
  const titulo = d.titulo.replace(/\s+/g, ' ').trim().slice(0, 120)
  const link = `${SITE_URL}/anunciar?id=${d.adId}`
  const motivo = d.motivo?.trim()
  if (d.idioma === 'es') {
    return {
      subject: `Tu anuncio "${titulo}" no fue aprobado`,
      text: ['Hola,', '', `Revisamos tu anuncio "${titulo}" y todavía no puede publicarse.`, ...(motivo ? ['', `Motivo: ${motivo}`] : []), '',
        `Puedes corregirlo y enviarlo de nuevo aquí: ${link}`, '', 'Tauze Class'].join('\n'),
    }
  }
  return {
    subject: `Seu anúncio "${titulo}" não foi aprovado`,
    text: ['Olá,', '', `Analisamos o seu anúncio "${titulo}" e ele ainda não pode ser publicado.`, ...(motivo ? ['', `Motivo: ${motivo}`] : []), '',
      `Você pode corrigir e enviar de novo aqui: ${link}`, '', 'Tauze Class'].join('\n'),
  }
}
