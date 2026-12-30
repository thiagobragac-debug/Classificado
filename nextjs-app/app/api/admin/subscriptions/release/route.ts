import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { flattenOne } from '@/lib/supabase'
import { enviarSemBloquear, idiomaPorPais, montarEmailLiberacao } from '@/lib/emails/subscription-emails'

// Quem desistiu duas vezes em 12 meses espera a decisão da equipe (lib/contas/desistencias-repetidas.ts).
async function exigirAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }), supabase }
  const { data: caller } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) return { erro: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }), supabase }
  return { erro: null, supabase }
}

type Pessoa = { name: string | null; user_secrets: { email: string | null } | { email: string | null }[] | null }

export async function GET() {
  const { erro } = await exigirAdmin()
  if (erro) return erro
  // As recusadas continuam na lista: é por aqui que a equipe volta atrás.
  const { data, error } = await createAdminClient().from('liberacoes_assinatura')
    .select('user_id, desistencias, pedido_em, decisao, profiles!user_id(name, user_secrets(email))')
    .or('decisao.is.null,decisao.eq.recusada').order('pedido_em', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ pedidos: (data ?? []).map(p => {
    const pessoa = flattenOne(p.profiles as unknown as Pessoa | Pessoa[] | null)
    return { userId: p.user_id, desistencias: p.desistencias, pedidoEm: p.pedido_em, recusada: p.decisao === 'recusada', nome: pessoa?.name ?? null, email: flattenOne(pessoa?.user_secrets ?? null)?.email ?? null }
  }) })
}

export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { erro, supabase } = await exigirAdmin()
  if (erro) return erro
  const { userId, decisao } = await request.json().catch(() => ({}))
  if (typeof userId !== 'string' || !['liberada', 'recusada'].includes(decisao)) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })

  const admin = createAdminClient()
  const { data, error } = await admin.from('liberacoes_assinatura')
    .update({ decisao, decidido_em: new Date().toISOString() }).eq('user_id', userId).select('user_id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 })
  await logAdminAction(supabase, decisao === 'liberada' ? 'subscription_release' : 'subscription_refuse', 'user', userId)

  const [{ data: conta }, { data: perfil }] = await Promise.all([admin.auth.admin.getUserById(userId), admin.from('profiles').select('country').eq('id', userId).maybeSingle()])
  if (conta?.user?.email) await enviarSemBloquear(conta.user.email, montarEmailLiberacao(decisao === 'liberada', idiomaPorPais(perfil?.country)), 'liberação de assinatura')
  return NextResponse.json({ success: true })
}
