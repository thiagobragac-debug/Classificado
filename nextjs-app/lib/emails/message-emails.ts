import { sendEmail } from '@/lib/emails/send-email'
import { createAdminClient } from '@/lib/supabase-admin'
import { SITE_URL } from '@/lib/idioma/locale'
import { STORAGE_BASE } from '@/lib/anuncios/storage'
import { formatPrice } from '@/lib/currency'

// Aviso por e-mail de nova mensagem no chat comprador↔vendedor (2026-12-24).
// Não existia NENHUM aviso: nem e-mail, nem push (o gatilho
// notify_push_on_new_message chama uma Edge Function que nunca foi criada),
// nem contador de não lidas no cabeçalho — quem recebia uma mensagem só
// descobria se abrisse Painel → Mensagens por conta própria. Num classificado
// isso é o contato de venda se perdendo.
//
// Regras:
//  - Texto simples, PT/ES (mesmo padrão de lib/emails/subscription-emails.ts).
//  - NÃO é um e-mail por mensagem: ver deveAvisar() — um aviso por "rajada".
//  - Nunca revela o e-mail de quem escreveu, e a resposta é pelo painel (não
//    há replyTo: responder ao e-mail não chegaria a ninguém).
//  - Quem recebe pode desligar em Painel → Meu Perfil (preferência guardada
//    em user_metadata, ver PREFERENCIA_AVISO_MENSAGEM).
//  - Nunca derruba nem atrasa o envio da mensagem: roda depois da resposta
//    (after() em app/api/messages/route.ts) e todo erro vira só um log.

export type Idioma = 'pt' | 'es'

/** Chave em auth.users.user_metadata. Ausente = avisos ligados (padrão). */
export const PREFERENCIA_AVISO_MENSAGEM = 'notify_message_email'

/** Janela em que mensagens seguidas do mesmo remetente contam como uma só conversa em andamento. */
export const JANELA_RAJADA_MS = 30 * 60 * 1000
/** Se o destinatário respondeu há menos que isso, ele está com o chat aberto: não precisa de e-mail. */
export const JANELA_DESTINATARIO_ATIVO_MS = 10 * 60 * 1000

const PAISES_ES = new Set(['argentina', 'uruguai', 'uruguay', 'paraguai', 'paraguay', 'bolivia', 'bolívia', 'ar', 'uy', 'py', 'bo'])

/** profiles.country guarda o NOME do país (ver normalizeCountry). Português por padrão. */
export function idiomaDoDestinatario(country?: string | null): Idioma {
  return country && PAISES_ES.has(country.trim().toLowerCase()) ? 'es' : 'pt'
}

/** Uma linha só, sem quebras nem espaços repetidos, cortada com reticências. */
export function trechoDaMensagem(content: string, max = 280): string {
  const limpo = String(content ?? '').replace(/\s+/g, ' ').trim()
  return limpo.length > max ? limpo.slice(0, max - 1).trimEnd() + '…' : limpo
}

export interface MensagemRecente {
  sender_id: string
  receiver_id: string
  created_at: string
}

/**
 * Decide se a mensagem nova merece e-mail, olhando as OUTRAS mensagens
 * recentes da mesma conversa (mesmo anúncio, mesmo par de pessoas).
 *  - o remetente já escreveu pra essa pessoa nos últimos 30 min → o aviso
 *    daquela primeira mensagem já cobre esta (evita 1 e-mail por linha digitada);
 *  - o destinatário escreveu nessa conversa nos últimos 10 min → ele está
 *    com o chat aberto, vê a mensagem na hora (tempo real).
 */
export function deveAvisar(
  nova: { sender_id: string; receiver_id: string; created_at: string },
  recentes: MensagemRecente[],
): boolean {
  if (nova.sender_id === nova.receiver_id) return false
  const agora = new Date(nova.created_at).getTime()
  if (!Number.isFinite(agora)) return true
  for (const m of recentes) {
    const quando = new Date(m.created_at).getTime()
    if (!Number.isFinite(quando) || quando > agora) continue
    const idade = agora - quando
    const mesmoSentido = m.sender_id === nova.sender_id && m.receiver_id === nova.receiver_id
    const sentidoInverso = m.sender_id === nova.receiver_id && m.receiver_id === nova.sender_id
    if (mesmoSentido && idade <= JANELA_RAJADA_MS) return false
    if (sentidoInverso && idade <= JANELA_DESTINATARIO_ATIVO_MS) return false
  }
  return true
}

export type Papel = 'vendedor' | 'comprador'

export interface DadosAvisoMensagem {
  idioma: Idioma
  /** Papel de QUEM RECEBE o e-mail nesta conversa. */
  papel: Papel
  remetente: string
  tituloAnuncio: string
  trecho: string
  precoFormatado?: string | null
  local?: string | null
  imagemUrl?: string | null
}

