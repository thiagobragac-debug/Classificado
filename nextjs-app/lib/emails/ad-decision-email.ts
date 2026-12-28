import { SITE_URL, localizedPath } from '@/lib/idioma/locale'
import { escaparHtml, type Idioma } from '@/lib/emails/message-emails'

// E-mail ao vendedor quando o anúncio é aprovado (verde) ou recusado (vermelho).
// Mesma identidade do aviso de mensagem (lib/emails/message-emails.ts); o âmbar fica só para quem compra.
// Título e motivo são texto livre: nunca entram crus no HTML.

export type Decisao = 'aprovado' | 'recusado'

export interface DadosDecisao {
  decisao: Decisao
  idioma: Idioma
  adId: string
  slug?: string | null
  titulo: string
  motivo?: string | null
  precoFormatado?: string | null
  local?: string | null
  imagemUrl?: string | null
}

const TEMA = {
  aprovado: { forte: '#15803D', medio: '#16A34A', claro: '#DCFCE7', simbolo: '&#10003;' },
  recusado: { forte: '#B91C1C', medio: '#DC2626', claro: '#FEE2E2', simbolo: '!' },
} as const

const TEXTOS = {
  pt: {
    aprovado: {
      assunto: (t: string) => `Aprovado · Seu anúncio "${t}" está no ar`,
      etiqueta: 'ANÚNCIO APROVADO',
      manchete: 'Seu anúncio está no ar',
      linha: 'Boa notícia: conferimos o seu anúncio e ele já aparece para os compradores no Tauze Class.',
      botao: 'Ver meu anúncio',
      etapa: 'No ar',
    },
    recusado: {
      assunto: (t: string) => `Recusado · Seu anúncio "${t}" precisa de um ajuste`,
      etiqueta: 'ANÚNCIO RECUSADO',
      manchete: 'Seu anúncio precisa de um ajuste',
      linha: 'Conferimos o seu anúncio e, do jeito que está, ele não pode aparecer no site. Corrija e envie de novo.',
      botao: 'Corrigir meu anúncio',
      etapa: 'Corrigir',
    },
    saudacao: 'Olá,',
    enviado: 'Enviado',
    conferido: 'Conferido',
    seuAnuncio: 'SEU ANÚNCIO',
    motivo: 'O que corrigir',
    whatsapp: 'Compartilhar no WhatsApp',
    rodape: 'Você recebeu este e-mail porque publicou um anúncio no Tauze Class.',
    tagline: 'CLASSIFICADOS AGRO',
  },
  es: {
    aprovado: {
      assunto: (t: string) => `Aprobado · Tu anuncio "${t}" está publicado`,
      etiqueta: 'ANUNCIO APROBADO',
      manchete: 'Tu anuncio está publicado',
      linha: 'Buena noticia: revisamos tu anuncio y ya aparece para los compradores en Tauze Class.',
      botao: 'Ver mi anuncio',
      etapa: 'Publicado',
    },
    recusado: {
      assunto: (t: string) => `Rechazado · Tu anuncio "${t}" necesita un ajuste`,
      etiqueta: 'ANUNCIO RECHAZADO',
      manchete: 'Tu anuncio necesita un ajuste',
      linha: 'Revisamos tu anuncio y, tal como está, no puede aparecer en el sitio. Corrígelo y envíalo de nuevo.',
      botao: 'Corregir mi anuncio',
      etapa: 'Corregir',
    },
    saudacao: 'Hola,',
    enviado: 'Enviado',
    conferido: 'Revisado',
    seuAnuncio: 'TU ANUNCIO',
    motivo: 'Qué corregir',
    whatsapp: 'Compartir por WhatsApp',
    rodape: 'Recibiste este correo porque publicaste un anuncio en Tauze Class.',
    tagline: 'CLASIFICADOS AGRO',
  },
} as const

