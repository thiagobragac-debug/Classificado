import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { createAdminClient } from '@/lib/supabase-admin'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { linkDeAcesso, montarEmailAcesso } from '@/lib/emails/acesso-emails'
import { EmailNaoConfiguradoError, sendEmail } from '@/lib/emails/send-email'
import { logAdminAction } from '@/lib/seguranca/admin-audit'

// Convida um usuário por e-mail.
//
// Esta rota NÃO tinha autenticação nenhuma: qualquer pessoa podia fazer POST
// com um e-mail arbitrário e o servidor disparava um convite do Supabase
// usando a service_role key. Na prática era um relay de e-mail aberto em nome
// do domínio — spam, queima de reputação de envio, estouro da cota de e-mails
// do projeto e criação de convites indesejados.
//
// Agora exige sessão válida + is_admin, checado no servidor.

export async function POST(request: Request) {
  // Ver comentário em lib/seguranca/csrf-origin.ts.
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { erro, supabase } = await exigirAdmin()
  if (erro) return erro

  let body: { email?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const { email } = body
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return NextResponse.json({ error: 'E-mail inválido' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email })
  const token = data?.properties?.hashed_token

  if (error || !token) {
    const jaExiste = error?.code === 'email_exists' || error?.code === 'user_already_exists'
    if (!jaExiste) console.error('[invite] convite não gerado:', error?.code, error?.message)
    return jaExiste
      ? NextResponse.json({ error: 'Já existe uma conta com este e-mail.' }, { status: 409 })
      : NextResponse.json({ error: 'Não foi possível criar o convite. Tente de novo em instantes.' }, { status: 500 })
  }

  try {
    await sendEmail({ to: email, ...montarEmailAcesso('convite', linkDeAcesso('convite', token, 'pt'), 'pt') })
  } catch (err) {
    // A conta fica pendente; convidar de novo o mesmo e-mail gera outro link.
    console.error('[invite] e-mail não enviado:', err instanceof Error ? err.message : err)
    return NextResponse.json({
      error: err instanceof EmailNaoConfiguradoError ? err.message : 'O e-mail do convite não foi enviado. Tente convidar de novo.',
    }, { status: 502 })
  }

  // Ver lib/seguranca/admin-audit.ts — nenhuma ação admin registrava quem fez o quê.
  await logAdminAction(supabase, 'invite_user', 'user', data.user?.id ?? null, { email })

  return NextResponse.json({ success: true, user: data.user })
}
