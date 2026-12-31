import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { createAdminClient } from '@/lib/supabase-admin'
import { sendEmail, EmailNaoConfiguradoError } from '@/lib/emails/send-email'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'

// Botão "Enviar resposta" em /admin/mensagens-contato — dispara um e-mail de
// verdade pro remetente original (msg.email, nunca um endereço vindo do
// corpo da requisição — mesmo se o painel admin fosse comprometido via XSS,
// não dá pra usar esta rota como relay pra endereço arbitrário) e grava a
// resposta em contact_messages (histórico consultável, não só "marcado como
// respondida" — ver migration 20260907230000).
export async function POST(request: Request) {
  // Ver comentário em lib/seguranca/csrf-origin.ts.
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { erro, user } = await exigirAdmin()
  if (erro) return erro

  let body: { id?: unknown; reply?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const id = typeof body.id === 'string' ? body.id : ''
  const reply = typeof body.reply === 'string' ? body.reply.trim() : ''
  if (!id || reply.length < 5 || reply.length > 5000) {
    return NextResponse.json({ error: 'Resposta inválida (mínimo 5, máximo 5000 caracteres).' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: msg, error: findError } = await admin
    .from('contact_messages')
    .select('id, name, email, subject, lang')
    .eq('id', id)
    .single()

  if (findError || !msg) return NextResponse.json({ error: 'Mensagem não encontrada.' }, { status: 404 })
  if (!msg.email) return NextResponse.json({ error: 'Esta pessoa não informou e-mail. Responda pelo WhatsApp.' }, { status: 400 })

  try {
    await sendEmail({
      to: msg.email,
      subject: `Re: ${msg.subject}`,
      text: msg.lang === 'es' ? `Hola ${msg.name},\n\n${reply}\n\n— Equipo Tauze Class` : `Olá ${msg.name},\n\n${reply}\n\n— Equipe Tauze Class`,
    })
  } catch (err) {
    if (err instanceof EmailNaoConfiguradoError) {
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    return NextResponse.json({ error: (err as Error).message || 'Falha ao enviar a resposta.' }, { status: 500 })
  }

  const agora = new Date().toISOString()
  const { error: updateError } = await admin
    .from('contact_messages')
    .update({ admin_reply: reply, replied_at: agora, replied_by: user.id, status: 'resolved', resolved_at: agora })
    .eq('id', id)

  if (updateError) {
    // O e-mail já saiu — não falha a requisição por causa disso, mas loga
    // pro admin não achar que nada aconteceu.
    return NextResponse.json({ success: true, warning: 'E-mail enviado, mas houve erro ao salvar o histórico: ' + updateError.message })
  }

  return NextResponse.json({ success: true })
}
