import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { sessaoComDuasEtapas } from '@/lib/admin-mfa'
import { isForbiddenOrigin } from '@/lib/csrf-origin'
import { lerJsonLimitado } from '@/lib/read-limited-body'
import { sendEmail } from '@/lib/send-email'
import { idiomaDoDestinatario } from '@/lib/message-emails'
import { montarEmailRecusa } from '@/lib/rejection-email'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Avisa o vendedor por e-mail que o anúncio foi recusado. A recusa já foi
// gravada pela tela; aqui só entra anúncio que esteja mesmo recusado.
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const { data: caller } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
  }

  const body = await lerJsonLimitado(request).catch(() => null) as { adIds?: unknown } | null
  const ids = body?.adIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every(i => typeof i === 'string' && UUID.test(i))) {
    return NextResponse.json({ error: '`adIds` deve ter de 1 a 50 identificadores' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: ads, error } = await admin.from('ads')
    .select('id, user_id, title_pt, title_es, rejection_reason')
    .in('id', [...new Set(ids)]).eq('status', 'rejected')
  if (error) {
    console.error('[notify-rejection] leitura:', error.message)
    return NextResponse.json({ error: 'Falha ao ler os anúncios' }, { status: 500 })
  }

  const donos = [...new Set((ads ?? []).map(a => a.user_id))]
  const { data: perfis } = await admin.from('profiles').select('id, country').in('id', donos)
  const pais = new Map((perfis ?? []).map(p => [p.id, p.country]))

  let enviados = 0, falhas = 0
  // Um por vez: o provedor de e-mail limita envios por segundo.
  for (const ad of ads ?? []) {
    try {
      const { data } = await admin.auth.admin.getUserById(ad.user_id)
      if (!data?.user?.email) { falhas++; continue }
      const idioma = idiomaDoDestinatario(pais.get(ad.user_id))
      const m = montarEmailRecusa({
        idioma, adId: ad.id, motivo: ad.rejection_reason,
        titulo: (idioma === 'es' && ad.title_es) || ad.title_pt || '',
      })
      await sendEmail({ to: data.user.email, ...m })
      enviados++
    } catch (err) {
      falhas++
      console.error(`[notify-rejection] anúncio ${ad.id}:`, err instanceof Error ? err.message : err)
    }
  }
  return NextResponse.json({ enviados, falhas })
}
