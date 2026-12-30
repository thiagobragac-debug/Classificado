import type { SupabaseClient } from '@supabase/supabase-js'
import { SITE_URL, localizedPath } from '@/lib/idioma/locale'
import { escaparHtml, type Idioma } from '@/lib/emails/message-emails'
import { sendEmail } from '@/lib/emails/send-email'

// Links de acesso (recuperar senha e convite) enviados pelo próprio site.
// O envio do Supabase usa outra chave, configurada só no painel dele, e parava
// sem ninguém perceber; aqui vale a mesma chave dos demais avisos do site.

export type TipoAcesso = 'recuperacao' | 'convite' | 'confirmacao' | 'jaTemConta'

const TEXTOS = {
  pt: {
    recuperacao: {
      assunto: 'Crie uma nova senha no Tauze Class',
      titulo: 'Crie uma nova senha',
      corpo: 'Recebemos um pedido para trocar a senha da sua conta no Tauze Class. Toque no botão para criar a nova senha.',
      botao: 'Criar nova senha',
      ignore: 'Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.',
    },
    convite: {
      assunto: 'Você foi convidado para o Tauze Class',
      titulo: 'Você foi convidado',
      corpo: 'Você recebeu um convite para ter uma conta no Tauze Class, o site de classificados do agro. Toque no botão para criar sua senha e entrar.',
      botao: 'Aceitar convite',
      ignore: 'Se você não esperava este convite, ignore este e-mail.',
    },
    confirmacao: {
      assunto: 'Confirme seu e-mail no Tauze Class',
      titulo: 'Falta só confirmar seu e-mail',
      corpo: 'Sua conta no Tauze Class foi criada. Toque no botão para confirmar que este e-mail é seu e criar sua senha.',
      botao: 'Confirmar e criar senha',
      ignore: 'Se não foi você que criou a conta, ignore este e-mail: sem a confirmação, ela não funciona.',
    },
    jaTemConta: {
      assunto: 'Você já tem conta no Tauze Class',
      titulo: 'Você já tem conta',
      corpo: 'Alguém tentou criar uma conta no Tauze Class com este e-mail, mas ele já está cadastrado. Se foi você, é só entrar. Se não lembra a senha, toque em "Esqueci minha senha" na tela de entrada.',
      botao: 'Entrar na minha conta',
      ignore: 'Se não foi você, ignore este e-mail: nada mudou na sua conta.',
    },
    prazo: 'O link vale por 1 hora e só pode ser usado uma vez.',
    copiar: 'Se o botão não abrir, copie este endereço no navegador:',
  },
  es: {
    recuperacao: {
      assunto: 'Crea una nueva contraseña en Tauze Class',
      titulo: 'Crea una nueva contraseña',
      corpo: 'Recibimos una solicitud para cambiar la contraseña de tu cuenta en Tauze Class. Toca el botón para crear la nueva contraseña.',
      botao: 'Crear nueva contraseña',
      ignore: 'Si no fuiste tú, ignora este correo: tu contraseña sigue siendo la misma.',
    },
    convite: {
      assunto: 'Te invitaron a Tauze Class',
      titulo: 'Te invitaron',
      corpo: 'Recibiste una invitación para tener una cuenta en Tauze Class, el sitio de clasificados del agro. Toca el botón para crear tu contraseña y entrar.',
      botao: 'Aceptar invitación',
      ignore: 'Si no esperabas esta invitación, ignora este correo.',
    },
    confirmacao: {
      assunto: 'Confirma tu correo en Tauze Class',
      titulo: 'Solo falta confirmar tu correo',
      corpo: 'Tu cuenta en Tauze Class fue creada. Toca el botón para confirmar que este correo es tuyo y crear tu contraseña.',
      botao: 'Confirmar y crear contraseña',
      ignore: 'Si no creaste la cuenta, ignora este correo: sin la confirmación, no funciona.',
    },
    jaTemConta: {
      assunto: 'Ya tienes cuenta en Tauze Class',
      titulo: 'Ya tienes cuenta',
      corpo: 'Alguien intentó crear una cuenta en Tauze Class con este correo, pero ya está registrado. Si fuiste tú, solo tienes que entrar. Si no recuerdas la contraseña, toca "Olvidé mi contraseña" en la pantalla de ingreso.',
      botao: 'Entrar en mi cuenta',
      ignore: 'Si no fuiste tú, ignora este correo: nada cambió en tu cuenta.',
    },
    prazo: 'El enlace vale por 1 hora y solo se puede usar una vez.',
    copiar: 'Si el botón no abre, copia esta dirección en el navegador:',
  },
} as const

