/**
 * Aceita só URL https de arquivo PÚBLICO do Storage do próprio projeto
 * Supabase; devolve a URL normalizada (até 500 caracteres) ou null.
 *
 * Usada na API de parceiros (app/api/v1/ads): uma imagem de host fora da lista
 * do otimizador quebra a página do anúncio, e video_url vai direto para
 * <video src>.
 */
export function urlDoStoragePublico(
  valor: unknown,
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): string | null {
  if (typeof valor !== 'string' || !supabaseUrl) return null;
  try {
    const u = new URL(valor);
    const base = new URL(supabaseUrl);
    if (u.protocol !== 'https:' || u.host !== base.host) return null;
    if (u.username || u.password) return null;
    if (!u.pathname.startsWith('/storage/v1/object/public/')) return null;
    const normalizada = u.toString();
    return normalizada.length <= 500 ? normalizada : null;
  } catch {
    return null;
  }
}
