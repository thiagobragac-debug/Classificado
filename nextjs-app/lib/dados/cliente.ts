import { createBrowserClient } from '@supabase/ssr'

export const SUPABASE_URL  = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
export const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

// PostgREST embeda relação 1:1 ora como objeto, ora como array de 1 item
// (depende de FK/inferência de cardinalidade) — usado nos vários lugares que
// juntam profiles/ads com user_secrets (relação 1:1 por id compartilhado).
export function flattenOne<T>(rel: T | T[] | null | undefined): T | null {
  return (Array.isArray(rel) ? rel[0] : rel) ?? null;
}

// Singleton do cliente (browser)
let _sb: ReturnType<typeof createBrowserClient> | null = null;
export function getSupabase() {
  if (!_sb) {
    // BUG CORRIGIDO (auditoria de segurança, 2026-08-31): ver o mesmo
    // comentário em lib/supabase-server.ts — sem cookieOptions, o cookie de
    // sessão sai sem a flag `secure`.
    _sb = createBrowserClient(SUPABASE_URL, SUPABASE_ANON, {
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
    });
  }
  return _sb;
}
