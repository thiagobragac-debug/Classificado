import type { createAdminClient } from '@/lib/supabase-admin'
import { enviarSemBloquear, idiomaPorPais } from '@/lib/emails/subscription-emails'
import { SITE_URL, localizedPath } from '@/lib/idioma/locale'

export function montarEmailVerificacao(aprovado: boolean, motivo: string | null, idioma: 'pt' | 'es'): { subject: string; text: string } {
  const es = idioma === 'es'
  const link = SITE_URL + localizedPath(aprovado ? '/painel' : '/painel/verificacao', idioma)
  const linhas = aprovado
    ? es
      ? ['Revisamos tus documentos y tu identidad está verificada. El sello de vendedor verificado ya aparece en tu perfil y en tus anuncios.', `Tu panel: ${link}`]
      : ['Conferimos seus documentos e sua identidade está verificada. O selo de vendedor verificado já aparece no seu perfil e nos seus anúncios.', `Seu painel: ${link}`]
    : es
      ? ['No pudimos aprobar la verificación de tu identidad.', ...(motivo ? [`Motivo: ${motivo}`] : []), `Puedes enviar los documentos de nuevo aquí: ${link}`]
      : ['Não conseguimos aprovar a verificação da sua identidade.', ...(motivo ? [`Motivo: ${motivo}`] : []), `Você pode enviar os documentos de novo aqui: ${link}`]
  return {
    subject: aprovado ? (es ? 'Tu identidad fue verificada' : 'Sua identidade foi verificada') : (es ? 'Tu verificación no fue aprobada' : 'Sua verificação não foi aprovada'),
    text: [es ? 'Hola,' : 'Olá,', '', ...linhas, '', 'Tauze Class'].join('\n'),
  }
}

/** Nunca lança: a decisão do admin já foi gravada. */
export async function avisarResultadoVerificacao(admin: ReturnType<typeof createAdminClient>, userId: string, aprovado: boolean, motivo: string | null): Promise<void> {
  try {
    const [{ data: conta }, { data: perfil }] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      admin.from('profiles').select('country').eq('id', userId).maybeSingle(),
    ])
    if (conta?.user?.email) await enviarSemBloquear(conta.user.email, montarEmailVerificacao(aprovado, motivo, idiomaPorPais(perfil?.country)), 'resultado da verificação')
  } catch (err) {
    console.error('[verificacao-email]', err instanceof Error ? err.message : err)
  }
}
