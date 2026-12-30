import { consultaDeBusca } from '@/lib/anuncios/busca-texto'
import { createServerClient } from '@supabase/ssr';
import { createClient as createJsClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { unstable_cache } from 'next/cache';
import { SUPABASE_URL, SUPABASE_ANON } from './supabase';
import { compararAgenda, eventoEncerrado } from './leiloes/event-date';
import { createAdminClient } from './supabase-admin';
import { CHAVES_DA_EMPRESA, montarEmpresa, type DadosDaEmpresa } from './empresa';
import type { Ad } from '@/components/ads/AdCard';
import type { VendedorDestaque } from '@/components/home/TopSellersSection';
import { vigiarRenovacao } from './seguranca/renovacao-de-sessao';

// Tempo de cache curto pra dado que o dono/admin muda e precisa aparecer
// logo: o próprio anúncio e o perfil do vendedor (ver ANUNCIO_REVALIDATE_S).
export const ANUNCIO_REVALIDATE_S = 60;

// `revalidateSeconds`: por quanto tempo o Next guarda a RESPOSTA de cada
// consulta feita por este cliente (Data Cache, por URL da consulta — vale
// entre visitantes e entre requisições). O padrão de 1h serve pra catálogo
// que quase não muda (categorias, páginas institucionais, eventos). NÃO serve
// pro anúncio em si — ver o comentário em resolveAdBySlug
// (app/(public)/anuncio/[slug]/page.tsx).
export function createAnonClient(revalidateSeconds: number = 3600) {
  return createServerClient(SUPABASE_URL, SUPABASE_ANON, { 
    cookies: {
      getAll() { return []; },
      setAll() {}
    },
    global: {
      fetch: (url, options) => fetch(url, { ...options, next: { revalidate: revalidateSeconds } })
    }
  });
}

// Cliente com contexto de usuário a partir de um JWT recebido via header
// `Authorization: Bearer <token>` (apps nativos não têm cookie de sessão do
// browser). Diferente de createAdminClient(): aqui o Postgrest recebe o JWT
// do próprio usuário, então `auth.uid()` dentro de RLS/RPCs (ex.:
// get_seller_phone) resolve pro usuário real — usar createAdminClient()
// nesse caso quebraria silenciosamente (auth.uid() viraria null).
export function createClientForToken(token: string) {
  return createJsClient(SUPABASE_URL, SUPABASE_ANON, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function createClient() {
  const cookieStore = await cookies();
  const renovacao = vigiarRenovacao(() => cookieStore.getAll());

  return createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON,
    {
      global: { fetch: renovacao.fetch },
      // BUG CORRIGIDO (auditoria de segurança, 2026-08-31): sem cookieOptions,
      // o cookie de sessão usa o DEFAULT_COOKIE_OPTIONS da própria lib
      // (@supabase/ssr/dist/main/utils/constants.js), que não seta `secure`.
      // HSTS com preload (lib/seguranca/security-headers.ts) já reduz bastante o risco,
      // mas é uma camada independente — sem `secure`, o cookie sairia em
      // texto claro numa conexão HTTP não protegida (ex.: primeiro acesso de
      // um dispositivo cujo navegador ainda não tem o domínio na lista de
      // preload). Só desliga em dev (localhost roda em http://).
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          if (renovacao.adiada()) return;
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have a proxy refreshing
            // user sessions.
          }
        },
      },
    }
  );
}

interface FiltrosServerAds {
  category?: string; country?: string; state?: string; city?: string; search?: string
  preco_min?: number; preco_max?: number; featured?: boolean
  page?: number; cursor?: number; limit?: number; status?: string; user_id?: string
}

// Server version of getAds — usa createAnonClient para dados públicos (cache eficiente)
export async function getServerAds({
  category, country, state, city, search, preco_min, preco_max,
  featured, page, cursor, limit = 20, status = 'active', user_id
}: FiltrosServerAds = {}) {
  const supabase = createAnonClient();
  const currentPage = cursor ? cursor : (page ? page : 1);
  const from = (currentPage - 1) * limit;

  // BUG CORRIGIDO (verificação ao vivo desta rodada): phone_whatsapp foi
  // movida de profiles pra user_secrets (migration 20260829130000, feita em
  // paralelo) — este embed nunca foi atualizado e nenhum componente do lado
  // home lia esse campo mesmo antes, então a query inteira falhava com
  // 42703 (coluna inexistente) e as seções Destaques/Recentes da home
  // ficavam sempre vazias (erro engolido pelo catch que retorna []).
  let q = supabase
    .from('ads')
    .select('id, slug, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, profiles(name, avatar_url, verified)')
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

  const { data, error } = await q;
  if (error) throw error;

  const hasMore = data && data.length > limit;
  if (hasMore) data.pop();
  const nextCursor = hasMore ? currentPage + 1 : null;
  return { ads: data || [], total: null, nextCursor, hasMore };
}

