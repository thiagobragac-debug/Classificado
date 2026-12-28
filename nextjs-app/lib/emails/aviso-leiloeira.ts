import { sendEmail } from '@/lib/emails/send-email'
import { createAdminClient } from '@/lib/supabase-admin'
import { SITE_URL } from '@/lib/idioma/locale'
import { trechoDaMensagem } from '@/lib/emails/message-emails'
import { whatsappDigitado } from '@/lib/contas/telefone-whatsapp'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'

// Aviso ao administrador de que uma leiloeira pediu para divulgar um leilão.
// Nunca lança: o pedido já está gravado em contact_messages.

/** O formulário é público: um robô não pode gastar a cota de e-mails do site. */
const MAX_POR_HORA = 10

export function montarEmailPedidoLeiloeira(p: { nome: string; telefone: string; mensagem: string }) {
  const nome = trechoDaMensagem(p.nome, 100)
  const whats = whatsappDigitado(p.telefone)
  return {
    subject: `Pedido de leilão: ${nome}`,
    text: ['Uma leiloeira quer divulgar um leilão no Tauze Class.', '', p.mensagem.trim(), '',
      ...(whats ? [`Responder pelo WhatsApp: https://wa.me/${whats}`] : []),
      `Ver no painel: ${SITE_URL}/admin/mensagens-contato`, '',
      'Os dados foram digitados por quem fez o pedido. Confira antes de abrir links ou combinar valores.'].join('\n'),
  }
}

export async function avisarPedidoLeiloeira(p: { nome: string; telefone: string; mensagem: string }): Promise<number> {
  try {
    if (!await dentroDoLimiteFallback({ bucket: 'aviso_pedido_leiloeira', limit: MAX_POR_HORA, windowSeconds: 3600, logPrefix: 'aviso-leiloeira' })) {
      console.warn('[aviso-leiloeira] limite por hora atingido; o pedido está no painel')
      return 0
    }
    const admin = createAdminClient()
    const { data: admins, error } = await admin.from('user_secrets').select('id').eq('is_admin', true)
    if (error) throw new Error(error.message)
    const envios = await Promise.allSettled((admins ?? []).map(async ({ id }) => {
      const { data, error: contaErr } = await admin.auth.admin.getUserById(id)
      if (contaErr || !data.user?.email) throw new Error(contaErr?.message ?? 'administrador sem e-mail')
      await sendEmail({ to: data.user.email, ...montarEmailPedidoLeiloeira(p) })
    }))
    for (const e of envios) if (e.status === 'rejected') console.error('[aviso-leiloeira] não enviado:', e.reason?.message ?? e.reason)
    return envios.filter(e => e.status === 'fulfilled').length
  } catch (err) {
    console.error('[aviso-leiloeira] não enviado:', err instanceof Error ? err.message : err)
    return 0
  }
}
