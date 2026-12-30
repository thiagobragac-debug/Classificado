import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { excluirConta } from '@/lib/contas/excluir-conta'

const LOGIN_RECENTE_S = 30 * 60

const recusa = (motivo: string, status: number) => NextResponse.json({ error: motivo }, { status })

/** A pessoa digitou a senha (ou entrou pelo Google) há pouco? A renovação da sessão não conta. */
function entrouHaPouco(amr: unknown): boolean {
  if (!Array.isArray(amr)) return false
  const ultimo = Math.max(0, ...amr.map(a => Number((a as { timestamp?: unknown })?.timestamp) || 0))
  return ultimo > 0 && Date.now() / 1000 - ultimo <= LOGIN_RECENTE_S
}

// A própria pessoa exclui a conta (LGPD, art. 18). Não tem volta: exige o e-mail digitado e
// entrada recente, para um celular esquecido aberto não bastar.
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return recusa('forbidden', 403)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return recusa('sem_login', 401)
  if (!(await dentroDoLimiteFallback({ bucket: `excluir_conta_${user.id}`, limit: 5, windowSeconds: 600, logPrefix: 'account/delete' }))) return recusa('muitas', 429)

  const body = await request.json().catch(() => null) as { email?: unknown } | null
  if (typeof body?.email !== 'string' || !user.email || body.email.trim().toLowerCase() !== user.email.toLowerCase()) return recusa('email_diferente', 400)

  const { data } = await supabase.auth.getClaims()
  if (data?.claims?.sub !== user.id || !entrouHaPouco(data.claims.amr)) return recusa('entrar_de_novo', 403)
  const duasEtapas = (user.factors || []).some(f => f.status === 'verified')
  if (duasEtapas && data.claims.aal !== 'aal2') return recusa('entrar_de_novo', 403)

  try {
    const r = await excluirConta(createAdminClient(), user.id)
    if (!r.ok) return recusa(r.motivo ?? 'falhou', r.status)
    revalidatePath('/(public)', 'layout')
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[account/delete]', err instanceof Error ? err.message : err)
    return recusa('falhou', 500)
  }
}
