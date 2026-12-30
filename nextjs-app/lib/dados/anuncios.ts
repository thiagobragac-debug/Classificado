import { consultaDeBusca } from '@/lib/anuncios/busca-texto'
import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

// ─── ANÚNCIOS ─────────────────────────────────────────────────

export interface AdFilters {
  category?: string | null;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  search?: string | null;
  preco_min?: number | null;
  preco_max?: number | null;
  featured?: boolean | null;
  page?: number;
  cursor?: number | null;
  limit?: number;
  status?: string;
  user_id?: string | null;
  signal?: AbortSignal;
  localize?: boolean;
}

export async function getAds({
  category, country, state, city, search, preco_min, preco_max,
  featured, page, cursor, limit = 20, status = 'active', user_id, signal, localize
}: AdFilters = {}) {
  const currentPage = cursor ? cursor : (page ? page : 1);
  const from = (currentPage - 1) * limit;
  
  if (localize) {
    // Para paginação infinita da home (Recent Ads) com geolocalização
    let rpcQ = getSupabase().rpc('get_localized_recent_ads', {
      p_city: city || null,
      p_state: state || null,
      p_country: country || null,
      p_limit: limit,
      p_offset: from
    }).select('id, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, profiles(name, avatar_url, verified)');
    
    if (signal) rpcQ = rpcQ.abortSignal(signal);
    const { data, error } = await rpcQ.limit(limit);
    if (error) throw error;
    
    const rows = ((data as any[]) || []).slice(0, limit);
    const hasMore = rows.length === limit;
    const nextCursor = hasMore ? currentPage + 1 : null;
    return { ads: rows, total: null, nextCursor, hasMore };
  }

  let q = getSupabase()
    .from('ads')
    .select('id, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, profiles(name, avatar_url, verified)')
    .eq('status', status)
    .order('featured', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, from + limit);

  if (user_id)   q = q.eq('user_id', user_id);
  if (category)  q = q.eq('category_id', category);
  if (country)   q = q.eq('country', country);
  if (state)     q = q.eq('state', state);
  if (city)      q = q.eq('city', city);
  if (search)    q = q.textSearch('search_vector', consultaDeBusca(search), { config: 'portuguese' });
  if (preco_min) q = q.gte('price', preco_min);
  if (preco_max) q = q.lte('price', preco_max);
  if (featured)  q = q.eq('featured', true);
  if (signal)    q = q.abortSignal(signal);

  const { data, error } = await q;
  if (error) throw error;

  const hasMore = data && data.length > limit;
  if (hasMore) data.pop();
  const nextCursor = hasMore ? currentPage + 1 : null;
  return { ads: data || [], total: null, nextCursor, hasMore };
}
// ─── Tipos do Payload de Anúncio ──────────────────────────────

/** Campos permitidos ao criar/editar um anúncio via cliente */
export interface AdPayload {
  title_pt: string;
  description: string;
  category_id: string;
  subcategory_id?: string | null;
  purpose?: string | null;
  price: number | null;
  currency: string;
  price_unit_pt?: string | null;
  country: string;
  state: string;
  city: string;
  // Coordenadas opcionais (ver schema.ts) — usadas pela busca por raio em
  // KM; nunca bloqueiam a criação/edição do anúncio quando ausentes.
  lat?: number | null;
  lng?: number | null;
  negotiable: boolean;
  condition?: string | null;
  // status: apenas 'draft' ou 'pending' — 'active' é definido pelo servidor após moderação
  status: 'draft' | 'pending';
  images: string[];
  video_url?: string | null;
  ficha_animal?: Record<string, string> | null;
}

export async function createAd(payload: AdPayload) {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // a policy de INSERT em ads agora exige e-mail confirmado (migration
  // 20260925231000) — sem este pré-check, o usuário via só o erro cru de
  // RLS ("new row violates row-level security policy") em vez de uma
  // mensagem que explica o motivo real.
  if (!session.user.email_confirmed_at) {
    throw new Error('Confirme seu e-mail antes de publicar um anúncio. Verifique sua caixa de entrada.');
  }

  // user_id é sempre sobrescrito com o da sessão — nunca pode vir do cliente
  const safePayload: AdPayload & { user_id: string } = {
    ...payload,
    user_id: session.user.id,
  };

  if (safePayload.description) {
    // BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): DOMPurify.sanitize()
    // sem config usa a allowlist DEFAULT da lib — bem mais permissiva que o
    // necessário aqui (mantém <img>, <table>, <h1>, atributo style etc.).
    // Hoje isso só não vira XSS porque a leitura pública (anuncio/[id]/page.tsx)
    // re-sanitiza com allowlist restrita antes de renderizar — mas depender de
    // um único choke point de leitura é frágil. Usa a mesma allowlist restrita
    // do resto do projeto (lib/seguranca/sanitize.ts), escrita e leitura consistentes.
    const { sanitizeHtml } = await import('@/lib/seguranca/sanitize');
    safePayload.description = sanitizeHtml(safePayload.description);
  }

  const { data, error } = await getSupabase().from('ads').insert([safePayload]).select().single();
  if (error) throw error;
  return data;
}

/** O rascunho aberto na tela já foi enviado (por outra aba ou aparelho). */
export class RascunhoJaEnviado extends Error {}

/** `soRascunho`: grava apenas se o anúncio ainda for rascunho. */
export async function updateAd(id: string, payload: AdPayload, soRascunho = false) {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  if (payload.description) {
    // Ver comentário equivalente em createAd() — mesma correção.
    const { sanitizeHtml } = await import('@/lib/seguranca/sanitize');
    payload.description = sanitizeHtml(payload.description);
  }

  // .eq('user_id', session.user.id) garante que o usuário só edita seus próprios anúncios
  let gravacao = getSupabase()
    .from('ads')
    .update(payload)
    .eq('id', id)
    .eq('user_id', session.user.id);
  if (soRascunho) gravacao = gravacao.eq('status', 'draft');
  const { data, error } = await gravacao.select().single();
  if (soRascunho && error?.code === 'PGRST116') throw new RascunhoJaEnviado();
  if (error) throw error;
  return data;
}
