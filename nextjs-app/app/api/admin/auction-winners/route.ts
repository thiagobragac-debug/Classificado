import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { NextResponse, after } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { telefoneParaWhatsApp } from '@/lib/contas/telefone-whatsapp'
import { avisarVencedores, lancesVencedores } from '@/lib/emails/auction-emails'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Quem deu o maior lance em cada lote de leilões ENCERRADOS.
//  acao "contatos": nome, e-mail e telefone, para repassar à leiloeira.
//  acao "avisar":   e-mail para cada um (quem já recebeu não recebe de novo).
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const { data: caller } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })

  const body = await lerJsonLimitado(request).catch(() => null) as { acao?: unknown; auctionIds?: unknown } | null
  const ids = body?.auctionIds
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(i => typeof i === 'string' && UUID.test(i))) {
    return NextResponse.json({ error: '`auctionIds` deve ter de 1 a 50 identificadores' }, { status: 400 })
  }

  if (body?.acao === 'avisar') {
    after(() => avisarVencedores(ids))
    return NextResponse.json({ ok: true }, { status: 202 })
  }
  if (body?.acao !== 'contatos') return NextResponse.json({ error: '`acao` inválida' }, { status: 400 })

  try {
    const admin = createAdminClient()
    const lances = await lancesVencedores(admin, ids)
    const pessoas = [...new Set(lances.map(l => l.user_id))]
    const perfis = new Map<string, { nome: string; email: string; telefone: string; whatsapp: string | null }>()
    if (pessoas.length) {
      const [{ data: p, error: e1 }, { data: s, error: e2 }] = await Promise.all([
        admin.from('profiles').select('id, name, display_name, country').in('id', pessoas),
        admin.from('user_secrets').select('id, phone_whatsapp, is_blocked').in('id', pessoas),
      ])
      if (e1 || e2) throw new Error((e1 ?? e2)!.message)
      for (const id of pessoas) {
        const perfil = p?.find(x => x.id === id)
        const { data } = await admin.auth.admin.getUserById(id)
        const telefone = s?.find(x => x.id === id)?.phone_whatsapp ?? ''
        perfis.set(id, { nome: (perfil?.name || perfil?.display_name || 'Sem nome') + (s?.find(x => x.id === id)?.is_blocked ? ' (conta bloqueada)' : ''), email: data?.user?.email ?? '', telefone, whatsapp: telefone ? telefoneParaWhatsApp(telefone, perfil?.country) : null })
      }
    }
    const contatos = lances.map(l => ({ lotId: l.lot_id, valor: Number(l.amount), avisadoEm: l.winner_notified_at, ...perfis.get(l.user_id)! }))
    if (contatos.length) await logAdminAction(supabase, 'view_winner_contacts', 'auction_events', ids.join(',').slice(0, 500), { contatos: contatos.length })
    return NextResponse.json({ contatos }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[auction-winners]', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Falha ao ler os contatos' }, { status: 500 })
  }
}