export function montarEmailDecisao(d: DadosDecisao): { subject: string; text: string; html: string } {
  const T = TEXTOS[d.idioma]
  const P = T[d.decisao]
  const cor = TEMA[d.decisao]
  const e = escaparHtml
  const aprovado = d.decisao === 'aprovado'
  const titulo = d.titulo.replace(/\s+/g, ' ').trim().slice(0, 120)
  const detalhe = [d.precoFormatado, d.local].filter(Boolean).join(' · ')
  const motivo = aprovado ? '' : d.motivo?.trim() ?? ''
  const link = SITE_URL + localizedPath(aprovado ? `/anuncio/${d.slug || d.adId}` : `/anunciar?id=${d.adId}`, d.idioma)
  const linkWhatsApp = aprovado ? `https://wa.me/?text=${encodeURIComponent(`${titulo}\n${link}`)}` : ''

  const text = [
    `[${P.etiqueta}] ${P.manchete}`, '', T.saudacao, '', P.linha, '',
    `${T.seuAnuncio}: ${titulo}${detalhe ? ` (${detalhe})` : ''}`,
    ...(motivo ? ['', `${T.motivo}: ${motivo}`] : []),
    '', `${P.botao}: ${link}`,
    ...(linkWhatsApp ? ['', `${T.whatsapp}: ${linkWhatsApp}`] : []),
    '', 'Tauze Class',
  ].join('\n')

  const fonte = `'Inter','Segoe UI',Arial,sans-serif`
  const fonteTitulo = `'Sora','Segoe UI',Arial,sans-serif`
  // Círculos em tabela: o Outlook ignora margem automática e altura de <div>.
  const bolinha = (tam: number, fundo: string, texto: string, simbolo: string) =>
    `<table role="presentation" align="center" cellpadding="0" cellspacing="0"><tr><td align="center" valign="middle" width="${tam}" height="${tam}" bgcolor="${fundo}" style="width:${tam}px;height:${tam}px;background:${fundo};border-radius:${tam}px;color:${texto};font-family:${fonte};font-size:${Math.round(tam / 2)}px;line-height:1;font-weight:800;">${simbolo}</td></tr></table>`
  const etapa = (rotulo: string, simbolo: string, final = false) =>
    `<td width="33%" align="center" style="font-size:12px;font-weight:700;color:${final ? cor.forte : '#475569'};">${bolinha(30, final ? cor.forte : '#E2E8F0', final ? '#FFFFFF' : '#475569', simbolo)}<div style="padding-top:7px;">${e(rotulo)}</div></td>`
  const foto = d.imagemUrl
    ? `<td width="96" valign="top" style="padding:0 14px 0 0;"><img src="${e(d.imagemUrl)}" width="96" height="72" alt="" style="display:block;width:96px;height:72px;object-fit:cover;border-radius:10px;border:1px solid #E2E8F0;"></td>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="${d.idioma === 'es' ? 'es' : 'pt-BR'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(P.manchete)}</title></head>
<body style="margin:0;padding:0;background:#F8FAFC;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${e(motivo || P.linha)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid #E2E8F0;border-top:6px solid ${cor.medio};border-radius:16px;border-collapse:separate;overflow:hidden;font-family:${fonte};color:#0F172A;">
  <tr><td style="padding:18px 28px 0;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td><img src="${e(SITE_URL)}/api/favicon" height="28" alt="" style="display:block;height:28px;width:auto;"></td>
      <td style="padding-left:10px;">
        <div style="font-family:${fonteTitulo};font-weight:800;font-size:17px;line-height:1.1;color:#0F172A;">Tauze Class</div>
        <div style="font-size:10px;letter-spacing:.08em;color:#64748B;font-weight:600;">${e(T.tagline)}</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td align="center" style="padding:28px 28px 0;">
    <table role="presentation" align="center" cellpadding="0" cellspacing="0"><tr><td bgcolor="${cor.claro}" style="background:${cor.claro};border-radius:88px;padding:8px;">${bolinha(72, cor.medio, '#FFFFFF', cor.simbolo)}</td></tr></table>
    <div style="font-size:12px;font-weight:800;letter-spacing:.08em;color:${cor.forte};padding-top:18px;">${e(P.etiqueta)}</div>
    <div style="font-family:${fonteTitulo};font-weight:800;font-size:25px;line-height:1.25;color:#0F172A;padding-top:6px;">${e(P.manchete)}</div>
    <div style="font-size:15px;line-height:1.55;color:#334155;padding-top:10px;">${e(P.linha)}</div>
  </td></tr>
  <tr><td style="padding:24px 20px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${etapa(T.enviado, '&#10003;')}${etapa(T.conferido, '&#10003;')}${etapa(P.etapa, cor.simbolo, true)}</tr></table>
  </td></tr>
  <tr><td style="padding:20px 28px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:12px;border-collapse:separate;">
      <tr><td style="padding:14px;">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          ${foto}
          <td valign="top">
            <div style="font-size:10px;font-weight:800;letter-spacing:.08em;color:${cor.forte};padding-bottom:6px;">${e(T.seuAnuncio)}</div>
            <div style="font-family:${fonteTitulo};font-weight:700;font-size:15px;line-height:1.35;color:#0F172A;word-break:break-word;">${e(titulo)}</div>
            ${detalhe ? `<div style="font-size:13px;color:#64748B;padding-top:4px;">${e(detalhe)}</div>` : ''}
          </td>
        </tr></table>
      </td></tr>
    </table>
    ${motivo ? `<div style="background:#FEF2F2;border:1px solid #FECACA;border-left:4px solid ${cor.medio};border-radius:12px;padding:14px 16px;margin-top:18px;font-size:15px;line-height:1.55;color:#7F1D1D;word-break:break-word;"><strong style="display:block;padding-bottom:4px;">${e(T.motivo)}</strong>${e(motivo).replace(/\r?\n/g, '<br>')}</div>` : ''}
  </td></tr>
  <tr><td align="center" style="padding:24px 28px 28px;">
    <a href="${e(link)}" style="display:inline-block;background:${cor.forte};color:#FFFFFF;font-weight:700;font-size:16px;text-decoration:none;padding:14px 30px;border-radius:999px;">${e(P.botao)}</a>
    ${linkWhatsApp ? `<div style="padding-top:14px;"><a href="${e(linkWhatsApp)}" style="color:${cor.forte};font-weight:700;font-size:14px;text-decoration:underline;">${e(T.whatsapp)}</a></div>` : ''}
  </td></tr>
  <tr><td style="padding:18px 28px 22px;background:#F8FAFC;border-top:1px solid #F1F5F9;font-size:12px;line-height:1.6;color:#64748B;">${e(T.rodape)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  return { subject: P.assunto(titulo), text, html }
}
