import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { excluirConta } from '@/lib/contas/excluir-conta'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Exclusão de conta a pedido da pessoa (LGPD). Não tem volta: exige o e-mail da conta
// digitado, para ninguém excluir a pessoa errada.
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const { data: caller } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })

  const body = await request.json().catch(() => null) as { userId?: unknown; email?: unknown } | null
  const userId = body?.userId, email = body?.email
  if (typeof userId !== 'string' || !UUID.test(userId) || typeof email !== 'string') {
    return NextResponse.json({ error: 'Informe a conta e o e-mail dela.' }, { status: 400 })
  }
  if (userId === user.id) return NextResponse.json({ error: 'Você não pode excluir a própria conta por aqui.' }, { status: 400 })

  const admin = createAdminClient()
  const { data: alvo, error } = await admin.auth.admin.getUserById(userId)
  if (error || !alvo?.user) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 })
  if ((alvo.user.email || '').toLowerCase() !== email.trim().toLowerCase()) {
    return NextResponse.json({ error: 'O e-mail digitado não é o desta conta.' }, { status: 400 })
  }

  try {
    const r = await excluirConta(admin, userId)
    if (!r.ok) return NextResponse.json({ error: r.erro }, { status: r.status })
    revalidatePath('/(public)', 'layout')
    // Sem nome nem e-mail: o registro não pode guardar o que acabou de ser apagado.
    await logAdminAction(supabase, 'delete_account', 'user', userId, { arquivos: r.arquivos, arquivosFalharam: r.arquivosFalharam })
    return NextResponse.json({ success: true, arquivosFalharam: r.arquivosFalharam })
  } catch (err) {
    console.error('[delete-user]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Não foi possível excluir a conta. Tente de novo.' }, { status: 500 })
  }
}