/** O código vai depois do #: assim não chega ao servidor nem fica nos registros de acesso. */
export function linkDeAcesso(tipo: Exclude<TipoAcesso, 'jaTemConta'>, tokenHash: string, idioma: Idioma, destino?: string): string {
  const modo = { convite: 'convite', recuperacao: 'reset', confirmacao: 'confirmar' }[tipo]
  // Só um caminho deste site; a tela confere de novo (getSafeRedirect).
  const volta = destino && /^\/(?![\/\\])/.test(destino) ? `&next=${encodeURIComponent(destino)}` : ''
  return `${SITE_URL}${localizedPath('/login', idioma)}?mode=${modo}${volta}#token_hash=${encodeURIComponent(tokenHash)}`
}

export function montarEmailAcesso(tipo: TipoAcesso, link: string, idioma: Idioma): { subject: string; text: string; html: string } {
  const T = TEXTOS[idioma]
  const P = T[tipo]
  const prazo = tipo === 'jaTemConta' ? [] : [T.prazo]
  const href = escaparHtml(link)
  return {
    subject: P.assunto,
    text: [P.corpo, '', link, '', ...prazo, P.ignore, '', 'Tauze Class'].join('\n'),
    html: `<!doctype html><html lang="${idioma === 'es' ? 'es' : 'pt-BR'}"><body style="margin:0;padding:24px 12px;background:#F1F5F3;font-family:'Inter','Segoe UI',Arial,sans-serif;color:#1F2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:12px"><tr><td style="padding:32px 28px">
<p style="margin:0 0 20px;font-size:16px;font-weight:700;color:#15803D">Tauze Class</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${P.titulo}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.6">${P.corpo}</p>
<p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;padding:14px 24px;background:#15803D;color:#FFFFFF;border-radius:8px;font-size:16px;font-weight:700;text-decoration:none">${P.botao}</a></p>
${prazo.map(p => `<p style="margin:0 0 8px;font-size:14px;line-height:1.6">${p}</p>`).join('')}
<p style="margin:0 0 20px;font-size:14px;line-height:1.6">${P.ignore}</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#4B5563">${T.copiar}<br><a href="${href}" style="color:#15803D;word-break:break-all">${href}</a></p>
</td></tr></table></td></tr></table></body></html>`,
  }
}

/**
 * Link que confirma o e-mail e abre a criação da senha. Usa o código de recuperação, que o Supabase
 * também aceita para confirmar (a tela o confere com o tipo 'email'): o de cadastro
 * exigiria a senha para reenviar. Conta já confirmada recebe só um aviso, e apenas
 * no cadastro (`antesDoLink` presente).
 */
export async function enviarConfirmacao(
  admin: SupabaseClient, email: string, idioma: Idioma,
  o: { destino?: string; contaNova?: boolean; antesDoLink?: (userId: string, contaNova: boolean) => Promise<void> } = {},
): Promise<'enviado' | 'ja-confirmada' | 'sem-conta'> {
  const gerar = async () => {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email })
    if (error?.code === 'user_not_found' || error?.status === 404) return null
    if (error || !data.properties?.hashed_token || !data.user) throw new Error(`link de confirmação não gerado: ${error?.code ?? 'sem código'}`)
    return { hash: data.properties.hashed_token, user: data.user }
  }
  let link = await gerar()
  if (!link) return 'sem-conta'
  if (link.user.email_confirmed_at) {
    if (o.antesDoLink) await sendEmail({ to: email, ...montarEmailAcesso('jaTemConta', `${SITE_URL}${localizedPath('/login', idioma)}`, idioma) })
    return 'ja-confirmada'
  }
  if (o.antesDoLink) {
    await o.antesDoLink(link.user.id, !!o.contaNova)
    if (!o.contaNova) link = await gerar()
    if (!link) return 'sem-conta'
  }
  await sendEmail({ to: email, ...montarEmailAcesso('confirmacao', linkDeAcesso('confirmacao', link.hash, idioma, o.destino), idioma) })
  return 'enviado'
}

/** 'sem-conta' = não há conta com esse e-mail. Qualquer outra falha lança erro. */
export async function enviarRecuperacao(admin: SupabaseClient, email: string, idioma: Idioma): Promise<'enviado' | 'sem-conta'> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email })
  if (error?.code === 'user_not_found' || error?.status === 404) return 'sem-conta'
  if (error || !data.properties?.hashed_token) throw new Error(`link de recuperação não gerado: ${error?.code ?? 'sem código'}`)
  await sendEmail({ to: email, ...montarEmailAcesso('recuperacao', linkDeAcesso('recuperacao', data.properties.hashed_token, idioma), idioma) })
  return 'enviado'
}
