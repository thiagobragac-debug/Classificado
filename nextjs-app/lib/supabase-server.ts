import { createServerClient } from '@supabase/ssr';
import { createClient as createJsClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { unstable_cache } from 'next/cache';
import { SUPABASE_URL, SUPABASE_ANON } from './supabase';
import { parseEventDate } from './event-date';
import { createAdminClient, getSettings } from './supabase-admin';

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

  return createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON,
    {
      // BUG CORRIGIDO (auditoria de segurança, 2026-08-31): sem cookieOptions,
      // o cookie de sessão usa o DEFAULT_COOKIE_OPTIONS da própria lib
      // (@supabase/ssr/dist/main/utils/constants.js), que não seta `secure`.
      // HSTS com preload (lib/security-headers.ts) já reduz bastante o risco,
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

// Server version of getAds — usa createAnonClient para dados públicos (cache eficiente)
export async function getServerAds({
  category, country, state, city, search, preco_min, preco_max,
  featured, page, cursor, limit = 20, status = 'active', user_id
}: any = {}) {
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
  if (search)    q = q.textSearch('fts', search, { config: 'portuguese', type: 'plain' });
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

// BUG CORRIGIDO (achado ao vivo, 2026-09-03 — usuário reparou que os
// cartões flutuantes da home mostravam "0 Bovinos"/"0 Máquinas" e lembrou
// de ter configurado um piso mínimo pra isso no admin): as configurações
// `tc_cnt_*` (platform_settings) sempre existiram no banco com valores
// reais (ex.: tc_cnt_bovinos=1000), mas NENHUM código as lia — a home
// sempre mostrou a contagem crua do banco, sem nenhum piso. `getSettings`
// exige o client admin (colunas sensíveis do mesmo jeito compartilhado da
// tabela são RLS-protegidas), mas só os 4 números numéricos abaixo saem
// desta função — o restante do settings blob (chaves de gateway etc.)
// nunca é repassado adiante.
function piso(real: number, configurado: string | undefined): number {
  const n = parseInt(configurado || '', 10);
  return Number.isFinite(n) && n > real ? n : real;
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
  total_auctions: 0, total_imoveis: 0, total_cities: 120, total_countries: 4, cnt_plus: false,
};

// Server version of fetchPlatformStats
export const getServerPlatformStats = cachedPublic(async () => {
  const supabase = createAnonClient();

  // All 6 count queries run in parallel
  const today = new Date().toISOString();
  const [adsResult, usersResult, bovinosResult, maquinasResult, auctionsResult, imoveisResult, settings] = await Promise.all([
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
    supabase.from('auction_events').select('*', { count: 'exact', head: true }).neq('status', 'draft').gte('date', today),
    // 5º cartão flutuante do hero (Imóveis Rurais) — categories.id real é
    // 'cat-imoveis', mesmo padrão de prefixo das duas linhas acima.
    supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active').eq('category_id', 'cat-imoveis'),
    getSettings(createAdminClient()),
  ]);

  const total_sellers  = piso(usersResult.count    || 0, settings.tc_cnt_users);
  const total_bovinos  = piso(bovinosResult.count  || 0, settings.tc_cnt_bovinos);
  const total_machines = piso(maquinasResult.count || 0, settings.tc_cnt_maquinas);
  const total_auctions = piso(auctionsResult.count || 0, settings.tc_cnt_auctions);
  const total_imoveis  = piso(imoveisResult.count  || 0, settings.tc_cnt_imoveis);

  return {
    total_ads:      adsResult.count || 0,
    total_sellers,
    total_bovinos,
    total_machines,
    total_auctions,
    total_imoveis,
    // tc_cnt_paises/tc_cnt_cidades existem no banco mas não são aplicados
    // aqui de propósito: país é uma contagem fechada (só os 4 do Mercosul
    // que o site atende), um "piso" ali mostraria algo sem sentido tipo
    // "1000+ Países". Cidade seria só validado depois de virar contagem
    // real (hoje também é fixo) — deixado de fora por ora.
    total_cities:   120,
    total_countries: 4,
    // Usado por HeroSection pra decidir o sufixo "+" nos cartões
    // flutuantes — controla os 4 contadores acima juntos, não por
    // categoria (mesmo escopo do único toggle `tc_cnt_plus` salvo).
    cnt_plus: settings.tc_cnt_plus === '1',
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
  return (data as any[]) || [];
}, 'home-featured-ads', [] as any[]);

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

  const rows = ((data as any[]) || []).slice(0, limit);
  const hasMore = rows.length === limit;
  return { ads: rows, hasMore };
}, 'home-recent-ads', { ads: [] as any[], hasMore: false });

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
  return (data as any[]) || [];
}, 'home-top-sellers', [] as any[]);

export const getServerTestimonials = cachedPublic(async () => {
  const supabase = createAnonClient();
  const { data, error } = await supabase.from('testimonials').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return (data as any[]) || [];
}, 'home-testimonials', [] as any[]);

export const getServerUpcomingEvents = cachedPublic(getUpcomingEventsUncached, 'home-upcoming-events', [] as any[]);

async function getUpcomingEventsUncached(city?: string, state?: string, country?: string, limit: number = 4, lang: 'pt' | 'es' = 'pt') {
  const supabase = createAnonClient();
  const today = new Date().toISOString();
  const now = Date.now();

  // Buscar leilões
  const { data: auctionsData } = await supabase
    .from('auction_events')
    .select('id, slug, title, title_es, date, cover, status, youtube, catalog')
    .in('status', ['live', 'scheduled'])
    .gte('date', today)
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
  const isPastEvento = (dateStr: string) => {
    const t = parseEventDate(dateStr, now);
    return !isNaN(t) && t < now;
  };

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
  // mas nada é descartado — leilões (sem coluna de localização, são
  // transmissão ao vivo relevante nacionalmente) entram no mesmo nível do
  // "match de país", nunca no pior nível. Sem isso a seção "Próximos
  // Eventos" já nunca ficava vazia por localização (city/state/country
  // eram parâmetros mortos, nunca usados) — só não priorizava o que é
  // local, ao contrário das outras 3 seções da home.
  const norm = (s?: string | null) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nCity = norm(city);
  const nState = norm(state);
  const nCountry = norm(country);
  const geoTier = (item: { location?: string; kind: string }) => {
    if (item.kind === 'auction') return 2;
    const loc = norm(item.location);
    if (nCity && loc.includes(nCity)) return 0;
    if (nState && loc.includes(nState)) return 1;
    if (nCountry && loc.includes(nCountry)) return 2;
    return 3;
  };

  // Ordenar por proximidade geográfica primeiro, depois por data real de
  // início — parseEventDate lida tanto com datas ISO (leilões) quanto com
  // texto livre em português (feiras).
  merged.sort((a, b) => {
    const tierDiff = geoTier(a) - geoTier(b);
    if (tierDiff !== 0) return tierDiff;
    const timeA = parseEventDate(a.date, now);
    const timeB = parseEventDate(b.date, now);
    const validA = !isNaN(timeA) ? timeA : now + 86400000; // joga pro final se inválido
    const validB = !isNaN(timeB) ? timeB : now + 86400000;
    return validA - validB;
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

export async function getServerCategories() {
  const supabase = createAnonClient();
  const { data } = await supabase
    .from('categories')
    .select('*')
    .eq('active', true)
    .order('sort_order', { ascending: true });
  return data || [];
}
