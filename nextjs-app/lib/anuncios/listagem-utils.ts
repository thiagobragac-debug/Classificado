import { cookies } from 'next/headers';
import { createClient, getServerCategories } from '@/lib/supabase-server';
import { cache } from 'react';

export type GeoCookie = { pais: string | null; estado: string | null; cidade: string | null; lat: number | null; lng: number | null };

// O cookie é gravado pelo navegador (lib/hooks/useGeoLocation.ts → writeGeoCookie),
// então é entrada do usuário: só aceita texto curto e coordenadas válidas.
function sanitizeGeoCookie(raw: unknown): GeoCookie | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() && v.length <= 80 ? v.trim() : null);
  const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);
  const pais = str(o.pais), estado = str(o.estado), cidade = str(o.cidade);
  if (!pais && !estado && !cidade) return null;
  const lat = num(o.lat, 90), lng = num(o.lng, 180);
  const temCoord = lat !== null && lng !== null;
  return { pais, estado, cidade, lat: temCoord ? lat : null, lng: temCoord ? lng : null };
}

export async function getGeoParams(params: { pais?: string; estado?: string; cidade?: string; lat?: string | number; lng?: string | number; busca?: string }) {
  // Qualquer sinal de localização na URL (inclusive um link só com lat/lng)
  // é escolha explícita e vence o cookie por inteiro — nunca mistura a
  // região de quem abriu o link com a coordenada de quem o compartilhou.
  const hasManualGeo = !!(params.pais || params.estado || params.cidade);
  const hasAnyGeoParam = hasManualGeo || !!params.lat || !!params.lng;

  let geoCookie: GeoCookie | null = null;
  // Quem digita um termo quer achar o produto onde ele estiver: a região
  // automática escondia quase tudo ("trator" caía de 35 para 1 anúncio).
  if (!hasAnyGeoParam && !params.busca) {
    try {
      const cookieStore = await cookies();
      const c = cookieStore.get('user_geo_v1');
      if (c) geoCookie = sanitizeGeoCookie(JSON.parse(decodeURIComponent(c.value)));
    } catch (error) {
      console.warn('[getGeoParams] Error parsing user_geo_v1 cookie:', error instanceof Error ? error.message : error);
    }
  }

  const pais = params.pais || (geoCookie?.pais ?? null);
  const estado = params.estado || (geoCookie?.estado ?? null);
  const cidade = params.cidade || (geoCookie?.cidade ?? null);
  // lat/lng: da URL quando presentes; senão do cookie (região automática do
  // visitante — ver writeGeoCookie em lib/hooks/useGeoLocation.ts), pra a busca
  // por raio valer já na primeira renderização.
  const lat = params.lat ? Number(params.lat) : (geoCookie?.lat ?? null);
  const lng = params.lng ? Number(params.lng) : (geoCookie?.lng ?? null);

  return {
    pais,
    estado,
    cidade,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    hasManualGeo,
    geoCookie
  };
}

export const getCategoryName = cache(async (categoryId: string) => {
  try {
    const sb = await createClient();
    const { data, error } = await sb.from('categories').select('name_pt').eq('id', categoryId).single();
    if (error) {
      console.error('[getCategoryName] Supabase error fetching category:', error.message);
      return null;
    }
    return data?.name_pt || null;
  } catch (error) {
    console.error('[getCategoryName] Unexpected error:', error);
    return null;
  }
});

// LENTIDÃO CORRIGIDA (auditoria 2026-12-24): esta função ia ao Postgres a
// cada render de /listagem, /categoria/[slug] e /vendedor/[slug] (cliente
// de cookie, sem cache) pra buscar exatamente a mesma lista que o layout
// público já tem em cache de 1h via getServerCategories() — uma ida
// Render(Virginia)→Supabase(São Paulo) a mais por clique em "Anúncios", e
// em /categoria ela bloqueava a página inteira antes do <Suspense>.
// Categorias são dado público e igual pra todo visitante; reaproveita o
// mesmo cache.
export const getAllCategories = cache(async () => {
  try {
    return await getServerCategories();
  } catch (error) {
    console.error('[getAllCategories] Unexpected error:', error);
    return [];
  }
});
