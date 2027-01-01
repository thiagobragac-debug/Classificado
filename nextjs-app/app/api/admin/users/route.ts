import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { createAdminClient } from '@/lib/supabase-admin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { flattenOne } from '@/lib/supabase'

// Lista usuários para o admin (Gerenciar Usuários).
//
// A página fazia essa consulta direto do browser com getSupabase() (cliente anon, sujeito a RLS). A
// RLS de user_secrets só libera auth.uid() = id — ou seja, o admin só via o PRÓPRIO user_secrets, e o
// join `user_secrets(is_blocked, plan, email)` vinha `null` para qualquer outro usuário. Resultado
// real: "Assinantes" sempre mostrava 0 e nenhum usuário real (fora o próprio admin) jamais tinha seu
// plano/status de bloqueio exibidos corretamente, mesmo com assinaturas pagas de verdade no banco.
// Mesmo motivo pelo qual /api/admin/block-user já existe como rota de servidor em vez de escrita
// direta do browser.
function planLabel(raw: string | null | undefined) {
  const p = (raw || '').toLowerCase()
  if (p === 'premium') return 'Premium'
  if (p === 'pro') return 'Pro'
  return 'Grátis'
}

type Segredos = { is_blocked: boolean | null; plan: string | null; email: string | null; phone_whatsapp: string | null }
type LinhaPerfil = {
  id: string
  user_secrets: Segredos | Segredos[] | null
  ads: { count: number } | { count: number }[] | null
}

