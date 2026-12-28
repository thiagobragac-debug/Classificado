import type { SupabaseClient } from '@supabase/supabase-js'
import { SITE_URL, localizedPath } from '@/lib/idioma/locale'
import { escaparHtml, type Idioma } from '@/lib/emails/message-emails'
import { sendEmail } from '@/lib/emails/send-email'

// Links de acesso (recuperar senha e convite) enviados pelo próprio site.
// O envio do Supabase usa outra chave, configurada só no painel dele, e parava
// sem ninguém perceber; aqui vale a mesma chave dos demais avisos do site.

export type TipoAcesso = 'recuperacao' | 'convite'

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
    prazo: 'El enlace vale por 1 hora y solo se puede usar una vez.',
    copiar: 'Si el botón no abre, copia esta dirección en el navegador:',
  },
} as const

/** O código vai depois do #: assim não chega ao servidor nem fica nos registros de acesso. */
export function linkDeAcesso(tipo: TipoAcesso, tokenHash: string, idioma: Idioma): string {
  const modo = tipo === 'convite' ? 'convite' : 'reset'
  return `${SITE_URL}${localizedPath('/login', idioma)}?mode=${modo}#token_hash=${encodeURIComponent(tokenHash)}`
}

export function montarEmailAcesso(tipo: TipoAcesso, link: string, idioma: Idioma): { subject: string; text: string; html: string } {
  const T = TEXTOS[idioma]
  const P = T[tipo]
  const href = escaparHtml(link)
  return {
    subject: P.assunto,
    text: [P.corpo, '', link, '', T.prazo, P.ignore, '', 'Tauze Class'].join('\n'),
    html: `<!doctype html><html lang="${idioma === 'es' ? 'es' : 'pt-BR'}"><body style="margin:0;padding:24px 12px;background:#F1F5F3;font-family:'Inter','Segoe UI',Arial,sans-serif;color:#1F2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:12px"><tr><td style="padding:32px 28px">
<p style="margin:0 0 20px;font-size:16px;font-weight:700;color:#15803D">Tauze Class</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${P.titulo}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.6">${P.corpo}</p>
<p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;padding:14px 24px;background:#15803D;color:#FFFFFF;border-radius:8px;font-size:16px;font-weight:700;text-decoration:none">${P.botao}</a></p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.6">${T.prazo}</p>
<p style="margin:0 0 20px;font-size:14px;line-height:1.6">${P.ignore}</p>
<p style="margin:0;font-size:12px;line-height:1.6;color:#4B5563">${T.copiar}<br><a href="${href}" style="color:#15803D;word-break:break-all">${href}</a></p>
</td></tr></table></td></tr></table></body></html>`,
  }
}

/** 'sem-conta' = não há conta com esse e-mail. Qualquer outra falha lança erro. */
export async function enviarRecuperacao(admin: SupabaseClient, email: string, idioma: Idioma): Promise<'enviado' | 'sem-conta'> {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email })
  if (error?.code === 'user_not_found' || error?.status === 404) return 'sem-conta'
  if (error || !data.properties?.hashed_token) throw new Error(`link de recuperação não gerado: ${error?.code ?? 'sem código'}`)
  await sendEmail({ to: email, ...montarEmailAcesso('recuperacao', linkDeAcesso('recuperacao', data.properties.hashed_token, idioma), idioma) })
  return 'enviado'
}