const LINK_MENSAGENS = () => `${SITE_URL}/painel#messages`
const LINK_PERFIL = () => `${SITE_URL}/painel#profile`

/** Texto vindo de usuário (nome, título, mensagem) nunca entra cru no HTML. */
export function escaparHtml(v: string): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Só https do nosso Storage (ou caminho relativo dele) vira <img>; o resto fica sem foto. */
export function urlDaImagem(path: unknown): string | null {
  if (typeof path !== 'string' || !path.trim()) return null
  const url = path.startsWith('http') ? path : `${STORAGE_BASE}${path.replace(/^\/+/, '')}`
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.endsWith('.supabase.co') ? u.toString() : null
  } catch {
    return null
  }
}

// ─── Identidade visual ────────────────────────────────────────────────────
// Cores e traços do site (app/globals.css): verde --clr-primary/#15803D e
// --clr-primary-mid/#16A34A, âmbar --clr-accent/#F59E0B e
// --clr-accent-dark/#D97706, texto #0F172A, bordas #E2E8F0, cantos
// arredondados, logo "TC" em quadrado verde. Quem VENDE recebe o e-mail verde
// (a cor da marca, do "seu anúncio"); quem COMPRA recebe o âmbar (a cor dos
// botões de ação do site). A mesma pessoa pode receber os dois — a faixa
// colorida, a etiqueta e o assunto dizem na hora em qual papel ela está.
const TEMA = {
  vendedor: { forte: '#15803D', medio: '#16A34A', claro: '#F0FDF4', borda: '#BBF7D0', textoSobreClaro: '#14532D' },
  comprador: { forte: '#D97706', medio: '#F59E0B', claro: '#FFFBEB', borda: '#FDE68A', textoSobreClaro: '#78350F' },
} as const

const TEXTOS = {
  pt: {
    vendedor: {
      prefixoAssunto: 'Vendendo',
      assunto: (r: string, t: string) => `${r} escreveu sobre o seu anúncio "${t}"`,
      etiqueta: 'VOCÊ ESTÁ VENDENDO',
      manchete: 'Seu anúncio recebeu uma mensagem',
      linha: (r: string) => `${r} tem interesse no que você anunciou.`,
      rotuloAnuncio: 'SEU ANÚNCIO',
      botao: 'Responder ao comprador',
    },
    comprador: {
      prefixoAssunto: 'Comprando',
      assunto: (r: string, t: string) => `${r} respondeu sobre "${t}"`,
      etiqueta: 'VOCÊ ESTÁ COMPRANDO',
      manchete: 'O vendedor respondeu a você',
      linha: (r: string) => `${r} respondeu à sua mensagem sobre um anúncio que você consultou.`,
      rotuloAnuncio: 'ANÚNCIO QUE VOCÊ CONSULTOU',
      botao: 'Responder ao vendedor',
    },
    saudacao: 'Olá,',
    escreveu: (r: string) => `${r} escreveu:`,
    acesso: 'Para ler e responder, acesse:',
    naoResponda: 'Não responda a este e-mail: a resposta não chega à outra pessoa. A conversa continua dentro do site.',
    desligar: 'Se não quiser receber estes avisos, desligue em:',
    desligarLink: 'Desligar estes avisos',
    tagline: 'CLASSIFICADOS AGRO',
  },
  es: {
    vendedor: {
      prefixoAssunto: 'Vendiendo',
      assunto: (r: string, t: string) => `${r} escribió sobre tu anuncio "${t}"`,
      etiqueta: 'ESTÁS VENDIENDO',
      manchete: 'Tu anuncio recibió un mensaje',
      linha: (r: string) => `${r} está interesado en lo que publicaste.`,
      rotuloAnuncio: 'TU ANUNCIO',
      botao: 'Responder al comprador',
    },
    comprador: {
      prefixoAssunto: 'Comprando',
      assunto: (r: string, t: string) => `${r} respondió sobre "${t}"`,
      etiqueta: 'ESTÁS COMPRANDO',
      manchete: 'El vendedor te respondió',
      linha: (r: string) => `${r} respondió a tu mensaje sobre un anuncio que consultaste.`,
      rotuloAnuncio: 'ANUNCIO QUE CONSULTASTE',
      botao: 'Responder al vendedor',
    },
    saudacao: 'Hola,',
    escreveu: (r: string) => `${r} escribió:`,
    acesso: 'Para leer y responder, entra en:',
    naoResponda: 'No respondas a este correo: la respuesta no llega a la otra persona. La conversación continúa dentro del sitio.',
    desligar: 'Si no quieres recibir estos avisos, desactívalos en:',
    desligarLink: 'Desactivar estos avisos',
    tagline: 'CLASIFICADOS AGRO',
  },
} as const

