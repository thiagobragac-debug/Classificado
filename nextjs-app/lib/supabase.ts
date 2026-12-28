// ============================================
//   TAUZE CLASS — Supabase Client (Next.js)
//   Mesma lógica do supabase.js original,
//   agora tipada e compatível com SSR.
// ============================================

import { consultaDeBusca } from '@/lib/busca-texto'
import { createBrowserClient } from '@supabase/ssr';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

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

// ─── AUTH ─────────────────────────────────────────────────────

export async function getSession() {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) return null;
  return data?.session ?? null;
}

export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;
  const { data: profileRaw } = await getSupabase()
    .from('profiles')
    // BUG CORRIGIDO (teste completo do site, 2026-08-24): 'pais' não existe
    // em profiles (a coluna real é 'country') — a query inteira falhava
    // (42703), fazendo getCurrentUser() sempre devolver null. Função sem
    // nenhum chamador hoje (código morto), mas quebraria assim que alguém
    // reativasse — corrigido preventivamente.
    .select('id, name, display_name, avatar_url, verified, country, user_secrets(plan)')
    .eq('id', session.user.id)
    .maybeSingle();

  const profile = profileRaw ? {
    ...profileRaw,
    plan: flattenOne(profileRaw.user_secrets)?.plan
  } : null;

  return { ...session.user, profile };
}

// captchaToken: opcional de propósito — só é exigido pelo GoTrue quando a
// proteção está habilitada no projeto (Attack Protection); sem a env var
// NEXT_PUBLIC_TURNSTILE_SITE_KEY (TurnstileWidget não renderiza), o
// chamador nunca tem um token pra passar, e login/cadastro/reset seguem
// funcionando normalmente nesses ambientes (dev local, por exemplo).
export async function loginWithEmail(email: string, password: string, captchaToken?: string) {
  const { data, error } = await getSupabase().auth.signInWithPassword({
    email, password,
    options: captchaToken ? { captchaToken } : undefined,
  });
  if (error) throw error;
  return data;
}

export async function signupWithEmail(email: string, password: string, name: string, captchaToken?: string) {
  // Só chega aqui com a caixa dos Termos marcada; a data fica como registro do aceite.
  const { data, error } = await getSupabase().auth.signUp({
    email, password,
    options: { data: { name, terms_accepted_at: new Date().toISOString() }, ...(captchaToken ? { captchaToken } : {}) }
  });
  if (error) throw error;
  return data;
}

// BUG CORRIGIDO (achado ao vivo em produção, 2026-09-02): a gravação do
// cookie de sessão (feita pelo SDK internamente, de forma assíncrona) e o
// `window.location.href` que o chamador dispara logo depois de
// loginWithGoogleIdToken() resolver corriam em paralelo — confirmado ao
// vivo que o servidor RECONHECE uma sessão nova perfeitamente bem já na
// 1ª requisição quando o cookie chega certo (testado direto via curl com
// um cookie construído manualmente), então o problema nunca foi o lado do
// servidor: era a navegação disparando antes do cookie de fato estar em
// document.cookie. Poll curto e direto no PRÓPRIO cookie (o sinal que
// realmente importa pra próxima requisição, não um proxy indireto como
// estado em memória do SDK) antes de devolver o controle pro chamador.
async function waitForSessionCookie(timeoutMs = 2000): Promise<void> {
  if (typeof document === 'undefined') return;
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    if (/(?:^|;\s*)sb-[^=;]*-auth-token[^=;]*=/.test(document.cookie)) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  console.warn('[loginWithGoogleIdToken] Cookie de sessão não apareceu em', timeoutMs, 'ms — navegando mesmo assim.');
}

// BUG CORRIGIDO (feature aprovada pelo usuário, 2026-09-02): caminho
// PRINCIPAL do login com Google agora é este — signInWithIdToken aceita o
// ID token que o Google Identity Services devolve direto no navegador (ver
// lib/google-identity.ts), sem nenhum redirect, então a tela "Prosseguir
// para <projeto>.supabase.co" nunca aparece. Não precisa de rota de
// callback (não existe /auth/callback?code=... pra trocar por sessão) — o
// resultado já vem pronto aqui, o chamador só decide pra onde navegar.
export async function loginWithGoogleIdToken(idToken: string, nonce: string) {
  const { data, error } = await getSupabase().auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    nonce,
  });
  if (error) throw error;
  await waitForSessionCookie();
  return data;
}

// FALLBACK do login com Google (achado ao vivo, 2026-09-02): o fluxo
// principal acima (signInWithIdToken) depende do seletor de conta do
// Google (FedCM) conseguir abrir — testado ao vivo e confirmado que isso
// falha em aba anônima (Chrome desliga FedCM de propósito, por
// privacidade) e em qualquer Chrome sem login feito NO PRÓPRIO
// NAVEGADOR (diferente de estar logado no Gmail numa aba) — os dois são
// cenários reais que uma parte real dos usuários vai bater. Mantido como
// segunda opção: LoginForm.tsx cai pra este fluxo automaticamente quando
// o seletor de conta não consegue nem abrir (GoogleIdentityUnavailable),
// nunca quando o usuário só fechou o seletor sem escolher nada
// (GoogleSignInCancelled) — nesse caso a intenção do usuário foi não
// logar agora, não "tenta de outro jeito".
// Chave só usada nesta ponte nativa — guarda pra onde navegar DEPOIS do
// login, sem depender de query string no redirectTo (ver comentário
// abaixo do porquê). Lida de volta em components/CapacitorAuthBridge.tsx.
export const NATIVE_GOOGLE_NEXT_KEY = 'tc_native_google_next';

