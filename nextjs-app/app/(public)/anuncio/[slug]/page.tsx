import { exigirLeitura } from '@/lib/dados/exigir-leitura';
import { TraduzirAnuncio } from '@/components/ads/TraduzirAnuncio';
import { STORAGE_BASE } from '@/lib/anuncios/storage';
import { notFound, permanentRedirect } from 'next/navigation';
import { cache, Suspense } from 'react';
import { createHash } from 'crypto';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getLocale } from '@/lib/idioma/locale-server';
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale';
import Link from 'next/link';
import { VoltarAosResultados } from '@/components/ads/VoltarAosResultados';
import { sanitizeHtml } from '@/lib/seguranca/sanitize';
import { AdBanner } from '@/components/AdBanner';
import { AdGallery } from '@/components/ads/AdGallery';
import { FichaAnimal } from '@/components/animal/FichaAnimal';
import { AdSidebar } from '@/components/ads/AdSidebar';
import { StickyMobileCta } from '@/components/ads/StickyMobileCta';
import { SimilarAds } from '@/components/ads/SimilarAds';
import { ShareButton } from '@/components/ads/ShareButton';
import { RecentViewTracker } from '@/components/ads/RecentViewTracker';
import { createAnonClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { getGeoParams } from '@/lib/anuncios/listagem-utils';
import { t as _t, type Lang } from '@/lib/constants';
import { escapeJsonLd } from '@/lib/seguranca/json-ld';
import { resolverIpConfiavel } from '@/lib/seguranca/ip-utils';
import { ehRobo } from '@/lib/seguranca/robo';
import { formatPrecoAnuncio, unidadeDePreco } from '@/lib/currency';
import '../../anuncio.css';

// Sem singleton de módulo — cliente criado por-request dentro das funções
const FALLBACK_IMG = '/assets/hero_farm.webp';
// BUG CORRIGIDO (auditoria de SEO): og:image/twitter:image exigem URL
// absoluta — usar FALLBACK_IMG (path relativo) direto fazia o card de
// WhatsApp/Facebook não mostrar imagem nenhuma pra anúncio sem foto.
const FALLBACK_IMG_ABSOLUTE = `${SITE_URL}${FALLBACK_IMG}`;

// Regex de validação de UUID v4
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Strings específicas desta página (não compartilhadas o bastante pra entrar
// no dicionário global I18N) — "Início" e "Anúncios" (fallback de categoria)
// reaproveitam I18N.nav_home/footer_ads via _t() abaixo.
const PAGE_TEXT: Record<Lang, {
  notFoundTitle: string;
  fallbackTitle: string;
  metaDescFallback: (title: string) => string;
  navAriaLabel: string;
  breadcrumbCurrent: string;
  backToResults: string;
  sellerDescTitle: string;
  tagsTitle: string;
  priceOnRequest: string;
  priceLabel: string;
  negotiable: string;
  talkToSeller: string;
  whatsappUnavailable: string;
  sendMessageCta: string;
}> = {
  pt: {
    notFoundTitle: 'Anúncio não encontrado',
    fallbackTitle: 'Anúncio',
    metaDescFallback: (title) => `Veja detalhes do anúncio ${title}`,
    navAriaLabel: 'Navegação',
    breadcrumbCurrent: 'Anúncio',
    backToResults: 'Voltar aos resultados',
    sellerDescTitle: 'Descrição do Vendedor',
    tagsTitle: 'Tags',
    priceOnRequest: 'Sob consulta',
    priceLabel: 'Valor sugerido',
    negotiable: 'Negociável',
    talkToSeller: 'Falar com Vendedor',
    whatsappUnavailable: 'WhatsApp não disponível',
    sendMessageCta: 'Enviar Mensagem',
  },
  es: {
    notFoundTitle: 'Anuncio no encontrado',
    fallbackTitle: 'Anuncio',
    metaDescFallback: (title) => `Mira los detalles del anuncio ${title}`,
    navAriaLabel: 'Navegación',
    breadcrumbCurrent: 'Anuncio',
    backToResults: 'Volver a los resultados',
    sellerDescTitle: 'Descripción del Vendedor',
    tagsTitle: 'Etiquetas',
    priceOnRequest: 'A consultar',
    priceLabel: 'Valor sugerido',
    negotiable: 'Negociable',
    talkToSeller: 'Hablar con el Vendedor',
    whatsappUnavailable: 'WhatsApp no disponible',
    sendMessageCta: 'Enviar Mensaje',
  },
};

function imageUrl(path: string): string {
  if (!path) return FALLBACK_IMG;
  if (path.startsWith('http')) return path;
  return STORAGE_BASE + path;
}

// BUG CORRIGIDO (auditoria de SEO): title/OG title sem limite (o campo do
// formulário aceita até 100 caracteres) saía cortado no meio da palavra
// pelo Google/redes sociais. Só usado pro <title>/OG — o h1/galeria da
// própria página continua mostrando o título completo.
function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + '…';
}

// BUG CORRIGIDO (auditoria de SEO): a meta description só removia tags
// (.replace(/<[^>]*>/g, '')) sem decodificar entidades HTML nem inserir
// espaço ao remover tags de bloco — texto do Quill como
// "<p>Trator ótimo.</p><p>Aceito troca.</p>" virava
// "Trator ótimo.Aceito troca." colado, e "café &amp; grãos" aparecia cru
// com a entidade no snippet do Google/WhatsApp.
function stripHtmlForMeta(html: string, maxLen: number): string {
  const comEspacos = html
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ');
  const semTags = comEspacos.replace(/<[^>]*>/g, '');
  const decodificado = semTags
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
  const colapsado = decodificado.replace(/\s+/g, ' ').trim();
  return colapsado.length > maxLen ? colapsado.slice(0, maxLen - 1).trimEnd() + '…' : colapsado;
}

// BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS,
// 2026-09-24): generateMetadata e o corpo de AdDetailsPage faziam cada um
// sua PRÓPRIA query separada em ads.eq('slug', ...), com sets de colunas
// diferentes — 2 round-trips ao Postgres pro MESMO anúncio, na página de
// conteúdo mais visitada do site. Mesmo padrão já usado em
// vendedor/[slug]/page.tsx (resolveProfileBySlug, cache() do React dedupa
// por request quando generateMetadata e o corpo chamam com o MESMO
// argumento). Busca a lista COMPLETA de colunas que o corpo da página
// precisa — generateMetadata só lê o subconjunto que usa dela. Sem filtro
// explícito de status: RLS ("Active ads are viewable by everyone") já
// restringe createAnonClient() (sempre role anon, nunca a sessão de um
// dono logado) a status='active' e não-bloqueado, mesmo comportamento que
// o corpo da página já dependia implicitamente antes desta unificação.
//
// BUG CORRIGIDO (achado ao vivo, 2026-12-24): esta consulta usava o cache
// padrão de 1 HORA do createAnonClient() e nada no app invalida esse cache.
// Consequências reais, todas por até 1h depois da mudança:
//  - anúncio recém-aprovado pelo admin continuava dando 404 se alguém tinha
//    aberto o link enquanto estava pendente (o "não existe" fica guardado) —
//    reproduzido ao vivo, com o anúncio já aparecendo na listagem;
//  - preço, descrição e fotos editados pelo vendedor não apareciam na página;
//  - anúncio pausado, removido ou de vendedor bloqueado continuava no ar.
// Nem 60s resolvem (31/12/2026): a resposta vencida ainda é entregue ao primeiro visitante, mesmo dias
// depois. A decisão do admin e a edição do vendedor têm de valer na visita seguinte, então não guarda.
/** Colunas pedidas em resolveAdBySlug. */
interface AnuncioDaPagina {
  id: string;
  slug: string;
  title_pt: string;
  title_es: string | null;
  description: string | null;
  description_es: string | null;
  images: string[] | null;
  video_url: string | null;
  condition: string | null;
  category_id: string;
  price: number | null;
  currency: string | null;
  expires_at: string | null;
  status: string;
  price_unit_pt: string | null;
  price_unit_es: string | null;
  negotiable: boolean | null;
  city: string | null;
  state: string | null;
  country: string | null;
  tags_es: string[] | null;
  tags_pt: string[] | null;
  views_count: number | null;
  created_at: string;
  user_id: string;
  featured: boolean | null;
  ficha_animal: Parameters<typeof FichaAnimal>[0]['ficha'];
  profiles: {
    id: string;
    slug: string;
    name: string | null;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean | null;
    created_at: string;
    email_verified: boolean | null;
    phone_verified: boolean | null;
  };
  categories: { name_pt: string; name_es: string; icon: string | null };
}

const resolveAdBySlug = cache(async (slugParam: string) => {
  const supabase = createAnonClient(0);
  const { data, error } = await supabase
    .from('ads')
    .select('id, slug, title_pt, title_es, description, description_es, images, video_url, condition, category_id, price, currency, expires_at, status, price_unit_pt, price_unit_es, negotiable, city, state, country, tags_es, tags_pt, views_count, created_at, user_id, featured, ficha_animal, profiles!inner(id, slug, name, display_name, avatar_url, verified, created_at, email_verified, phone_verified), categories!inner(name_pt, name_es, icon)')
    .eq('slug', slugParam)
    .maybeSingle();
  exigirLeitura('ads', error);
  return data as AnuncioDaPagina | null;
});

// Só o booleano "vendedor tem WhatsApp" sai daqui (o número nunca sai do
// servidor — ver comentários no corpo da página). Consulta via service_role
// a cada visita era uma ida ao Postgres no caminho crítico; o dado muda
// raramente, então fica em cache entre requisições por 5 min. Erro de banco
// lança (não é cacheado) e vira "sem WhatsApp" só nesta requisição.
const getHasWhatsappCached = unstable_cache(
  async (profileId: string) => {
    const { data, error } = await createAdminClient()
      .from('user_secrets')
      .select('phone_whatsapp')
      .eq('id', profileId)
      .maybeSingle();
    if (error) throw error;
    return !!data?.phone_whatsapp;
  },
  ['ad-seller-has-whatsapp'],
  { revalidate: 300 },
);
async function getHasWhatsapp(profileId: string): Promise<boolean> {
  try {
    return await getHasWhatsappCached(profileId);
  } catch (e) {
    console.error('[AdDetails] Falha ao checar WhatsApp do vendedor:', e);
    return false;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: slugParam } = await params;

  // BUG CRÍTICO CORRIGIDO (migração de SEO para URLs de idioma reais):
  // generateMetadata e o corpo da página tinham cada um sua PRÓPRIA cópia
  // da lógica de prioridade (searchParams.lang > cookie), e divergiram —
  // exatamente o bug que motivou toda essa migração (hreflang declarando
  // duas URLs que serviam o MESMO HTML). getLocale() lê o locale decidido
  // por proxy.ts (prefixo /es na URL, a fonte de verdade agora) — chamado
  // aqui E no corpo da página, nunca mais duas implementações divergentes.
  const lang = await getLocale();
  const tx = PAGE_TEXT[lang];

  const supabase = createAnonClient();
  const ad = await resolveAdBySlug(slugParam);

  // BUG CORRIGIDO (teste completo do site, 2026-08-24): soft-404 — a página
  // sempre respondia HTTP 200 mesmo para um id inexistente (curl confirmou
  // em dev E em build de produção real). Causa: esta rota tem loading.tsx,
  // que envolve o page.tsx num Suspense — o streaming já começa como 200
  // antes do notFound() do corpo da página rodar, e o status não pode mais
  // mudar depois que qualquer HTML foi enviado (comportamento documentado
  // do App Router). generateMetadata roda ANTES do corpo começar a
  // streamar, então chamar notFound() aqui (que já sabia que o anúncio não
  // existe, só nunca chamava) resolve sem precisar remover o skeleton de
  // loading do caminho feliz.
  //
  // MIGRAÇÃO UUID→SLUG: um link antigo (já indexado pelo Google ou
  // compartilhado) aponta pro UUID cru, não pro slug — se o parâmetro tem
  // formato de UUID, tenta achar o anúncio real por id antes de desistir, e
  // redireciona 301 pra URL de slug definitiva (preserva o locale ativo).
  // Só depois desse fallback é que um "não existe mesmo" vira notFound().
  if (!ad) {
    if (UUID_REGEX.test(slugParam)) {
      const { data: byId, error } = await supabase
        .from('ads')
        .select('slug')
        .eq('id', slugParam)
        .eq('status', 'active')
        .maybeSingle();
      exigirLeitura('ads', error);
      if (byId) permanentRedirect(localizedPath(`/anuncio/${byId.slug}`, lang));
    }
    notFound();
  }

  // BUG CORRIGIDO (auditoria de i18n, 2026-08-26): ordem estava
  // `ad.title_pt || ad.title_es` — nunca usava o título em espanhol mesmo
  // com lang="es" e title_es preenchido. Agora prioriza a coluna do idioma
  // ativo (com fallback pra pt quando a tradução ainda não existe).
  const fullTitle = (lang === 'es' && ad.title_es) ? ad.title_es : (ad.title_pt || ad.title_es || tx.fallbackTitle);
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
  // 2026-09-26): truncate(fullTitle, 60) não reservava espaço para o
  // sufixo " | Tauze Class" (14 caracteres) que o layout raiz acrescenta
  // via title.template, e que openGraph.title duplica manualmente logo
  // abaixo — qualquer anúncio com título original acima de ~46
  // caracteres (o campo aceita até 100) gerava um <title>/og:title de até
  // ~74 caracteres, sistematicamente acima do limite recomendado, em
  // TODA página de anúncio (a página de conteúdo mais visitada do site).
  // Mesmo raciocínio de orçamento de caracteres já aplicado em
  // categoria/[slug]/page.tsx pro mesmo sufixo.
  const title = truncate(fullTitle, 46);
  const imgUrl = ad.images?.[0] ? imageUrl(ad.images[0]) : FALLBACK_IMG_ABSOLUTE;
  const plainDescription = stripHtmlForMeta((lang === 'es' && ad.description_es) || ad.description || '', 160);

  // BUG CRÍTICO CORRIGIDO (migração de SEO): canonical/hreflang usavam
  // ?lang= como parâmetro — funcionava tecnicamente, mas dependia da MESMA
  // rota servir dois conteúdos diferentes por querystring, exatamente a
  // fragilidade que causou o bug do achado acima. Agora /es/anuncio/{slug}
  // é uma URL real e distinta (rewrite em proxy.ts) — canonical auto-
  // referente por locale, hreflang apontando pras duas URLs de verdade.
  const path = `/anuncio/${ad.slug}`;
  const canonicalUrl = `${SITE_URL}${localizedPath(path, lang)}`;

  return {
    title: title,
    description: plainDescription || tx.metaDescFallback(title),
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, path),
    },
    openGraph: {
      title: `${title} | Tauze Class`,
      description: plainDescription,
      url: canonicalUrl,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      images: [{ url: imgUrl, width: 1200, height: 630 }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Tauze Class`,
      images: [imgUrl],
    },
  };
}

export default async function AdDetailsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug: slugParam } = await params;

  // Mesma fonte de verdade de generateMetadata acima — ver comentário lá.
  const lang = await getLocale();
  const tx = PAGE_TEXT[lang];

  // ─── Cliente por-request (sem singleton de módulo) ──────────
  const supabase = createAnonClient();

  // BUG CORRIGIDO (teste completo do site, 2026-08-24): faltavam
  // email_verified/phone_verified — AdSidebar.tsx usa esses
  // campos pra decidir se mostra os selos de e-mail/telefone/identidade
  // verificados, que por isso nunca apareciam mesmo com o vendedor
  // realmente verificado no banco.
  //
  // BUG CRÍTICO CORRIGIDO (incidente ao vivo, 2026-08-29): phone_whatsapp
  // foi removida daqui — supabase/migrations/20260829120000_revoke_anon_
  // phone_whatsapp.sql revogou o SELECT dessa coluna pra `anon` (fix de
  // segurança em paralelo, feito por outra sessão), e um GRANT/REVOKE de
  // coluna faltando derruba a query INTEIRA com 42501, não só a coluna —
  // toda página de anúncio virou 404 pra 100% dos visitantes (confirmado
  // ao vivo contra o Postgrest de produção). O valor cru nunca era enviado
  // ao cliente mesmo antes disso (ver desestruturação abaixo) — só o
  // booleano hasWhatsapp precisa da coluna, buscado à parte via
  // service_role logo abaixo, isolado desta query pública.
  // BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24):
  // select('*') trazia colunas nunca usadas nesta página (ex.: a coluna
  // de full-text search `fts`, potencialmente pesada) em toda visita —
  // trocado por lista explícita. profiles.country também caiu (nunca lido
  // aqui — só o `ads.country` top-level, coluna distinta, é usado). Lista
  // levantada varrendo TODO o render path (página + AdGallery/AdSidebar/
  // StickyMobileCta/ShareButton/RecentViewTracker/JSON-LD) — dado o
  // histórico desta query já ter derrubado a página inteira 2x por coluna
  // faltando (ver comentários acima), qualquer nova coluna usada aqui no
  // futuro precisa ser adicionada em resolveAdBySlug (não aqui — a query
  // agora vive lá, compartilhada com generateMetadata via cache()).
  // `!inner` (em vez do LEFT JOIN implícito) casa com o runtime real —
  // essas relações sempre existem (confirmado ao vivo: 0 de 1225 ads com
  // category_id/user_id nulo), mesmo padrão já usado em
  // components/ads/SimilarAds.tsx (profiles!inner).
  const adRow = await resolveAdBySlug(slugParam);

  // BUG CORRIGIDO (achado ao vivo rodando `next build`, sem select('*')):
  // sem tipos gerados do banco (Database), o parser de tipos do postgrest-js
  // não sabe a cardinalidade de um embed a partir só da string — infere
  // `profiles`/`categories` como ARRAY mesmo com `!inner` (que só muda o
  // JOIN em runtime, não a inferência de tipo sem schema). O `*` de antes
  // mascarava isso (string ilegível pro parser, caía num tipo solto o
  // bastante pra não conflitar com as interfaces locais Ad/Profile de
  // AdSidebar.tsx). `as any` aqui é só apagamento de tipo — o formato real
  // em runtime (objeto único, não array) é o mesmo de sempre, inalterado.
  const ad = adRow as AnuncioDaPagina | null;

  // MIGRAÇÃO UUID→SLUG: mesmo fallback de generateMetadata — ver comentário
  // lá. Aqui não filtra por status (comportamento pré-existente preservado),
  // então a busca por id legado segue a mesma regra.
  if (!ad) {
    if (UUID_REGEX.test(slugParam)) {
      const { data: byId, error } = await supabase.from('ads').select('slug').eq('id', slugParam).maybeSingle();
      exigirLeitura('ads', error);
      if (byId) permanentRedirect(localizedPath(`/anuncio/${byId.slug}`, lang));
    }
    notFound();
  }

  const id = ad.id;

  // ─── Contagem de views com hash real do IP ──────────────────
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
  // 2026-09-26): esta chamada (resultado descartado, só efeito colateral)
  // e a busca de hasWhatsapp mais abaixo são duas idas e vindas
  // independentes ao Postgres que não dependem uma da outra, mas
  // bloqueavam o render em SEQUÊNCIA — quase dobrando o TTFB desta
  // página (a de conteúdo mais visitada do site) em vez de rodar em
  // paralelo, mesmo padrão já usado em app/(public)/layout.tsx. Dispara
  // aqui sem aguardar; o await real acontece só depois, junto com a
  // busca de hasWhatsapp.
  // LENTIDÃO (2026-10-12): mesmo em paralelo, o await final ainda segurava o
  // HTML até o Postgres confirmar a view — resultado que a página nem usa.
  // Agora roda em after(), depois da resposta já enviada ao visitante.
  const headersList = await headers();
  // O primeiro item do X-Forwarded-For é a parte que o cliente controla:
  // um laço com valores aleatórios gerava um ipHash novo a cada visita e
  // inflava views_count sem limite. Mesma resolução usada no rate limit.
  const rawIp = resolverIpConfiavel(headersList) || '127.0.0.1';
  // Hash SHA-256 truncado do IP + adId para deduplicação real por visitante
  const ipHash = createHash('sha256').update(rawIp + id).digest('hex').slice(0, 16);
  // Robô não conta como visita: buscadores percorrem os anúncios o dia inteiro.
  if (!ehRobo(headersList.get('user-agent'))) after(async () => {
    try {
      // Chave de serviço: a função fica fechada para o público, senão qualquer
      // um chamaria a API direto e inflaria as visitas.
      await createAdminClient().rpc('increment_ad_view_safe', { p_ad_id: id, p_ip_hash: ipHash });
    } catch (e) {
      console.error('[AdDetails] Failed to increment view:', e);
    }
  });

  // BUG CORRIGIDO (auditoria de i18n, 2026-08-26): mesma inversão de
  // prioridade do generateMetadata — título e nome da categoria exibidos
  // no corpo da página (breadcrumb, galeria, JSON-LD, sidebar) ignoravam
  // completamente o idioma ativo.
  const adTitle = (lang === 'es' && ad.title_es) ? ad.title_es : (ad.title_pt || ad.title_es || tx.fallbackTitle);
  const catName = lang === 'es'
    ? (ad.categories?.name_es || ad.categories?.name_pt || '')
    : (ad.categories?.name_pt || ad.categories?.name_es || '');
  // Mesmo padrão já correto de components/ads/AdCard.tsx pra tags_es
  // (coluna adicionada na migration de i18n — texto livre digitado pelo
  // vendedor, sem tradução automática, por isso o fallback pra tags_pt).
  const tags = lang === 'es' && ad.tags_es && ad.tags_es.length > 0 ? ad.tags_es : ad.tags_pt;

  // Disparada aqui (e não mais depois do getGeoParams) pra rodar em paralelo
  // com ele — as duas buscas são independentes. Ver explicação completa do
  // porquê de ser uma consulta separada mais abaixo, junto do await.
  const whatsappPromise = ad.profiles?.id
    ? getHasWhatsapp(ad.profiles.id)
    : Promise.resolve(false);

  // ─── Geo do usuário para Anúncios Similares ──────────────────
  const geoContext = await getGeoParams({});
  const preferredCity = geoContext.cidade || ad.city;
  const preferredState = geoContext.estado || ad.state;

  // ─── Sanitização do HTML de description ────────────────────
  // Necessário mesmo com sanitização no save, pois registros antigos podem
  // não ter sido sanitizados.
  //
  // BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): esta allowlist
  // vivia duplicada aqui, divergente da usada na escrita (lib/seguranca/sanitize.ts) —
  // sem 'a'/'u'/'s', então um link ou sublinhado/tachado formatado pelo
  // usuário no editor (RichTextEditor.tsx expõe os dois) sobrevivia à
  // gravação e desaparecia só nesta página pública. Usa a mesma função
  // (sanitizeHtml) da escrita — uma allowlist só, nunca mais diverge.
  const adDescription = (lang === 'es' && ad.description_es) || ad.description || '';
  const safeDescription = sanitizeHtml(adDescription);

  // BUG CORRIGIDO (auditoria de SEO): três problemas no Product/Offer:
  //  1. `ad.images?.map(...) || [FALLBACK_IMG]` — array VAZIO (`[]`) é
  //     truthy em JS, então o fallback nunca disparava pra anúncio sem
  //     foto nenhuma; Google trata `image: []` como campo ausente/inválido
  //     e nega elegibilidade a rich result justo nesse caso.
  //  2. `price: ad.price || 0` gravava preço ZERO ("grátis") pra anúncio
  //     "Sob consulta" (sem preço) — dado estruturado contradizendo o que
  //     a própria página mostra. Omite o bloco `offers` inteiro quando não
  //     há preço, em vez de inventar um valor.
  //  3. `itemCondition` sempre fixo em UsedCondition, ignorando
  //     ads.condition (já vinha no select('*'), nunca era lido).
  const temFotos = Array.isArray(ad.images) && ad.images.length > 0;
  const itemCondition = ad.condition === 'novo' || ad.condition === 'new'
    ? 'https://schema.org/NewCondition'
    : 'https://schema.org/UsedCondition';

  // BUG CORRIGIDO (auditoria de SEO, 2ª rodada): breadcrumb visual real já
  // existe (Início > Categoria > Anúncio, ver <nav className="breadcrumb">
  // abaixo) mas nunca tinha o schema.org BreadcrumbList correspondente —
  // rich result de breadcrumb no Google (economiza espaço vertical no
  // resultado de busca, mostra a hierarquia em vez da URL crua).
  const productUrl = `${SITE_URL}${localizedPath(`/anuncio/${ad.slug}`, lang)}`;
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: _t('nav_home', lang), item: `${SITE_URL}${localizedPath('/', lang)}` },
      {
        '@type': 'ListItem',
        position: 2,
        name: catName || _t('footer_ads', lang),
        item: `${SITE_URL}${localizedPath(`/listagem${ad.category_id ? `?categoria=${ad.category_id}` : ''}`, lang)}`,
      },
      { '@type': 'ListItem', position: 3, name: adTitle, item: productUrl },
    ],
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: adTitle,
        url: productUrl,
        image: temFotos ? ad.images!.map((img: string) => imageUrl(img)) : [FALLBACK_IMG_ABSOLUTE],
        description: stripHtmlForMeta(adDescription || adTitle, 500),
        ...(ad.price ? {
          offers: {
            '@type': 'Offer',
            url: productUrl,
            priceCurrency: ad.currency || 'BRL',
            price: ad.price,
            itemCondition,
            availability: ad.status === 'active' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
            // BUG CORRIGIDO (auditoria de SEO): faltava priceValidUntil no
            // Offer (recomendado pelo Google pra elegibilidade de rich
            // result de preço). Usa ads.expires_at, que já existe e é real
            // (data de expiração de verdade do anúncio) — omite o campo em
            // vez de inventar uma data quando o anúncio não tem uma.
            ...(ad.expires_at ? { priceValidUntil: new Date(ad.expires_at).toISOString().slice(0, 10) } : {}),
            seller: {
              '@type': 'Person',
              name: ad.profiles?.display_name || ad.profiles?.name || 'Vendedor',
            },
          },
        } : {}),
      },
      breadcrumbJsonLd,
    ],
  };

  // GAP DE SEGURANÇA CORRIGIDO (2026-08-25): o painel lateral no desktop
  // lia profiles.phone_whatsapp direto do objeto `ad`, serializado pro
  // client component <AdSidebar> — expondo o WhatsApp do vendedor no
  // HTML/RSC payload pra QUALQUER visitante sem login, mesmo o dado
  // sendo protegido com autenticação, rate limit e verificação de origin
  // no CTA mobile via /api/contact-seller. Agora só um booleano
  // (hasWhatsapp) atravessa pro client; o número em si nunca sai do
  // servidor, e o botão do desktop passa a usar a mesma rota protegida.
  //
  // phone_whatsapp não vem mais na query principal (ver comentário acima,
  // incidente 2026-08-29) — buscado à parte via service_role. BUG CORRIGIDO
  // (fechamento pré-produção): a coluna mudou de profiles pra user_secrets
  // (migration 20260829130000); service_role ignora RLS de qualquer forma,
  // só o nome da tabela mudou. O valor em si é descartado logo em seguida;
  // só o booleano sobrevive.
  let hasWhatsapp = false;
  hasWhatsapp = await whatsappPromise;
  const adForSidebar = ad;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLd) }}
      />
      <RecentViewTracker ad={adForSidebar} />

      {/* BREADCRUMB */}
      <div className="page-header ad-page-header">
        <div className="ad-page-header-pattern"></div>
        <div className="container ad-breadcrumb-container">
          <nav className="breadcrumb ad-breadcrumb-nav" aria-label={tx.navAriaLabel}>
            <Link href="/">{_t('nav_home', lang)}</Link>
            <span aria-hidden>›</span>
            <Link href={`/listagem${ad.category_id ? `?categoria=${ad.category_id}` : ''}`}>
              {catName || _t('footer_ads', lang)}
            </Link>
            <span aria-hidden>›</span>
            <strong className="ad-breadcrumb-current">{tx.breadcrumbCurrent}</strong>

            <div className="ad-breadcrumb-actions">
              <ShareButton title={adTitle} text={adDescription.replace(/<[^>]*>/g, '').substring(0, 80)} lang={lang} />
              <VoltarAosResultados lang={lang} className="ad-breadcrumb-back">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"></polyline></svg>
                {tx.backToResults}
              </VoltarAosResultados>
            </div>
          </nav>
        </div>
      </div>

      {/* CONTENT */}
      <div className="container ad-main-content">
        <div className="product-grid">

          {/* LEFT COLUMN */}
          <div className="product-gallery-area ad-gallery-col">
            <AdGallery images={ad.images} videoUrl={ad.video_url} title={adTitle} lang={lang} />

            {/* RESUMO MOBILE — pedido do usuário (opinião dada ao vivo sobre
                a nova ordem mobile): título/preço/local só apareciam depois
                da descrição inteira, mas é a 1ª coisa que quem navega quer
                ver. Só existe visualmente no mobile (globals.css); no
                desktop o mesmo título/preço/local continua só dentro do
                AdSidebar (.sidebar-title-price-location, oculto no mobile) —
                nunca os dois ao mesmo tempo, pra não duplicar.
                BUG CORRIGIDO (auditoria de SEO, 2026-09-08): esta cópia usava
                <h1> igual à do AdSidebar — como as duas ficam no HTML o
                tempo todo (só uma visível por vez via CSS), o documento
                tinha 2 <h1> idênticos. O <h1> de verdade agora é só o do
                AdSidebar (título original, sempre existiu); este aqui vira
                role="heading" aria-level={1} — leitor de tela ainda anuncia
                como título nível 1 quando é o visível (mobile), mas o HTML
                bruto só tem um <h1> literal. */}
            <div className="ad-mobile-summary">
              <div data-traduzir className="product-title" role="heading" aria-level={1} style={{ fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.2 }}>
                {adTitle}
              </div>
              <div className="product-price" style={{ marginTop: '0.5rem' }}>
                {ad.price !== null ? (
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--clr-primary, #16A34A)' }}>
                      {formatPrecoAnuncio(ad.price, ad.currency, lang)}
                    </span>
                    {unidadeDePreco(ad.price_unit_pt, ad.price_unit_es, lang) && (
                      <span style={{ color: 'var(--clr-text-muted)', fontWeight: 500 }}>
                        / {unidadeDePreco(ad.price_unit_pt, ad.price_unit_es, lang)}
                      </span>
                    )}
                  </div>
                ) : (
                  <span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--clr-text-muted)' }}>{tx.priceOnRequest}</span>
                )}
                {ad.negotiable && (
                  <span className="tag-negotiable" style={{ display: 'inline-block', marginTop: '0.5rem', background: '#dcfce7', color: '#166534', padding: '0.25rem 0.5rem', borderRadius: '0.5rem', fontSize: '0.75rem', fontWeight: 600 }}>
                    {tx.negotiable}
                  </span>
                )}
              </div>
              {[ad.city, ad.state, ad.country].filter(Boolean).length > 0 && (
                <div className="ad-location-line" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--clr-text-muted)', marginTop: '0.5rem' }}>
                  📍 {[ad.city, ad.state, ad.country].filter(Boolean).join(', ')}
                </div>
              )}
            </div>

            <FichaAnimal ficha={ad.ficha_animal} lang={lang} />

            {safeDescription && (
              <div className="details-section ad-details-section" style={{ border: '1px solid var(--clr-border)', boxShadow: 'none', marginTop: '1.5rem' }}>
                <h2 className="ad-details-title">{tx.sellerDescTitle}</h2>
                <div
                  className="desc-text text-gray-500 leading-relaxed"
                  data-traduzir
                  dangerouslySetInnerHTML={{ __html: safeDescription }}
                />
                {lang === 'es' && (ad.description_es
                  ? <p style={{ marginTop: '.75rem', fontSize: '.8rem', color: 'var(--clr-text-muted)' }}>Traducción automática del portugués.</p>
                  : ad.country === 'Brasil' && <TraduzirAnuncio urlEmPortugues={`${SITE_URL}/anuncio/${ad.slug}`} />)}
              </div>
            )}

            {tags && tags.length > 0 && (
              <div className="details-section ad-details-section" style={{ border: 'none', boxShadow: 'none', marginTop: '1.5rem' }}>
                <h2 className="ad-details-title">{tx.tagsTitle}</h2>
                <div className="product-tags ad-tags-container">
                  {tags.map((tag: string) => (
                    <span key={tag} className="product-tag ad-tag-item">{tag}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN */}
          <AdSidebar ad={adForSidebar} adTitle={adTitle} catName={catName} hasWhatsapp={hasWhatsapp} />

          {/* BUG CORRIGIDO (usuário validou ao vivo, print mobile): SimilarAds
              vivia dentro de ad-gallery-col, então no mobile (grid vira 1
              coluna, empilha na ordem do DOM) aparecia ANTES do título/preço/
              contato do próprio anúncio (que só vinha depois, dentro do
              AdSidebar). Extraído pra itens próprios do grid — no desktop o
              AdSidebar ganha grid-row:1/3 (globals.css) pra ocupar as 2
              linhas que esses itens formam, senão a altura da 1ª linha seria
              ditada só pelo AdSidebar e sobrava ~290px de vazio embaixo da
              galeria (visto ao vivo antes desse ajuste). */}
          <div className="ad-similar-col">
            {/* Suspense: SimilarAds faz até 4 queries em sequência e antes
                segurava o HTML da página inteira (galeria, preço, contato)
                esperando por elas. Agora o conteúdo principal chega
                primeiro e o carrossel entra em streaming logo depois. */}
            <Suspense fallback={<div className="skeleton" style={{ width: '100%', height: 280, borderRadius: '1rem' }} />}>
              <SimilarAds
                currentAdId={ad.id}
                categoryId={ad.category_id}
                city={preferredCity}
                state={preferredState}
              />
            </Suspense>
          </div>

          {/* BUG CORRIGIDO (achado ao vivo pelo usuário: o banner sticky
              dentro do AdSidebar — ver .sidebar-banner-fixed lá — também
              alterou o mobile, que não devia mudar; lá o banner sempre
              ficou ABAIXO de "Anúncios Similares". Esta cópia é exclusiva
              do mobile (.ad-banner-mobile-only oculta em >=993px), mesmo
              padrão já usado pra título/preço/local
              (.ad-mobile-summary vs .sidebar-title-price-location). */}
          <div className="ad-banner-mobile-only">
            <AdBanner position="anuncio_sidebar" />
          </div>
        </div>
      </div>

      {/* STICKY CTA MOBILE — some sozinho quando o painel real (AdSidebar)
          já está visível na tela, ver StickyMobileCta.tsx */}
      <StickyMobileCta
        price={ad.price}
        currency={ad.currency}
        lang={lang === 'es' ? 'es' : 'pt'}
        hasWhatsapp={hasWhatsapp}
        adId={ad.id}
        priceLabel={tx.priceLabel}
        priceOnRequest={tx.priceOnRequest}
        talkToSeller={tx.talkToSeller}
        sendMessageCta={tx.sendMessageCta}
      />
    </>
  );
}