// LENTIDÃO NA HOME (2026-10-12): estes buscadores usavam React cache(), que só
// deduplica DENTRO da mesma requisição — cada visita refazia ~9 consultas ao
// Supabase (6 contagens + settings + 3 RPCs + depoimentos + 2 de eventos) a
// partir do Render Free Tier. As RPCs (POST) e as contagens (HEAD) também
// escapam do cache de fetch do Next (createAnonClient só cacheia GET). Dados
// públicos de vitrine, tolerantes a 60s de atraso: cache entre requisições.
// Erro de banco NÃO entra no cache (a função interna lança; quem chama recebe
// o fallback) — senão uma falha passageira esvaziaria a home por 1 minuto.
function cachedPublic<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  key: string,
  fallback: R,
  tags: string[] = [],
  revalidate = 60,
) {
  const cached = unstable_cache(fn, [key], { revalidate, tags: ['home-data', ...tags] });
  return async (...args: A): Promise<R> => {
    try {
      return await cached(...args);
    } catch (e) {
      console.error(`[${key}] falha ao buscar dados da home`, e);
      return fallback;
    }
  };
}

const EMPTY_STATS = {
  total_ads: 0, total_sellers: 0, total_bovinos: 0, total_machines: 0,
  total_auctions: 0, total_imoveis: 0, total_cities: 0, total_countries: 0,
};

// Server version of fetchPlatformStats
export const getServerPlatformStats = cachedPublic(async () => {
  const supabase = createAnonClient();

  // All 6 count queries run in parallel
  const today = new Date().toISOString();
  const [adsResult, usersResult, bovinosResult, maquinasResult, auctionsResult, imoveisResult, cidadesResult, paisesResult] = await Promise.all([
    supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active'),
    // select('id', ...): profiles.is_admin/is_blocked deixaram de ter grant
    // público (achado de segurança 2026-08-24) — select('*') quebra até num
    // count com head:true.
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('verified', true),
    // BUG CORRIGIDO (teste completo do site, 2026-08-24): category_id real
    // dos anúncios usa o prefixo 'cat-' (ex: 'cat-bovinos', 'cat-maquinas' —
    // ver tabela categories.id). Sem o prefixo, estas duas contagens sempre
    // davam 0, mesmo com anúncios reais ativos nessas categorias.
    supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active').eq('category_id', 'cat-bovinos'),
    supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active').eq('category_id', 'cat-maquinas'),
    supabase.from('auction_events').select('*', { count: 'exact', head: true }).in('status', ['scheduled', 'live']).gte('date', today),
    // 5º cartão flutuante do hero (Imóveis Rurais) — categories.id real é
    // 'cat-imoveis', mesmo padrão de prefixo das duas linhas acima.
    supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active').eq('category_id', 'cat-imoveis'),
    supabase.rpc('contar_cidades_com_anuncio'),
    supabase.rpc('get_country_counts'),
  ]);

  // Só contagens reais (decisão do dono, 2026-12-26). Os pisos `tc_cnt_*` do
  // admin mostravam 282 verificados com zero de verdade; HeroSection esconde o
  // que estiver zerado.
  return {
    total_ads:       adsResult.count || 0,
    total_sellers:   usersResult.count || 0,
    total_bovinos:   bovinosResult.count || 0,
    total_machines:  maquinasResult.count || 0,
    total_auctions:  auctionsResult.count || 0,
    total_imoveis:   imoveisResult.count || 0,
    total_cities:    Number(cidadesResult.data) || 0,
    total_countries: paisesResult.data?.length || 0,
  };
}, 'home-platform-stats', EMPTY_STATS, ['platform-settings']);