// BUG CORRIGIDO (app Android/iOS, ver mobile/README.md): dentro do app
// nativo (WebView do Capacitor), o Google BLOQUEIA o redirect padrão pra
// tela de consentimento com o erro "disallowed_useragent" — é uma regra
// de segurança do próprio Google contra phishing via WebView embutida,
// não um bug daqui, e não tem como contornar mantendo o redirect dentro
// da mesma WebView. A correção documentada pelo próprio Supabase pra apps
// nativos: abrir a tela de consentimento no NAVEGADOR DO SISTEMA
// (skipBrowserRedirect: true + Browser.open, em vez do redirect padrão
// que navegaria a própria WebView), com o retorno indo pro esquema de URL
// customizado do app (br.com.tauzeclass.app://auth-callback, registrado
// nos dois projetos nativos em mobile/ E na allow-list de Redirect URLs
// do painel do Supabase) em vez de uma URL https — só assim o sistema
// operacional entrega o retorno de volta pro app, não pro navegador.
// components/CapacitorAuthBridge.tsx (montado no layout raiz) escuta esse
// retorno e troca o code pela sessão.
//
// BUG CORRIGIDO (validação ao vivo da allow-list, achado por leitura do
// código-fonte do GoTrue): a allow-list do Supabase compara o redirectTo
// pedido contra um glob pattern (gobwas/glob) — a entrada cadastrada
// (br.com.tauzeclass.app://auth-callback) NÃO tem nenhum "*"/"**", então
// é um match EXATO por definição da própria lib de glob. redirectTo com
// "?next=..." colado (ideia original) arriscava não bater com essa
// entrada exata, dependendo de o GoTrue descartar ou não a query string
// antes de comparar — incerteza real, não documentada, que só apareceria
// quebrada num teste ao vivo num dispositivo de verdade. Eliminado o
// risco de vez: o `next` nunca viaja na URL do Google/Supabase, fica só
// no localStorage DESTE app (setado logo abaixo, lido de volta na ponte)
// — o redirectTo pedido fica idêntico, caractere por caractere, ao que
// está cadastrado na allow-list. O único acréscimo de query string que
// acontece depois é o "?code=..." que o PRÓPRIO GoTrue cola ao fim do
// fluxo — esse sim é garantido funcionar com entrada exata (é o mesmo
// mecanismo que todo app OAuth com PKCE depende pra funcionar, documentado
// e usado assim pelo próprio Supabase em exemplos oficiais de app mobile).
export async function loginWithGoogle(redirectTo?: string) {
  const path = redirectTo || '/painel';

  if (Capacitor.isNativePlatform()) {
    try {
      localStorage.setItem(NATIVE_GOOGLE_NEXT_KEY, path);
    } catch { /* localStorage indisponível — CapacitorAuthBridge cai no fallback /painel */ }

    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'br.com.tauzeclass.app://auth-callback',
        skipBrowserRedirect: true,
      },
    });
    if (error) throw error;
    if (data.url) await Browser.open({ url: data.url });
    return;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(path)}` }
  });
  if (error) throw error;
}

export async function resetPassword(email: string, captchaToken?: string) {
  const { data, error } = await getSupabase().auth.resetPasswordForEmail(email, {
    redirectTo: `${typeof window !== 'undefined' ? window.location.origin : ''}/login?mode=reset`,
    ...(captchaToken ? { captchaToken } : {}),
  });
  if (error) throw error;
  return data;
}

export async function logout(reason?: 'inactivity') {
  await getSupabase().auth.signOut();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('tc_favorites');
    localStorage.removeItem('tc_user_initials');
    localStorage.removeItem('tc_user_id');
  }
  if (typeof window !== 'undefined') window.location.href = reason ? `/?logout=${reason}` : '/';
}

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

export async function getAdById(id: string) {
  const { data, error } = await getSupabase()
    .from('ads')
    // BUG CORRIGIDO (varredura de segurança, vazamento de dados): função
    // sem chamador hoje (código morto), mas o mesmo padrão desta query já
    // vazou telefone de vendedor pro RSC payload público em
    // app/(public)/anuncio/[id]/page.tsx antes de ser corrigido lá (ver
    // comentário "GAP DE SEGURANÇA CORRIGIDO" naquele arquivo). Removido
    // preventivamente aqui também.
    .select('*, profiles(id, name, display_name, avatar_url, verified, country, created_at), categories(name_pt, name_es, icon)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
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
    // do resto do projeto (lib/sanitize.ts), escrita e leitura consistentes.
    const { sanitizeHtml } = await import('./sanitize');
    safePayload.description = sanitizeHtml(safePayload.description);
  }

  const { data, error } = await getSupabase().from('ads').insert([safePayload]).select().single();
  if (error) throw error;
  return data;
}

export async function updateAd(id: string, payload: AdPayload) {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  if (payload.description) {
    // Ver comentário equivalente em createAd() — mesma correção.
    const { sanitizeHtml } = await import('./sanitize');
    payload.description = sanitizeHtml(payload.description);
  }

  // .eq('user_id', session.user.id) garante que o usuário só edita seus próprios anúncios
  const { data, error } = await getSupabase()
    .from('ads')
    .update(payload)
    .eq('id', id)
    .eq('user_id', session.user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// BUG CORRIGIDO (auditoria de segurança, 2026-08-30): a extensão vinha direto
// de `file.name` (controlado pelo cliente — dá pra construir um File com
// qualquer `name` via JS) sem sanitização, ao contrário do fluxo de KYC
// (VerificacaoClient.tsx), que já normaliza. Sem isso, um nome de arquivo sem
// nenhum '.' faz `.split('.').pop()` devolver o nome inteiro como "extensão"
// — incluindo `/` ou `..` — compondo o path final do objeto de storage com
// segmentos não previstos. Mesma sanitização do fluxo de KYC, agora
// centralizada para os demais pontos de upload (ad-images, ad-videos,
// profile-banners, banners do admin).
export function safeFileExt(fileName: string, fallback = 'jpg'): string {
  const raw = fileName.split('.').pop() || fallback;
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '') || fallback;
}

// Comprime no servidor (app/api/upload-ad-image, sharp -> WebP) em vez de
// subir o arquivo cru pro Storage — ver comentário na rota pra detalhes e
// números reais de redução. `folder` e o path final (uid/<folder>/arquivo)
// são decididos ali, não aqui; esta função só entrega o arquivo autenticado.
export async function uploadAdImage(file: File, folder = 'draft'): Promise<string | null> {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);

  const res = await fetch('/api/upload-ad-image', { method: 'POST', body: formData });
  if (!res.ok) {
    if (res.status === 401) throw new Error('Not authenticated');
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Upload failed');
  }

  const { url } = await res.json();
  return url ?? null;
}

// BUG CORRIGIDO (achado em auditoria de imagens): remover uma foto no
// wizard (ou trocar a galeria inteira ao editar um anúncio) só tirava a URL
// do array `images` — o objeto já enviado ao bucket nunca era apagado,
// ficando órfão pra sempre. Best-effort de propósito (chamador não deve
// travar o fluxo principal por causa disso): filtra só URLs que são de fato
// deste bucket (nunca tenta apagar uma URL externa) antes de chamar remove().
export async function deleteAdImages(urls: string[]): Promise<void> {
  const paths = urls
    .map(url => url.split('/ad-images/')[1])
    .filter((p): p is string => !!p);
  if (paths.length === 0) return;
  // Junto com cada foto vai a miniatura dela (ver lib/ad-image-variants.ts).
  const { comMiniaturas } = await import('./ad-image-variants');
  const { error } = await getSupabase().storage.from('ad-images').remove(comMiniaturas(paths));
  if (error) console.error('[deleteAdImages] Falha ao limpar fotos removidas:', error.message);
}

// Bucket `ad-videos` já existia provisionado (50MB, mp4/webm) antes desta
// função — a promessa de "vídeo no anúncio" (planos PRO/Premium) nunca
// tinha upload de verdade, só o campo de exibição em AdGallery. A checagem
// de plano (has_video) é reforçada no banco (enforce_ad_media_plan_limits,
// supabase/migrations/20260825150300) — aqui só sobe o arquivo.
export async function uploadAdVideo(file: File, folder = 'draft'): Promise<string | null> {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // upload direto do client pro Storage, sem rota de API no meio — nenhum
  // rate limit existia (loop em console do navegador consumia storage/
  // egress sem teto). Mesmo padrão já usado em rpc_check_message_rate_limit
  // (RPC amarra o bucket ao próprio auth.uid(), não aceita bucket livre).
  const { data: dentroDoLimite, error: rateLimitError } = await getSupabase().rpc('rpc_check_video_upload_rate_limit');
  if (rateLimitError) {
    console.warn('[uploadAdVideo] rpc_check_video_upload_rate_limit falhou, seguindo sem pré-check client-side:', rateLimitError.message);
  } else if (dentroDoLimite === false) {
    throw new Error('Muitos vídeos enviados em pouco tempo. Aguarde um momento.');
  }

  const ext = safeFileExt(file.name);
  const fileName = `${folder}/${session.user.id}/${Date.now()}_${Math.random().toString(36).substring(2)}.${ext}`;

  const { error } = await getSupabase().storage.from('ad-videos').upload(fileName, file, {
    cacheControl: '31536000',
    upsert: false
  });

  if (error) throw error;

  const { data: { publicUrl } } = getSupabase().storage.from('ad-videos').getPublicUrl(fileName);
  return publicUrl;
}

// BUG CORRIGIDO: mesmo problema de deleteAdImages, só que pro vídeo do
// anúncio (bucket ad-videos) — trocar ou remover o vídeo nunca limpava o
// arquivo anterior.
export async function deleteAdVideo(url: string | null | undefined): Promise<void> {
  const path = url?.split('/ad-videos/')[1];
  if (!path) return;
  const { error } = await getSupabase().storage.from('ad-videos').remove([path]);
  if (error) console.error('[deleteAdVideo] Falha ao limpar vídeo removido:', error.message);
}

// ─── FAVORITOS ─────────────────────────────────────────────────

// BUG CORRIGIDO (varredura cruzada de cenários): o fallback abaixo tratava
// QUALQUER erro da RPC (rate limit, permissão, o que for) como "a função não
// existe", mascarando erros de negócio reais como sucesso silencioso E
// reabrindo a race condition de check-then-act que a RPC atômica existe pra
// evitar. Só cai no fallback quando o próprio Postgres/PostgREST sinaliza
// que a função não foi encontrada — qualquer outro erro sobe pro chamador.
const RPC_NOT_FOUND_CODES = new Set(['PGRST202', '42883']);

export async function rpcToggleFav(adId: string) {
  const session = await getSession();
  if (!session) return false;

  const { data, error } = await getSupabase().rpc('toggle_favorite_atomic', { p_ad_id: adId });
  if (!error) return data;
  if (!RPC_NOT_FOUND_CODES.has(error.code)) throw error;

  // Fallback apenas quando a RPC realmente não existe no schema cache
  const { data: existing } = await getSupabase()
    .from('favorites')
    .select('id')
    .eq('user_id', session.user.id)
    .eq('ad_id', adId)
    .maybeSingle();

  if (existing) {
    await getSupabase().from('favorites').delete().eq('id', existing.id);
    return false;
  } else {
    await getSupabase().from('favorites').insert({ user_id: session.user.id, ad_id: adId });
    return true;
  }
}

export async function getMyFavorites() {
  const session = await getSession();
  if (!session) return [];
  // BUG CORRIGIDO (validação adversarial final): sem .limit(), buscava
  // TODOS os favoritos do usuário com ads+profiles aninhados de uma vez —
  // FavoritesTab fica sempre montada (ver PainelClient.tsx), então esta
  // query roda em TODA visita a /painel, não só quando a aba é aberta.
  // Mesmo teto de lib/supabase-panel.ts/getMyBilling.
  const { data, error } = await getSupabase()
    .from('favorites')
    .select('*, ads(*, profiles(name))')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  // O anúncio pode ter saído do ar: a regra do banco não o devolve e vinha null,
  // o que derrubava a aba inteira.
  return (data || []).map((f: any) => f.ads).filter(Boolean);
}

/** Só os identificadores, para pintar os corações em qualquer aparelho. */
export async function getMyFavoriteIds(): Promise<string[]> {
  const session = await getSession();
  if (!session) return [];
  const { data, error } = await getSupabase()
    .from('favorites').select('ad_id').eq('user_id', session.user.id).limit(1000);
  if (error) throw error;
  return (data || []).map((f: { ad_id: string }) => f.ad_id);
}

// ─── MENSAGENS ─────────────────────────────────────────────────

export async function getMyMessages(limite = 200) {
  const session = await getSession();
  if (!session) return [];
  // O banco devolve no máximo 1.000 linhas por consulta.
  const LOTE = 1000;
  const lotes = await Promise.all(Array.from({ length: Math.ceil(limite / LOTE) }, async (_, i) => {
  const { data, error } = await getSupabase()
    .from('messages')
    // BUG CORRIGIDO (auditoria de i18n, verificação independente 2026-08-27):
    // só buscava title_pt — MessagesTab.tsx já sabia escolher title_es
    // quando lang='es', mas a query nunca trazia essa coluna, então o
    // título do anúncio na conversa ficava sempre em português.
    .select('*, ads(title_pt, title_es, images), sender:profiles!messages_sender_id_fkey(name, avatar_url), receiver:profiles!messages_receiver_id_fkey(name, avatar_url)')
    .or(`sender_id.eq.${session.user.id},receiver_id.eq.${session.user.id}`)
    .order('created_at', { ascending: false }).order('id')
    .range(i * LOTE, Math.min((i + 1) * LOTE, limite) - 1);
  if (error) throw error;
  return data || [];
  }));
  return lotes.flat();
}

// Erro de envio de mensagem com o motivo já classificado pelo servidor
// (app/api/messages/route.ts), pra a tela escolher o texto certo sem
// depender de mensagem crua do banco.
export class SendMessageError extends Error {
  constructor(public reason: 'unauthorized' | 'rate_limited' | 'not_allowed' | 'not_found' | 'invalid_payload' | 'internal', public status: number) {
    super(`sendMessage: ${reason}`);
    this.name = 'SendMessageError';
  }
}

// Passa pela rota do servidor em vez de gravar direto na tabela: é o que
// permite avisar o destinatário por e-mail (lib/message-emails.ts). A rota
// grava com a sessão do próprio usuário (cookie), então as regras do banco
// (policy de INSERT + limite de envio) continuam valendo iguais.
export async function sendMessage(adId: string, receiverId: string, content: string) {
  let res: Response;
  try {
    res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ adId, receiverId, content }),
    });
  } catch {
    throw new SendMessageError('internal', 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = typeof body?.error === 'string' ? body.error : 'internal';
    const known = ['unauthorized', 'rate_limited', 'not_allowed', 'not_found', 'invalid_payload'] as const;
    throw new SendMessageError((known as readonly string[]).includes(reason) ? (reason as (typeof known)[number]) : 'internal', res.status);
  }
  return body?.message ?? null;
}

// Quantas mensagens recebidas a pessoa ainda não abriu (contador do cabeçalho).
export const CHAVE_NAO_LIDAS = 'mensagensNaoLidas';
export async function contarNaoLidas(userId: string): Promise<number> {
  const { count, error } = await getSupabase()
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', userId)
    .is('read_at', null);
  if (error) throw error;
  return count || 0;
}

export async function marcarConversaLida(adId: string, outroId: string): Promise<void> {
  const { error } = await getSupabase().rpc('marcar_conversa_lida', { p_ad_id: adId, p_outro_id: outroId });
  if (error) throw error;
}

export function subscribeToMessages(userId: string, callback: (payload: any) => void) {
  const channel = getSupabase()
    .channel('messages')
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'messages',
      filter: `receiver_id=eq.${userId}`
    }, callback);
  channel.subscribe();
  return channel;
}

// ─── LEILÕES ───────────────────────────────────────────────────

export async function getAuctions({ status = 'live', limit = 20 } = {}) {
  const { data, error } = await getSupabase()
    .from('auctions')
    .select('*, ads(title_pt, images, price, category_id), profiles(name)')
    .eq('status', status)
    .order('end_at', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function placeBid(auctionId: string, amount: number | string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // Sanitização de entrada: aceita "1.500,00" (formato BR) ou "1500.00"
  const sanitized = typeof amount === 'string'
    ? amount.replace(/\./g, '').replace(',', '.')
    : amount;
  const numAmount = Number(sanitized);
  if (!isFinite(numAmount) || numAmount <= 0) throw new Error('Valor do lance inválido.');
  // A função deriva o usuário de auth.uid() internamente — nunca aceita
  // p_user_id do cliente. Ver supabase/migrations/20260823140000.
  const { data, error } = await getSupabase().rpc('place_bid_atomic', {
    p_auction_id: auctionId, p_amount: numAmount
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || 'Erro ao processar lance.');
  return data;
}

// FUNCIONALIDADE NOVA: lance por LOTE do "Leilão Virtual"
// (auction_events/auction_lots) — sistema separado do leilão de anúncio
// individual acima (auctions/auction_bids). Antes desta função existir,
// LotBiddingModal chamava placeBid() passando o id do EVENTO, que
// place_bid_atomic procurava na tabela errada (auctions) — todo lance
// falhava com "Leilão não encontrado". Ver
// supabase/migrations/20260824160000_add_lot_bidding_system.sql.
export async function placeLotBid(lotId: string, amount: number | string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  const sanitized = typeof amount === 'string'
    ? amount.replace(/\./g, '').replace(',', '.')
    : amount;
  const numAmount = Number(sanitized);
  if (!isFinite(numAmount) || numAmount <= 0) throw new Error('Valor do lance inválido.');
  const { data, error } = await getSupabase().rpc('place_lot_bid_atomic', {
    p_lot_id: lotId, p_amount: numAmount
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || 'Erro ao processar lance.');
  // Avisa por e-mail quem foi superado. O lance já está gravado: falha aqui não importa a quem deu o lance.
  if (data.bid_id) {
    fetch('/api/auctions/bid-notice', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bidId: data.bid_id }),
    }).catch(() => {});
  }
  return data;
}

// ─── BANNERS ────────────────────────────────────────────────────

// Mapa bidirecional UF <-> nome completo do estado — mesmo conteúdo de
// BR_STATES em lib/services/ads.service.ts (server-only, não pode ser
// importado por este arquivo client-safe) e da cópia local em
// app/(public)/anunciar/_components/StepLocation.tsx. Duplicado aqui de
// propósito, seguindo o mesmo padrão já usado nesses dois arquivos.
const BR_STATES: Record<string, string> = {
  'Acre': 'AC', 'AC': 'Acre',
  'Alagoas': 'AL', 'AL': 'Alagoas',
  'Amapá': 'AP', 'AP': 'Amapá',
  'Amazonas': 'AM', 'AM': 'Amazonas',
  'Bahia': 'BA', 'BA': 'Bahia',
  'Ceará': 'CE', 'CE': 'Ceará',
  'Distrito Federal': 'DF', 'DF': 'Distrito Federal',
  'Espírito Santo': 'ES', 'ES': 'Espírito Santo',
  'Goiás': 'GO', 'GO': 'Goiás',
  'Maranhão': 'MA', 'MA': 'Maranhão',
  'Mato Grosso': 'MT', 'MT': 'Mato Grosso',
  'Mato Grosso do Sul': 'MS', 'MS': 'Mato Grosso do Sul',
  'Minas Gerais': 'MG', 'MG': 'Minas Gerais',
  'Pará': 'PA', 'PA': 'Pará',
  'Paraíba': 'PB', 'PB': 'Paraíba',
  'Paraná': 'PR', 'PR': 'Paraná',
  'Pernambuco': 'PE', 'PE': 'Pernambuco',
  'Piauí': 'PI', 'PI': 'Piauí',
  'Rio de Janeiro': 'RJ', 'RJ': 'Rio de Janeiro',
  'Rio Grande do Norte': 'RN', 'RN': 'Rio Grande do Norte',
  'Rio Grande do Sul': 'RS', 'RS': 'Rio Grande do Sul',
  'Rondônia': 'RO', 'RO': 'Rondônia',
  'Roraima': 'RR', 'RR': 'Roraima',
  'Santa Catarina': 'SC', 'SC': 'Santa Catarina',
  'São Paulo': 'SP', 'SP': 'São Paulo',
  'Sergipe': 'SE', 'SE': 'Sergipe',
  'Tocantins': 'TO', 'TO': 'Tocantins',
};

// Fisher-Yates — usado pra alternar impressão entre banners concorrentes
// (mesma posição + mesmo alvo geográfico) em vez de sempre exibir o mesmo.
function shuffleBanners<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export async function getBanners(position: string, userLoc: any = null) {
  const { data } = await getSupabase()
    .from('banners')
    .select('id, image_url, link_url, name, target_type, target_location')
    .eq('position', position)
    .eq('status', 'active')
    .limit(20);
  const allBanners = data || [];
  if (!userLoc) return shuffleBanners(allBanners);
  const norm = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const locCity = norm(userLoc.city);
  const locState = norm(userLoc.state);
  const locCountry = norm(userLoc.country);
  // Membros plenos do Mercosul — usado pelo alvo 'mercosul' (banner regional,
  // sem target_location próprio, ver app/(admin)/admin/banners/page.tsx).
  const MERCOSUL_COUNTRIES = new Set(['brasil', 'argentina', 'uruguai', 'paraguai']);

  const cityB: any[] = [], stateB: any[] = [], countryB: any[] = [], mercosulB: any[] = [], globalB: any[] = [];
  for (const b of allBanners) {
    const type = b.target_type || 'global';
    const loc = norm(b.target_location);
    if (type === 'city') {
      // Separador '|' (não '-'): nomes reais de município têm hífen (ex.:
      // Embu-Guaçu/SP), o que quebrava tanto a UI de cadastro quanto este
      // parsing quando ambos usavam '-'.
      const rawParts = (b.target_location || '').split('|');
      const targetCity = norm(rawParts[0] || '');
      // BUG CRITICO CORRIGIDO (teste completo de monetizacao de banners,
      // 2026-09-01): a UI de cadastro so permite digitar a UF (2 letras, ex.
      // "SP") neste campo, mas userLoc.state (useGeoLocation/lib/geoip.ts)
      // vem como o NOME COMPLETO do estado (ex. "Sao Paulo") - a UF nunca
      // batia com o nome completo e nenhum banner de cidade jamais era
      // exibido a ninguem. Corrigido com o MESMO criterio ja usado pela
      // pagina de listagem (getAdsListagem em lib/services/ads.service.ts):
      // expande o valor salvo nos dois sentidos via BR_STATES (UF -> nome
      // completo e vice-versa) e aceita casar com qualquer uma das duas
      // formas. O lookup precisa ser feito ANTES de normalizar (chaves de
      // BR_STATES sao exatas, ex. "SP"/"Sao Paulo"), so normalizando o
      // resultado da busca.
      const rawTargetState = (rawParts[1] || '').trim();
      const targetStateAlt = BR_STATES[rawTargetState] || BR_STATES[rawTargetState.toUpperCase()] || '';
      const targetState = norm(rawTargetState);
      const targetStateAltNorm = norm(targetStateAlt);
      const stateMatches = targetState === locState || (!!targetStateAltNorm && targetStateAltNorm === locState);
      if (targetCity === locCity && stateMatches) cityB.push(b);
    }
    else if (type === 'state' && loc === locState) stateB.push(b);
    else if (type === 'country' && loc === locCountry) countryB.push(b);
    else if (type === 'mercosul' && MERCOSUL_COUNTRIES.has(locCountry)) mercosulB.push(b);
    else if (type === 'global') globalB.push(b);
  }
  const winner = cityB.length ? cityB : stateB.length ? stateB : countryB.length ? countryB : mercosulB.length ? mercosulB : globalB;
  return shuffleBanners(winner);
}

// ─── GEO ────────────────────────────────────────────────────────

export async function getCountries() {
  const { data, error } = await getSupabase().from('paises').select('*').order('nome', { ascending: true });
  if (error) throw error;
  return data;
}

export async function getStates(paisId: string) {
  const { data, error } = await getSupabase().from('estados').select('*').eq('pais_id', paisId).order('nome', { ascending: true });
  if (error) throw error;
  return data;
}

export async function getCities(estadoId: string) {
  const { data, error } = await getSupabase().from('cidades').select('*').eq('estado_id', estadoId).order('nome', { ascending: true });
  if (error) throw error;
  return data;
}

// ─── PERFIL ─────────────────────────────────────────────────────

export async function getSellerProfile(userId: string) {
  // BUG CORRIGIDO (varredura de segurança, vazamento de dados): função sem
  // chamador hoje (código morto), mas expunha phone_whatsapp de OUTRO
  // usuário pra quem chamasse — mesma classe de vazamento já corrigida em
  // app/(public)/anuncio/[id]/page.tsx. Removido preventivamente.
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('id, name, display_name, avatar_url, verified, country, created_at')
    .eq('id', userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getSellerAds(userId: string) {
  const { data, error } = await getSupabase()
    .from('ads')
    .select('id, title_pt, title_es, price, currency, category_id, location, status, images, is_featured, created_at, categories(name_pt, name_es, icon)')
    .eq('user_id', userId).eq('status', 'active').order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return data || [];
}

// ─── PAINEL ─────────────────────────────────────────────────────

// BUG CORRIGIDO (fechamento pré-produção): phone_whatsapp mudou de profiles
// pra user_secrets (RLS self-only) — vazava pra qualquer usuário autenticado
// via profiles antes (RLS de profiles é pública, só a coluna era revogada de
// anon). Precisa entrar aqui pra updateProfile() gravar no lugar certo.
const SECRET_KEYS = ['document_type', 'document_number', 'zip_code', 'street',
  'number', 'complement', 'neighborhood', 'kyc_doc_url', 'kyc_selfie_url', 'account_type',
  'phone_whatsapp'];

export async function updateProfile(userId: string, updates: Record<string, any>) {
  const profileUpdates: Record<string, any> = {};
  const secretUpdates: Record<string, any> = { id: userId, updated_at: new Date().toISOString() };
  let hasSecrets = false;
  for (const [k, v] of Object.entries(updates)) {
    if (SECRET_KEYS.includes(k)) { secretUpdates[k] = v; hasSecrets = true; }
    else profileUpdates[k] = v;
  }
  // Dados privados primeiro: são os que têm trava e unicidade no banco. Na
  // ordem inversa, um CPF recusado deixava metade do perfil já gravada.
  if (hasSecrets) {
    const { error } = await getSupabase().from('user_secrets').upsert(secretUpdates);
    if (error) throw error;
  }
  if (Object.keys(profileUpdates).length > 0) {
    const { error } = await getSupabase()
      .from('profiles').update({ ...profileUpdates, updated_at: new Date().toISOString() })
      .eq('id', userId);
    if (error) throw error;
  }
}

export async function getProfile(userId: string) {
  const [profileResult, secretsResult] = await Promise.all([
    // Selecionar colunas específicas — sem select('*') que exporia campos sensíveis
    getSupabase()
      .from('profiles')
      .select('id, name, display_name, avatar_url, bio, city, state, country, verified, kyc_status, created_at')
      .eq('id', userId)
      .maybeSingle(),
    // user_secrets: apenas dados que o próprio usuário precisa ver no painel
    // NUNCA retornar: is_admin (client não deve saber), kyc_doc_url/kyc_selfie_url (URLs de storage privado)
    getSupabase()
      .from('user_secrets')
      .select('plan, document_type, zip_code, street, number, complement, neighborhood, phone_whatsapp')
      .eq('id', userId)
      .maybeSingle(),
  ]);
  if (profileResult.error) throw profileResult.error;
  const data: any = profileResult.data || {};
  if (secretsResult.data) Object.assign(data, secretsResult.data);
  return data;
}

export async function getMyAds({ status = 'all', page = 1, limit = 12 } = {}): Promise<{ data: any[], total: number }> {
  const session = await getSession();
  if (!session) return { data: [], total: 0 };
  const from = (page - 1) * limit;
  let q = getSupabase()
    .from('ads')
    .select('id, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, rejection_reason', { count: 'exact' })
    .eq('user_id', session.user.id)
    // BUG CORRIGIDO (achado ao vivo, varredura de segurança/confiabilidade,
    // 2026-09-24): sem este filtro, um anúncio excluído (status='deleted')
    // aparecia na aba "Todos os Status" rotulado como "Pendente" (fallback
    // de STATUS_LABELS) com o botão de pausar/reativar ativo — um clique
    // acidental nele virava 'paused' e outro 'active', ressuscitando um
    // anúncio que o usuário considerava excluído definitivamente. Mesmo
    // filtro que lib/supabase-panel.ts já tinha (implementação irmã, não
    // usada pela UI real) — unificado aqui, que é a função que MyAdsTab.tsx
    // de fato importa.
    .not('status', 'eq', 'deleted');

  if (status !== 'all') q = q.eq('status', status);
  
  const { data, count, error } = await q
    .order('created_at', { ascending: false })
    .range(from, from + limit - 1);
    
  if (error) throw error;
  return { data: data || [], total: count || 0 };
}

/** Quantos destaques o vendedor usa agora (o banco conta todos os não retirados). */
export async function contarDestaques(userId: string): Promise<number> {
  const { count, error } = await getSupabase()
    .from('ads').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('featured', true);
  if (error) throw error;
  return count || 0;
}

export async function alterarDestaque(adId: string, destacar: boolean) {
  const res = await fetch('/api/ads/destaque', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adId, destacar }),
  });
  const corpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(corpo.error || '');
}

export async function deleteAd(adId: string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // Soft-delete: preserva o registro para auditoria, enquanto o remove da listagem pública
  const { error } = await getSupabase()
    .from('ads')
    .update({ status: 'deleted', updated_at: new Date().toISOString() })
    .eq('id', adId)
    .eq('user_id', session.user.id);
  if (error) throw error;
}

// ── COTA DE ANÚNCIOS (janela de graça de downgrade) ─────────────────────────
// Ver supabase/migrations/20260901110000_grace_period_pausa_anuncios_excedentes.sql.
// Mesmo padrão de toggleAdStatus/rpcToggleFav logo acima: chamada direta do
// client (anon key + sessão do usuário), não passa por rota de API — as duas
// funções SQL abaixo derivam o usuário de auth.uid() internamente.
export async function getAdQuotaPending() {
  const session = await getSession();
  if (!session) return null;
  const { data, error } = await getSupabase()
    .from('ad_quota_pending')
    .select('max_ads, deadline')
    .eq('user_id', session.user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function applyAdQuotaGraceSelection(keepAdIds: string[]) {
  const { error } = await getSupabase().rpc('apply_ad_quota_grace_selection', { p_keep_ad_ids: keepAdIds });
  if (error) throw error;
}

export async function toggleAdStatus(adId: string, currentStatus: string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // newStatus vinha só do `currentStatus` que o CHAMADOR passa, nunca
  // conferido contra o status real no banco. Como o único guard de
  // moderação (trigger guard_ad_moderation) só barra transições ENTRANDO
  // em 'active', chamar toggleAdStatus(idDeUmAnuncioJaExcluido, 'qualquer
  // coisa que não seja "paused"') via console do navegador (mesma sessão,
  // supabase-js já no bundle) forçava newStatus='paused' e ressuscitava um
  // anúncio soft-deletado, contornando a garantia documentada em
  // deleteAd() de que o registro fica permanentemente fora de circulação.
  // `.eq('status', currentStatus)` faz o UPDATE só valer se o status real
  // no banco bater com o que o chamador alegou — currentStatus !== o
  // status verdadeiro (ex.: 'deleted') não afeta nenhuma linha.
  const newStatus = currentStatus === 'paused' ? 'active' : 'paused';
  const { data, error } = await getSupabase()
    .from('ads').update({ status: newStatus, updated_at: new Date().toISOString() })
    .eq('id', adId).eq('user_id', session.user.id).eq('status', currentStatus)
    .select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Anúncio não encontrado ou status desatualizado — recarregue a página.');
  return newStatus;
}

// BUG CORRIGIDO (varredura cruzada de cenários, feature aprovada pelo
// usuário): lia de `transactions`, uma tabela de um design de billing
// anterior ao atual (subscriptions + gateways reais) — nenhum código hoje
// grava linhas nela, então "Histórico de Faturas" estava sempre vazio ou
// mostrando dados congelados/nunca atualizados pra qualquer usuário real.
// `subscriptions` não é um livro-razão de faturas (não há uma linha por
// cobrança/mês) — é o estado atual da assinatura, ocasionalmente com mais
// de uma linha por usuário (ex.: assinatura antiga cancelada + nova). Por
// isso BillingTab.tsx passou a chamar isso de "Histórico de Assinaturas",
// não "Histórico de Faturas" — mostrar como se fosse uma fatura por mês
// seria inventar dados que o schema não tem.
export async function getMyBilling(): Promise<any[]> {
  const session = await getSession();
  if (!session) return [];
  const { data, error } = await getSupabase()
    .from('subscriptions').select('*').eq('user_id', session.user.id)
    .order('created_at', { ascending: false }).limit(50);
  // Engolir o erro fazia uma falha de rede parecer "você não tem assinaturas".
  if (error) throw error;
  return data || [];
}


export const PLAN_META: Record<string, { label: string; ads: number; featured: number; desc: string }> = {
  free:    { label: 'Grátis',  ads: 3,   featured: 0,  desc: 'Até 3 anúncios ativos' },
  pro:     { label: 'Pro',     ads: 15,  featured: 2,  desc: 'Até 15 anúncios, 2 destaques' },
  premium: { label: 'Premium', ads: 999, featured: 10, desc: 'Anúncios ilimitados, 10 destaques' },
};