export async function GET(request: Request) {
  const { erro, supabase } = await exigirAdmin()
  if (erro) return erro

  // A rota trazia até 1.500 perfis de uma vez e a página filtrava/paginava tudo em memória — acima
  // disso, usuários mais antigos somem da lista em silêncio. Agora busca/filtro/paginação rodam de
  // verdade no servidor via .range(); `export=true` ignora a paginação (usado só pelo botão "Exportar
  // CSV", que precisa de todos os resultados filtrados, não só da página atual).
  const url = new URL(request.url)

  // KPIs do topo da tela: contagens globais, não afetadas pelo filtro/busca
  // atual — mesmo padrão já usado no dashboard e em /admin/denuncias.
  if (url.searchParams.get('counts') === 'true') {
    const admin = createAdminClient()
    const [totalRes, blockedRes, proRes, premiumRes, acessosRes] = await Promise.all([
      admin.from('profiles').select('*', { count: 'exact', head: true }),
      admin.from('user_secrets').select('*', { count: 'exact', head: true }).eq('is_blocked', true),
      admin.from('user_secrets').select('*', { count: 'exact', head: true }).eq('plan', 'pro'),
      admin.from('user_secrets').select('*', { count: 'exact', head: true }).eq('plan', 'premium'),
      admin.rpc('admin_acessos_resumo').maybeSingle(),
    ])
    const firstError = [totalRes, blockedRes, proRes, premiumRes].find(r => r.error)?.error
    if (firstError) return NextResponse.json({ error: firstError.message }, { status: 500 })
    const total = totalRes.count || 0
    const assinantes = (proRes.count || 0) + (premiumRes.count || 0)
    return NextResponse.json({ total, assinantes, free: total - assinantes, blocked: blockedRes.count || 0, acessos: acessosRes.error ? null : acessosRes.data })
  }

  // Histórico de visitas de uma pessoa (janela de detalhes).
  const visitasDe = url.searchParams.get('visitas')
  if (visitasDe) {
    const { data, count, error } = await createAdminClient().from('visitas_usuario')
      .select('inicio, aparelho', { count: 'exact' }).eq('user_id', visitasDe).order('inicio', { ascending: false }).limit(200)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ visitas: data, total: count || 0 })
  }

  const isExport = url.searchParams.get('export') === 'true'
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1') || 1)
  const pageSize = Math.min(100, Math.max(1, parseInt(url.searchParams.get('pageSize') || '15') || 15))
  const search = url.searchParams.get('search')?.trim() || ''
  const status = url.searchParams.get('status') || '' // 'blocked' | 'active'
  const country = url.searchParams.get('country')?.trim() || ''
  const plan = url.searchParams.get('plan') || '' // 'free' | 'pro' | 'premium'

  const acesso = url.searchParams.get('acesso') || '' // 'hoje' | '7d' | '30d' | 'parados'

  const admin = createAdminClient()

  // Busca de /admin/anuncios: só os identificadores de quem bate com o texto.
  if (url.searchParams.get('ids') === 'true') {
    if (!search) return NextResponse.json({ ids: [] })
    const { data, error } = await admin.rpc('admin_filtrar_usuarios', { p_busca: search, p_status: '', p_pais: '', p_plano: '', p_limite: 500, p_inicio: 0 })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ids: ((data || []) as { id: string }[]).map(l => l.id) })
  }

  // status/plano/e-mail vivem em user_secrets e nome/país em profiles. O filtro buscava os IDs de um
  // lado e os mandava na URL da outra consulta: o PostgREST corta em 1000 linhas sem avisar e a URL
  // estoura bem antes disso, então com volume os filtros perdiam gente ou davam erro. Agora o banco
  // filtra as duas tabelas juntas e devolve só os IDs da página.
  const POR_LOTE = 200
  async function buscarLote(limite: number, inicio: number) {
    const { data: ids, error: idsErr } = await admin.rpc('admin_filtrar_usuarios', {
      p_busca: search, p_status: status, p_pais: country, p_plano: plan, p_limite: limite, p_inicio: inicio, ...(acesso ? { p_acesso: acesso } : {}),
    })
    if (idsErr) throw new Error(idsErr.message)
    const linhas = (ids || []) as Array<{ id: string; total: number }>
    if (linhas.length === 0) return { linhas: [] as LinhaPerfil[], total: 0 }
    const [{ data: perfis, error: perfisErr }, { data: acessos, error: acessosErr }] = await Promise.all([
      admin.from('profiles')
        .select('*, user_secrets(is_blocked, plan, email, phone_whatsapp), ads(count)')
        .in('id', linhas.map(l => l.id)),
      admin.rpc('admin_acessos', { p_ids: linhas.map(l => l.id) }),
    ])
    if (perfisErr) throw new Error(perfisErr.message)
    // Sem os acessos a lista ainda serve: a coluna fica com um traço.
    if (acessosErr) console.error('[admin/users] acessos:', acessosErr.message)
    const acessoDe = new Map(((acessos || []) as Array<{ id: string; ultimo: string | null; visitas: number; dias: number }>).map(({ id, ...a }) => [id, a]))
    const porId = new Map((perfis || []).map((p: LinhaPerfil) => [p.id, { ...p, acessos: acessoDe.get(p.id) ?? null }]))
    return { linhas: linhas.map(l => porId.get(l.id)).filter(Boolean) as LinhaPerfil[], total: Number(linhas[0].total) }
  }

  let data: LinhaPerfil[] = []
  let count = 0
  try {
    if (isExport) {
      for (let inicio = 0; ; inicio += POR_LOTE) {
        const lote = await buscarLote(POR_LOTE, inicio)
        data.push(...lote.linhas)
        // Pelo total, não pelo tamanho do lote: um perfil a menos encerrava a exportação antes do fim.
        if (inicio + POR_LOTE >= lote.total) break
      }
      count = data.length
    } else {
      const lote = await buscarLote(pageSize, (page - 1) * pageSize)
      data = lote.linhas
      count = lote.total
    }
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }

  const users = data.map((u: LinhaPerfil) => ({
    ...u,
    is_blocked: flattenOne(u.user_secrets)?.is_blocked,
    plan: planLabel(flattenOne(u.user_secrets)?.plan),
    email: flattenOne(u.user_secrets)?.email,
    // phone_whatsapp mudou de profiles pra user_secrets (ver migration 20260829130000).
    phone_whatsapp: flattenOne(u.user_secrets)?.phone_whatsapp,
    ads_count: Array.isArray(u.ads) ? u.ads[0]?.count : (u.ads?.count || 0),
    user_secrets: undefined,
    ads: undefined,
  }))

  // Nomes, e-mails e telefones de todos num arquivo só: fica registrado quem baixou.
  if (isExport) await logAdminAction(supabase, 'export_users', 'user', null, { quantidade: count })

  return NextResponse.json({ users, total: count })
}