export const getServerFeaturedAds = cachedPublic(async (city?: string, state?: string, country?: string, limit: number = 4) => {
  const supabase = createAnonClient();
  const { data, error } = await supabase
    .rpc('get_localized_featured_ads', {
      p_city: city || null,
      p_state: state || null,
      p_country: country || null,
      p_limit: limit
    })
    .select('id, slug, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, profiles(name, avatar_url, verified)');

  if (error) {
    console.error("Error fetching localized featured ads", error);
    throw error;
  }
  return (data || []) as unknown as Ad[];
}, 'home-featured-ads', [] as Ad[]);

export const getServerRecentAds = cachedPublic(async (city?: string, state?: string, country?: string, limit: number = 10) => {
  const supabase = createAnonClient();
  const { data, error } = await supabase
    .rpc('get_localized_recent_ads', { 
      p_city: city || null, 
      p_state: state || null, 
      p_country: country || null, 
      p_limit: limit,
      p_offset: 0
    })
    .select('id, slug, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, profiles(name, avatar_url, verified)')
    .limit(limit);
    
  if (error) {
    console.error("Error fetching localized recent ads", error);
    throw error;
  }

  const rows = ((data || []) as unknown as Ad[]).slice(0, limit);
  const hasMore = rows.length === limit;
  return { ads: rows, hasMore };
}, 'home-recent-ads', { ads: [] as Ad[], hasMore: false });

export const getServerTopSellers = cachedPublic(async (city?: string, state?: string, country?: string, limit: number = 4) => {
  const supabase = createAnonClient();
  const { data, error } = await supabase
    .rpc('get_localized_top_sellers', {
      p_city: city || null,
      p_state: state || null,
      p_country: country || null,
      p_limit: limit
    });
    
  if (error) {
    console.error("Error fetching localized top sellers", error);
    throw error;
  }
  return (data || []) as VendedorDestaque[];
}, 'home-top-sellers', [] as VendedorDestaque[]);

export const getServerTestimonials = cachedPublic(async () => {
  const supabase = createAnonClient();
  const { data, error } = await supabase.from('testimonials').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}, 'home-testimonials', []);

export const getServerUpcomingEvents = cachedPublic(getUpcomingEventsUncached, 'home-upcoming-events', []);

