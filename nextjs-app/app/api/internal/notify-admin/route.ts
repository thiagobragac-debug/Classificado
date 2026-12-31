import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import { montarEmailAdmin, type PendenciasAdmin } from '@/lib/emails/admin-aviso-email'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { enviarSemBloquear } from '@/lib/emails/subscription-emails'

// Aviso ao administrador: cadastros novos e itens esperando decisão. Quem decide QUANDO
// chamar é o banco (avisar_admin(), a cada 10 min, só se houver novidade). A marca
// "avisado até" só avança depois do envio: se o e-mail falhar, a próxima chamada repete.
//
// Mesma autenticação das demais rotas /api/internal/*: Bearer CRON_SECRET.
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const [{ data: marca, error: marcaErr }, { data: admins, error: adminsErr }] = await Promise.all([
    supabase.from('avisos_admin').select('ate').single(),
    supabase.from('user_secrets').select('id').eq('is_admin', true),
  ])
  if (marcaErr || adminsErr || !marca) {
    console.error('[NotifyAdmin] Falha ao ler a marca ou os admins:', marcaErr?.message || adminsErr?.message)
    return NextResponse.json({ error: 'Falha ao preparar o aviso.' }, { status: 500 })
  }

  const { data, error } = await supabase.rpc('pendencias_admin', { p_desde: marca.ate, p_cobranca: true })
  if (error || !data) {
    console.error('[NotifyAdmin] Falha ao listar pendências:', error?.message)
    return NextResponse.json({ error: 'Falha ao listar pendências.' }, { status: 500 })
  }
  const pendencias = data as PendenciasAdmin
  const mensagem = montarEmailAdmin(pendencias)
  if (!mensagem) return NextResponse.json({ enviados: 0 })

  const envios = await Promise.all((admins ?? []).map(async ({ id }) => {
    const { data: conta } = await supabase.auth.admin.getUserById(id as string)
    const email = conta?.user?.email
    return email ? enviarSemBloquear(email, mensagem, 'aviso-admin') : false
  }))
  const enviados = envios.filter(Boolean).length
  if (enviados === 0) {
    // A chamada se repete a cada 10 minutos: um registro por dia basta para aparecer em Monitoramento.
    const { count } = await supabase.from('webhook_failures').select('id', { count: 'exact', head: true })
      .eq('reason', 'admin_notice_not_sent').gte('created_at', new Date(Date.now() - 86400000).toISOString())
    if (!count) await logWebhookFailure(supabase, 'site', 'aviso-admin', 'admin_notice_not_sent')
    return NextResponse.json({ error: 'Nenhum e-mail enviado.' }, { status: 500 })
  }

  const { error: gravarErr } = await supabase.from('avisos_admin').update({ ate: pendencias.agora }).eq('id', true)
  if (gravarErr) {
    console.error('[NotifyAdmin] E-mail enviado, mas a marca não avançou:', gravarErr.message)
    return NextResponse.json({ error: 'Falha ao registrar o aviso.' }, { status: 500 })
  }
  return NextResponse.json({ enviados })
}
