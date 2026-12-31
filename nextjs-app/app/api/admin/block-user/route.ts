import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase-server'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { createAdminClient } from '@/lib/supabase-admin'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { pararCobranca } from '@/lib/contas/parar-cobranca'

// Bloqueia/desbloqueia usuários.
//
// Precisa existir como rota de servidor por dois motivos:
//
//  1. is_blocked passou a ser coluna privilegiada (migration
//     20260822120000_user_secrets_privilege_guard.sql) — só o service_role
//     escreve nela. O painel fazia esse update direto do browser, o que a RLS
//     já barrava de qualquer forma (a policy de UPDATE exige auth.uid() = id,
//     ou seja, o admin só conseguiria bloquear a si mesmo).
//
//  2. Com is_blocked dentro do JWT, escrever a flag não basta: o token que o
//     usuário já tem em mãos continua dizendo is_blocked=false até expirar.
//     Revogamos as sessões para matar o refresh token na hora.

/** Quais destas contas têm lance em leilão ao vivo: o admin decide se anula (anular_lances_da_conta). */
async function comLanceAoVivo(admin: ReturnType<typeof createAdminClient>, userIds: string[]): Promise<string[]> {
  const { data: leiloes, error } = await admin.from('auction_events').select('id').eq('status', 'live')
  const { data: lotes, error: e2 } = leiloes?.length ? await admin.from('auction_lots').select('id').in('auction_id', leiloes.map(l => l.id)) : { data: [], error: null }
  const vivos = new Set((lotes ?? []).map(l => l.id))
  const { data: lances, error: e3 } = vivos.size ? await admin.from('auction_lot_bids').select('user_id, lot_id').in('user_id', userIds).order('created_at', { ascending: false }).limit(1000) : { data: [], error: null }
  const erro = error || e2 || e3
  if (erro) console.error('[block-user] lances ao vivo não conferidos:', erro.message)
  return [...new Set((lances ?? []).filter(l => vivos.has(l.lot_id)).map(l => l.user_id as string))]
}

export async function POST(request: Request) {
  // BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS,
  // 2026-09-24): ver comentário em lib/seguranca/csrf-origin.ts — rota admin mais
  // privilegiada, sem checagem de Origin antes desta correção.
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // ─── Quem está chamando é admin? ────────────────────────────────
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  }

  const { data: caller } = await supabase
    .from('user_secrets')
    .select('is_admin')
    .eq('id', user.id)
    .single()

  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
  }

  // ─── Payload ────────────────────────────────────────────────────
  let body: { userIds?: unknown; blocked?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  const { userIds, blocked } = body

  if (typeof blocked !== 'boolean') {
    return NextResponse.json({ error: '`blocked` deve ser boolean' }, { status: 400 })
  }
  if (!Array.isArray(userIds) || userIds.length === 0 || !userIds.every(id => typeof id === 'string')) {
    return NextResponse.json({ error: '`userIds` deve ser um array de strings não vazio' }, { status: 400 })
  }
  if (userIds.includes(user.id)) {
    return NextResponse.json({ error: 'Um admin não pode bloquear a si mesmo' }, { status: 400 })
  }

  // ─── Escrita + revogação ────────────────────────────────────────
  const admin = createAdminClient()

  // BUG CORRIGIDO (auditoria de segurança, 2026-08-30): is_admin em
  // user_secrets é um booleano plano — não existe hierarquia entre admins
  // (nenhum "super_admin"). Sem esta checagem, uma única conta admin
  // comprometida (sessão roubada, XSS) conseguia banir instantaneamente
  // (ban_duration de ~100 anos) todos os outros admins da plataforma,
  // incluindo o dono da conta, sem segunda aprovação. Bloquear outro admin
  // continua possível diretamente no banco, se o negócio precisar disso —
  // só deixa de ser um botão de um clique na API.
  if (blocked) {
    const { data: targetsAdmin } = await admin
      .from('user_secrets')
      .select('id')
      .in('id', userIds)
      .eq('is_admin', true)

    if (targetsAdmin && targetsAdmin.length > 0) {
      return NextResponse.json(
        { error: 'Não é possível bloquear outro administrador por aqui.' },
        { status: 403 }
      )
    }
  }

  const { error } = await admin
    .from('user_secrets')
    .update({ is_blocked: blocked })
    .in('id', userIds)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // As páginas públicas ficam até 1 h em cache: sem isto, os anúncios e o perfil
  // continuariam no ar (ou fora dele, ao desbloquear) até o prazo vencer.
  revalidatePath('/(public)', 'layout')

  // Ban nativo do GoTrue, espelhando a flag. É o que realmente corta o acesso:
  // o refresh token passa a ser rejeitado na hora e o login volta a falhar.
  // Sem isso, o JWT que o usuário já tem continuaria dizendo is_blocked=false
  // até expirar. `is_blocked` segue existindo porque a RLS de `ads` usa ela
  // para esconder os anúncios de quem foi bloqueado.
  const banFailures: string[] = []
  await Promise.all(
    userIds.map(async (id) => {
      const { error: banError } = await admin.auth.admin.updateUserById(id, {
        ban_duration: blocked ? '876000h' : 'none', // ~100 anos / sem ban
      })
      if (banError) banFailures.push(id)
    })
  )

  // Bloqueado não consegue entrar para cancelar: sem isto o cartão seguia sendo
  // cobrado. Falha aqui não desfaz o bloqueio; o admin é avisado na tela.
  let cobranca: { canceladas: number; falhas: string[] | null } = { canceladas: 0, falhas: [] }
  if (blocked) {
    cobranca = await pararCobranca(admin, userIds).catch(err => {
      console.error('[block-user]', err?.message || err)
      return { canceladas: 0, falhas: null }
    })
  }
  const cobrancaFalhou = cobranca.falhas === null || cobranca.falhas.length > 0

  if (banFailures.length > 0) {
    console.error('[block-user] flag gravada mas ban não aplicado para:', banFailures.join(', '))
    return NextResponse.json(
      {
        error: 'Flag atualizada, mas o ban de autenticação falhou para alguns usuários. Eles seguem com sessão ativa.',
        failed: banFailures,
        cobrancaFalhou,
      },
      { status: 502 }
    )
  }

  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // ver lib/seguranca/admin-audit.ts — nenhuma ação admin registrava quem fez o quê.
  await logAdminAction(supabase, blocked ? 'block_user' : 'unblock_user', 'user', userIds.join(','), { userIds, ...(blocked ? { cobranca } : {}) })

  const lancesAoVivo = blocked ? await comLanceAoVivo(admin, userIds) : []

  return NextResponse.json({ success: true, lancesAoVivo, updated: userIds.length, assinaturasCanceladas: cobranca.canceladas, cobrancaFalhou })
}