async function getUpcomingEventsUncached(city?: string, state?: string, country?: string, limit: number = 4, lang: 'pt' | 'es' = 'pt') {
  const supabase = createAnonClient();
  const today = new Date().toISOString();
  const now = Date.now();

  // Buscar leilões
  const { data: auctionsData } = await supabase
    .from('auction_events')
    .select('id, slug, title, title_es, date, cover, status, youtube, catalog')
    // O que já está ao vivo entra mesmo com a data passada, e vem primeiro.
    .or(`status.eq.live,and(status.eq.scheduled,date.gte.${today})`)
    .order('status', { ascending: true })
    .order('date', { ascending: true })
    .limit(limit);

  // Buscar feiras/eventos — `date` é texto livre em português (ex: "2 - 6
  // fev 2026"), então não dá pra filtrar/ordenar no banco com .gte()/.order().
  // Busca um lote maior (mesmo limite usado em app/(public)/eventos/page.tsx)
  // e filtra/ordena em memória com parseEventDate, evitando que eventos já
  // passados apareçam na home só porque calharam nas primeiras `limit` linhas.
  const { data: eventosData } = await supabase
    .from('eventos')
    .select('id, slug, title, title_es, date, image, location_str, location_str_es, link')
    .limit(50);

  // Normalizar e mesclar
  // MIGRAÇÃO UUID→SLUG (auditoria de SEO, 2026-09-26): `kind` (era `type`,
  // renomeado pra bater com a prop já usada por EventCard/AuctionEvent) +
  // `slug` — o link do card na home agora usa a mesma URL canônica da
  // listagem/detalhe (/leiloes/{slug} ou /eventos/{slug}), nunca o id cru.
  const normalizedAuctions = (auctionsData || []).map(a => ({
    id: a.id,
    slug: a.slug,
    title: lang === 'es' && a.title_es ? a.title_es : a.title,
    date: a.date,
    cover: a.cover,
    location: undefined,
    status: a.status,
    youtube: a.youtube,
    catalog: a.catalog,
    kind: 'auction' as const
  }));

  // Mesma lógica de app/(public)/eventos/page.tsx: uma data válida (ISO ou
  // texto livre parseável) e já no passado é descartada; datas que não dá
  // pra parsear não são tratadas como passadas (ficam, e vão pro fim via
  // fallback na ordenação abaixo).
  const isPastEvento = (dateStr: string) => eventoEncerrado(dateStr, now);

  const normalizedEventos = (eventosData || [])
    .filter(e => !isPastEvento(e.date))
    .map(e => ({
      id: e.id,
      slug: e.slug,
      title: lang === 'es' && e.title_es ? e.title_es : e.title,
      date: e.date, // pode ser string "30 ago - 7 set 2026"
      cover: e.image,
      location: lang === 'es' && e.location_str_es ? e.location_str_es : e.location_str,
      link: e.link,
      kind: 'evento' as const
    }));

  const merged = [...normalizedAuctions, ...normalizedEventos];

  // BUG CORRIGIDO (mesma cascata do /listagem, aplicada automaticamente na
  // home): igual às RPCs get_localized_* (rankeiam por cidade/estado/país
  // sem NUNCA excluir — só CASE...ORDER BY), eventos/feiras locais sobem
  // pro topo quando a cidade/estado do visitante bate com `location_str`,
  // mas nada é descartado. O resto (leilões, sem coluna de localização, e
  // feiras de outros lugares) disputa só pela data: um leilão de 2030 não
  // passa na frente de uma feira do mês que vem. Sem isso a seção "Próximos
  // Eventos" já nunca ficava vazia por localização (city/state/country
  // eram parâmetros mortos, nunca usados) — só não priorizava o que é
  // local, ao contrário das outras 3 seções da home.
  const norm = (s?: string | null) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nCity = norm(city);
  const nState = norm(state);
  const geoTier = (item: { location?: string; status?: string }) => {
    if (item.status === 'live') return -1;
    const loc = norm(item.location);
    if (nCity && loc.includes(nCity)) return 0;
    if (nState && loc.includes(nState)) return 1;
    return 2;
  };

  // Ordenar por proximidade geográfica primeiro, depois por data real de
  // início — parseEventDate lida tanto com datas ISO (leilões) quanto com
  // texto livre em português (feiras).
  merged.sort((a, b) => {
    const tierDiff = geoTier(a) - geoTier(b);
    return tierDiff !== 0 ? tierDiff : compararAgenda(a, b, now);
  });

  return merged.slice(0, limit);
}

// BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24): lido em
// TODA página pública (app/(public)/layout.tsx, pro <script> de verificação
// do AdSense no <head>) sem cache nenhum — um valor que praticamente nunca
// muda gerava uma query real ao Postgres a cada request. Tag
// 'platform-settings' é invalidada em app/api/admin/settings/route.ts
// (POST) assim que o admin salva qualquer configuração, então uma troca real
// do client ID propaga na hora em vez de esperar os 3600s do revalidate.
export const getServerAdsenseClientId = unstable_cache(
  async () => {
    const { data } = await createAdminClient()
      .from('platform_settings')
      .select('value')
      .eq('key', 'adsense_client_id')
      .maybeSingle();
    return data?.value || '';
  },
  ['adsense-client-id'],
  { revalidate: 3600, tags: ['platform-settings'] }
);

const lerDadosDaEmpresa = unstable_cache(
  async () => {
    const { data, error } = await createAdminClient().from('platform_settings').select('key, value').in('key', [...CHAVES_DA_EMPRESA]);
    if (error) throw new Error(error.message); // erro não fica guardado como "sem empresa"
    return montarEmpresa(data || []);
  },
  ['dados-da-empresa'],
  { revalidate: 3600, tags: ['platform-settings'] }
);

/** Quem responde pelo site (rodapé, Termos, Privacidade). Null enquanto o admin não preencher. */
export async function getDadosDaEmpresa(): Promise<DadosDaEmpresa | null> {
  try {
    return await lerDadosDaEmpresa();
  } catch (err) {
    console.error('[empresa] dados não lidos:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function getServerCategories() {
  const supabase = createAnonClient();
  const { data } = await supabase
    .from('categories')
    .select('*')
    .eq('active', true)
    .order('sort_order', { ascending: true });
  return data || [];
}
