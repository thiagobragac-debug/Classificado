import type { SupabaseClient } from '@supabase/supabase-js'

export const ROTA_MFA_ADMIN = '/verificacao-admin'

/**
 * A sessão passou pela verificação em duas etapas (senha + código)?
 * getClaims() valida a assinatura do JWT; o nível (`aal`) é emitido pelo
 * Supabase e não pode ser alterado pelo navegador. Na dúvida, false.
 */
export async function sessaoComDuasEtapas(supabase: Pick<SupabaseClient, 'auth'>): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getClaims()
    return data?.claims?.aal === 'aal2'
  } catch {
    return false
  }
}

/** Só aceita destino dentro do painel de admin. */
export function destinoAdmin(raw: unknown): string {
  return typeof raw === 'string' && /^\/admin(?:[/?][\w\-./?=&%]*)?$/.test(raw) && !raw.includes('..') ? raw : '/admin'
}
