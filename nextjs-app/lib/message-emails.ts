import { sendEmail } from '@/lib/send-email'
import { createAdminClient } from '@/lib/supabase-admin'
import { SITE_URL } from '@/lib/locale'

// Aviso por e-mail de nova mensagem no chat comprador↔vendedor (2026-12-24).
// Não existia NENHUM aviso: nem e-mail, nem push (o gatilho
// notify_push_on_new_message chama uma Edge Function que nunca foi criada),
// nem contador de não lidas no cabeçalho — quem recebia uma mensagem só
// descobria se abrisse Painel → Mensagens por conta própria. Num classificado
// isso é o contato de venda se perdendo.
//
// Regras:
//  - Texto simples, PT/ES (mesmo padrão de lib/subscription-emails.ts).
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

const PAISES_ES = new Set(['argentina', 'uruguai', 'uruguay', 'paraguai', 'paraguay', 'ar', 'uy', 'py'])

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

export interface DadosAvisoMensagem {
  idioma: Idioma
  remetente: string
  tituloAnuncio: string
  trecho: string
}

const LINK_MENSAGENS = () => `${SITE_URL}/painel#messages`
const LINK_PERFIL = () => `${SITE_URL}/painel#profile`

export function montarEmailNovaMensagem(d: DadosAvisoMensagem): { subject: string; text: string } {
  if (d.idioma === 'es') {
    return {
      subject: `Nuevo mensaje sobre "${d.tituloAnuncio}"`,
      text: [
        'Hola,',
        '',
        `${d.remetente} te envió un mensaje en Tauze Class sobre el anuncio "${d.tituloAnuncio}":`,
        '',
        `"${d.trecho}"`,
        '',
        `Para leer y responder, entra en: ${LINK_MENSAGENS()}`,
        '',
        'No respondas a este correo: la respuesta no llega a la otra persona. La conversación continúa dentro del sitio.',
        '',
        `Si no quieres recibir estos avisos, desactívalos en: ${LINK_PERFIL()}`,
        '',
        'Tauze Class',
      ].join('\n'),
    }
  }
  return {
    subject: `Nova mensagem sobre "${d.tituloAnuncio}"`,
    text: [
      'Olá,',
      '',
      `${d.remetente} enviou uma mensagem para você no Tauze Class sobre o anúncio "${d.tituloAnuncio}":`,
      '',
      `"${d.trecho}"`,
      '',
      `Para ler e responder, acesse: ${LINK_MENSAGENS()}`,
      '',
      'Não responda a este e-mail: a resposta não chega à outra pessoa. A conversa continua dentro do site.',
      '',
      `Se não quiser receber estes avisos, desligue em: ${LINK_PERFIL()}`,
      '',
      'Tauze Class',
    ].join('\n'),
  }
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
      admin.from('ads').select('title_pt, title_es').eq('id', msg.ad_id).maybeSingle(),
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

    const mensagem = montarEmailNovaMensagem({
      idioma,
      remetente: trechoDaMensagem(perfilRemetente?.display_name || perfilRemetente?.name || (idioma === 'es' ? 'Un usuario' : 'Um usuário'), 80),
      tituloAnuncio: trechoDaMensagem(titulo, 100),
      trecho: trechoDaMensagem(msg.content),
    })

    await Promise.race([
      sendEmail({ to: email, subject: mensagem.subject, text: mensagem.text }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout de 8s no envio do e-mail')), 8000)),
    ])
    return 'enviado'
  } catch (err) {
    console.warn(`[message-emails] aviso da mensagem ${msg.id} NÃO enviado (${err instanceof Error ? err.message : err}) -- a mensagem em si foi entregue normalmente.`)
    return 'falhou'
  }
}
