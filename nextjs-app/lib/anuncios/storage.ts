const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';

export const STORAGE_BASE = `${SUPABASE_URL}/storage/v1/object/public/ad-images/`;

// Hosts de fora aceitos em imagens, além do Supabase (tratado à parte pelo endsWith abaixo).
const ALLOWED_IMAGE_HOSTS = ['lh3.googleusercontent.com', 'images.unsplash.com', 'placehold.co'];

function isAllowedImageHost(hostname: string): boolean {
  if (hostname === 'supabase.co' || hostname.endsWith('.supabase.co')) return true;
  return ALLOWED_IMAGE_HOSTS.includes(hostname);
}

/** Anúncio ou lote sem foto: um desenho neutro. A paisagem da capa parecia ser a foto do que está à venda. */
export const SEM_FOTO = '/assets/sem-foto.webp';

export function imageUrl(path: string | null | undefined, fallback = '/assets/hero_farm.webp'): string {
  if (!path) return fallback;
  if (path.startsWith('http')) {
    // Endereço de host desconhecido usa a imagem local: um link qualquer colado no
    // anúncio não faz o navegador de quem visita buscar arquivo de fora.
    try {
      const parsed = new URL(path);
      if (!['https:', 'http:'].includes(parsed.protocol)) return fallback;
      if (!isAllowedImageHost(parsed.hostname)) return fallback;
    } catch {
      return fallback;
    }
    return path;
  }
  return `${STORAGE_BASE}${path}`;
}
