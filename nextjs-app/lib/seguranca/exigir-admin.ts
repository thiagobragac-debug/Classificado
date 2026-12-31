import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'

/**
 * Porta das rotas /api/admin: exige login, conta de administrador não bloqueada
 * e verificação em duas etapas. Na dúvida (erro do banco), recusa. `supabase` é o cliente da
 * sessão do admin, o que o registro de ações precisa para saber quem fez.
 */
export async function exigirAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }), supabase: null, user: null }

  const { data: caller, error } = await supabase.from('user_secrets').select('is_admin, is_blocked').eq('id', user.id).single()
  if (error || !caller?.is_admin || caller.is_blocked || !(await sessaoComDuasEtapas(supabase))) {
    return { erro: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }), supabase: null, user: null }
  }
  return { erro: null, supabase, user }
}