export function montarEmailNovaMensagem(d: DadosAvisoMensagem): { subject: string; text: string; html: string } {
  const T = TEXTOS[d.idioma]
  const P = T[d.papel]
  const cor = TEMA[d.papel]
  const detalhe = [d.precoFormatado, d.local].filter(Boolean).join(' · ')

  const subject = `${P.prefixoAssunto} · ${P.assunto(d.remetente, d.tituloAnuncio)}`

  const text = [
    `[${P.etiqueta}] ${P.manchete}`,
    '',
    T.saudacao,
    '',
    P.linha(d.remetente),
    '',
    `${P.rotuloAnuncio}: ${d.tituloAnuncio}${detalhe ? ` (${detalhe})` : ''}`,
    '',
    T.escreveu(d.remetente),
    `"${d.trecho}"`,
    '',
    `${T.acesso} ${LINK_MENSAGENS()}`,
    '',
    T.naoResponda,
    '',
    `${T.desligar} ${LINK_PERFIL()}`,
    '',
    'Tauze Class',
  ].join('\n')

  const e = escaparHtml
  const fonte = `'Inter','Segoe UI',Arial,sans-serif`
  const fonteTitulo = `'Sora','Segoe UI',Arial,sans-serif`
  const foto = d.imagemUrl
    ? `<td width="96" valign="top" style="padding:0 14px 0 0;"><img src="${e(d.imagemUrl)}" width="96" height="72" alt="" style="display:block;width:96px;height:72px;object-fit:cover;border-radius:10px;border:1px solid #E2E8F0;"></td>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="${d.idioma === 'es' ? 'es' : 'pt-BR'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(P.manchete)}</title></head>
<body style="margin:0;padding:0;background:#F8FAFC;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${e(P.etiqueta)} — ${e(d.trecho)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;font-family:${fonte};color:#0F172A;">
  <tr><td style="padding:20px 28px;border-bottom:1px solid #F1F5F9;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;background:#16A34A;border-radius:10px;text-align:center;vertical-align:middle;font-family:${fonteTitulo};font-weight:800;font-size:15px;color:#FFFFFF;">TC</td>
      <td style="padding-left:10px;">
        <div style="font-family:${fonteTitulo};font-weight:800;font-size:17px;line-height:1.1;color:#0F172A;">Tauze Class</div>
        <div style="font-size:10px;letter-spacing:.08em;color:#64748B;font-weight:600;">${e(T.tagline)}</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="background:${cor.forte};padding:22px 28px;">
    <span style="display:inline-block;background:#FFFFFF;color:${cor.forte};font-size:11px;font-weight:800;letter-spacing:.08em;padding:5px 12px;border-radius:999px;">${e(P.etiqueta)}</span>
    <div style="font-family:${fonteTitulo};font-weight:800;font-size:22px;line-height:1.25;color:#FFFFFF;margin-top:12px;">${e(P.manchete)}</div>
  </td></tr>
  <tr><td style="padding:24px 28px 8px;">
    <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#0F172A;">${e(P.linha(d.remetente))}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:12px;">
      <tr><td style="padding:14px;">
        <div style="font-size:10px;font-weight:800;letter-spacing:.08em;color:${cor.forte};margin-bottom:8px;">${e(P.rotuloAnuncio)}</div>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          ${foto}
          <td valign="top">
            <div style="font-family:${fonteTitulo};font-weight:700;font-size:15px;line-height:1.35;color:#0F172A;">${e(d.tituloAnuncio)}</div>
            ${detalhe ? `<div style="font-size:13px;color:#64748B;margin-top:4px;">${e(detalhe)}</div>` : ''}
          </td>
        </tr></table>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:16px 28px 8px;">
    <div style="font-size:13px;font-weight:700;color:#64748B;margin-bottom:8px;">${e(T.escreveu(d.remetente))}</div>
    <div style="background:${cor.claro};border:1px solid ${cor.borda};border-left:4px solid ${cor.medio};border-radius:12px;padding:14px 16px;font-size:15px;line-height:1.55;color:${cor.textoSobreClaro};">${e(d.trecho)}</div>
  </td></tr>
  <tr><td align="center" style="padding:22px 28px 26px;">
    <a href="${e(LINK_MENSAGENS())}" style="display:inline-block;background:${cor.medio};color:#FFFFFF;font-weight:700;font-size:15px;text-decoration:none;padding:13px 30px;border-radius:999px;">${e(P.botao)}</a>
  </td></tr>
  <tr><td style="padding:18px 28px 22px;background:#F8FAFC;border-top:1px solid #F1F5F9;font-size:12px;line-height:1.6;color:#64748B;">
    ${e(T.naoResponda)}<br>
    <a href="${e(LINK_PERFIL())}" style="color:#64748B;text-decoration:underline;">${e(T.desligarLink)}</a>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  return { subject, text, html }
}

export type ResultadoAviso =
  | 'enviado'
  | 'ignorado:rajada-ou-destinatario-ativo'
  | 'ignorado:sem-email'
  | 'ignorado:desligado-pelo-usuario'
  | 'falhou'

export interface MensagemGravada {
  id: string
  ad_id: string
  sender_id: string
  receiver_id: string
  content: string
  created_at: string
}

/**
 * Envia (ou decide não enviar) o aviso de uma mensagem JÁ gravada.
 * Nunca lança: qualquer falha vira log e devolve 'falhou'.
 */
export async function avisarNovaMensagemPorEmail(msg: MensagemGravada): Promise<ResultadoAviso> {
  try {
    if (msg.sender_id === msg.receiver_id) return 'ignorado:rajada-ou-destinatario-ativo'
    const admin = createAdminClient()

    const desde = new Date(new Date(msg.created_at).getTime() - JANELA_RAJADA_MS).toISOString()
    const { data: recentes, error: recentesError } = await admin
      .from('messages')
      .select('sender_id, receiver_id, created_at')
      .eq('ad_id', msg.ad_id)
      .neq('id', msg.id)
      .gte('created_at', desde)
      .or(
        `and(sender_id.eq.${msg.sender_id},receiver_id.eq.${msg.receiver_id}),` +
        `and(sender_id.eq.${msg.receiver_id},receiver_id.eq.${msg.sender_id})`,
      )
    if (recentesError) throw new Error(`consulta de mensagens recentes: ${recentesError.message}`)
    if (!deveAvisar(msg, (recentes as MensagemRecente[]) || [])) return 'ignorado:rajada-ou-destinatario-ativo'

    const [destinatarioAuth, perfis, anuncio] = await Promise.all([
      admin.auth.admin.getUserById(msg.receiver_id),
      admin.from('profiles').select('id, name, display_name, country').in('id', [msg.sender_id, msg.receiver_id]),
      admin.from('ads').select('user_id, title_pt, title_es, price, currency, images, city, state').eq('id', msg.ad_id).maybeSingle(),
    ])

    const usuario = destinatarioAuth.data?.user
    const email = usuario?.email
    if (!email) return 'ignorado:sem-email'
    if (usuario.user_metadata?.[PREFERENCIA_AVISO_MENSAGEM] === false) return 'ignorado:desligado-pelo-usuario'

    const perfilRemetente = perfis.data?.find((p: { id: string }) => p.id === msg.sender_id) as { name?: string | null; display_name?: string | null } | undefined
    const perfilDestinatario = perfis.data?.find((p: { id: string }) => p.id === msg.receiver_id) as { country?: string | null } | undefined
    const idioma = idiomaDoDestinatario(perfilDestinatario?.country)
    const titulo = (idioma === 'es' && anuncio.data?.title_es ? anuncio.data.title_es : anuncio.data?.title_pt)
      || (idioma === 'es' ? 'tu anuncio' : 'seu anúncio')

    // Quem recebe é o DONO do anúncio → está vendendo. Senão, é quem procurou
    // o anúncio de outra pessoa → está comprando. A mesma pessoa pode ser as
    // duas coisas em conversas diferentes; o layout muda por e-mail.
    const papel: Papel = anuncio.data?.user_id === msg.receiver_id ? 'vendedor' : 'comprador'
    const preco = typeof anuncio.data?.price === 'number' ? formatPrice(anuncio.data.price, anuncio.data.currency, idioma) : null
    const local = [anuncio.data?.city, anuncio.data?.state].filter(Boolean).join(', ') || null

    const mensagem = montarEmailNovaMensagem({
      idioma,
      papel,
      precoFormatado: preco,
      local,
      imagemUrl: urlDaImagem(Array.isArray(anuncio.data?.images) ? anuncio.data.images[0] : null),
      remetente: trechoDaMensagem(perfilRemetente?.display_name || perfilRemetente?.name || (idioma === 'es' ? 'Un usuario' : 'Um usuário'), 80),
      tituloAnuncio: trechoDaMensagem(titulo, 100),
      trecho: trechoDaMensagem(msg.content),
    })

    await Promise.race([
      sendEmail({ to: email, subject: mensagem.subject, text: mensagem.text, html: mensagem.html }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout de 8s no envio do e-mail')), 8000)),
    ])
    return 'enviado'
  } catch (err) {
    console.warn(`[message-emails] aviso da mensagem ${msg.id} NÃO enviado (${err instanceof Error ? err.message : err}) -- a mensagem em si foi entregue normalmente.`)
    return 'falhou'
  }
}
