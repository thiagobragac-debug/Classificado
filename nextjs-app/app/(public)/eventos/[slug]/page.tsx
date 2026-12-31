import { exigirLeitura } from '@/lib/dados/exigir-leitura';
import { STORAGE_BASE } from '@/lib/anuncios/storage';
import { notFound, permanentRedirect } from 'next/navigation'
import { createAnonClient } from '@/lib/supabase-server'
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { ImagemComReserva as Image } from '@/components/ImagemComReserva'
import Link from 'next/link'
import { isSafeExternalUrl } from '@/lib/seguranca/sanitize'
import type { Metadata } from 'next'
import { imageUrl } from '@/lib/anuncios/storage'
import { t as _t } from '@/lib/constants'
import { eventoEncerrado, periodoIso, dataIso } from '@/lib/leiloes/event-date'
import { escapeJsonLd } from '@/lib/seguranca/json-ld'
import { organizadorJsonLd } from '@/lib/leiloes/organizador-json-ld'
import { getLocale } from '@/lib/idioma/locale-server'
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
// 2026-09-26): og:image/twitter:image viravam array VAZIO (sem imagem
// nenhuma) quando o evento não tem capa cadastrada — array vazio é
// truthy em JS, mas o Google trata image:[] como campo ausente/inválido,
// quebrando o card de compartilhamento no WhatsApp/Facebook/Twitter. A
// própria listagem /eventos já usa este mesmo fallback no JSON-LD (linha
// mais abaixo neste arquivo) — só faltava aplicar no Open Graph/Twitter.
const FALLBACK_IMG_ABSOLUTE = `${SITE_URL}/assets/hero_farm.webp`;

type Lang = 'pt' | 'es';

// Strings específicas desta página de detalhe — não existem no dicionário
// global I18N (lib/constants.ts), então seguem o mesmo padrão local já usado
// em components/ads/AdsSidebar.tsx em vez de poluir o dicionário compartilhado.
const TRANSLATIONS = {
  pt: {
    notFound: 'Evento não encontrado',
    eventOn: 'Evento em',
    breadcrumbDetails: 'Detalhes',
    eventInfo: 'Informações do Evento',
    date: 'Data:',
    location: 'Local:',
    online: 'Online',
    organization: 'Organização:',
    officialSite: 'Site oficial do evento →',
    ended: 'Evento encerrado',
  },
  es: {
    notFound: 'Evento no encontrado',
    eventOn: 'Evento el',
    breadcrumbDetails: 'Detalles',
    eventInfo: 'Información del Evento',
    date: 'Fecha:',
    location: 'Lugar:',
    online: 'Online',
    organization: 'Organización:',
    officialSite: 'Sitio oficial del evento →',
    ended: 'Evento finalizado',
  },
} as const;

// BUG DE I18N SOB ISR (mesmo padrão já corrigido em
// app/(public)/leiloes/[slug]/page.tsx, ver comentário lá): esta rota
// combinava generateStaticParams() com `revalidate`, o que faz o Next.js
// cachear o HTML (ISR) e servir o MESMO HTML pra todo mundo dentro da
// janela de revalidação, independente do idioma pedido — a leitura de
// getLocale() (generateMetadata e corpo de EventDetailPage) ficava presa no
// idioma de quem disparou a última regeneração. Os únicos registros que
// esta rota efetivamente renderiza são os de `eventos` (feiras) — registros
// de auction_events são redirecionados antes disso — mas têm exatamente a
// mesma exposição ao bug. Troca pra force-dynamic garante getLocale() lido
// a cada request, aceitando perder o ganho de prerender em troca de
// corretude de i18n. generateStaticParams() continua declarado abaixo, mas
// deixa de disparar prerender/ISR nesta config.
//
// BUG CORRIGIDO (teste de estresse final, 2026-09-02): soft-404 real
// (evento inexistente respondia HTTP 200) — não era o notFound() em si
// (chamado corretamente aqui e em generateMetadata), era um
// app/(public)/eventos/loading.tsx ancestral, que cria um Suspense boundary
// envolvendo TODA a árvore do segmento `eventos` (inclusive este `[slug]`).
// A resposta começa a streamar com 200 assim que o fallback do loading.tsx
// é montado; quando notFound() roda depois disso, dentro do Suspense, é
// tarde demais pra trocar o status HTTP já commitado — só o corpo muda.
// Reproduzido ao vivo (curl em rota irmã sem loading.tsx próprio, ex.
// /anuncio/[slug], devolve 404 normalmente; /eventos/[id] devolvia 200 com
// o esqueleto do loading.tsx congelado no lugar). O loading.tsx do
// segmento `eventos` foi removido por causa disso — perde o skeleton
// bonito na navegação pra /eventos, ganha status HTTP correto (mais
// importante pra SEO/indexação que a transição de loading).
export const dynamic = 'force-dynamic';

type FoundEvento = {
  kind: 'evento';
  slug: string;
  needsRedirect: boolean;
  title: string;
  date: string;
  cover: string | null;
  location?: string;
  organizer?: string;
  link?: string;
};
type FoundAuction = { kind: 'auction'; slug: string };
type FoundRecord = FoundAuction | FoundEvento;

// BUG CRÍTICO CORRIGIDO (teste completo do site, 2026-08-24): esta página só
// consultava auction_events — as 8 "feiras" reais vindas da tabela `eventos`
// (Expointer, Agrishow, ExpoZebu etc., listadas em /eventos junto com os
// leilões) sempre devolviam 404 ao clicar. Agora tenta auction_events
// primeiro e cai para `eventos` se não achar, igual à normalização já feita
// em app/(public)/eventos/page.tsx.
//
// DUPLICAÇÃO DE CONTEÚDO CORRIGIDA (achado de validação, 2026-08-29):
// /leiloes/[slug] já é a página completa de um leilão (lances, catálogo,
// vídeo ao vivo) — renderizar aqui um resumo do MESMO auction_event, numa
// URL diferente, é near-duplicate content pro Google. Esta função agora só
// confirma a EXISTÊNCIA do auction_event (kind: 'auction') — quem decide o
// que fazer com isso é generateMetadata/a página (redirect de vez pra
// /leiloes/{slug}, sem renderizar resumo nenhum). Só um registro de
// `eventos` de verdade retorna os dados completos (kind: 'evento') pra
// render abaixo.
//
// MIGRAÇÃO UUID→SLUG (achado ao vivo via workflow de auditoria de SEO,
// 2026-09-26): /eventos agora tem slug próprio (migration 20260926100000),
// igual a ads/profiles/auction_events desde 2026-08-30. proxy.ts já
// redireciona (308 real, ver EVENTO_AUCTION_REGEX) um id cru de auction_events
// OU de eventos pra sua URL de slug ANTES de chegar aqui — o fallback por id
// abaixo é defesa em profundidade (mesmo padrão já usado pro caso de
// auction_events), não o caminho principal.
async function findEvent(slugParam: string, lang: Lang): Promise<FoundRecord | null> {
  const sb = createAnonClient(0);
  const isUuid = UUID_REGEX.test(slugParam);
  const matchColumn = isUuid ? 'id' : 'slug';

  const { data: auction, error: leilaoErr } = await sb
    .from('auction_events')
    .select('slug')
    .eq(matchColumn, slugParam)
    .neq('status', 'draft')
    .maybeSingle();

  exigirLeitura('auction_events', leilaoErr);
  if (auction) {
    return { kind: 'auction', slug: auction.slug };
  }

  const { data: evento, error: eventoErr } = await sb
    .from('eventos')
    .select('id, slug, title, title_es, date, image, location_str, location_str_es, organizer, organizer_es, link')
    .eq(matchColumn, slugParam)
    .maybeSingle();

  exigirLeitura('eventos', eventoErr);
  if (evento) {
    const title = lang === 'es' && evento.title_es ? evento.title_es : evento.title;
    const location = lang === 'es' && evento.location_str_es ? evento.location_str_es : evento.location_str;
    const organizer = lang === 'es' && evento.organizer_es ? evento.organizer_es : evento.organizer;
    return {
      kind: 'evento',
      slug: evento.slug,
      // Só true quando o param recebido era o id cru (fallback de defesa em
      // profundidade) — o caso normal (proxy.ts já resolveu, ou o visitante
      // veio de um link com o slug certo) nunca precisa redirecionar de novo.
      needsRedirect: isUuid,
      title,
      date: evento.date,
      cover: evento.image,
      location,
      organizer,
      link: evento.link,
    };
  }

  return null;
}

// eventos.date é texto livre ("30 ago - 7 set 2026"), não ISO — só formatar
// como data quando for de fato parseável (auction_events.date, ISO).
function formatEventDate(date: string, lang: Lang): string {
  const parsed = new Date(dataIso(date));
  // BUG CORRIGIDO (mesmo achado de fuso do leilão/EventCard, 2026-09-25).
  return isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: slugParam } = await params;
  const lang = await getLocale();
  const tt = TRANSLATIONS[lang];

  const data = await findEvent(slugParam, lang);
  // BUG CRÍTICO CORRIGIDO (achado de validação, 2026-08-29): pra um
  // parâmetro formalmente válido mas inexistente, esta função só devolvia
  // um Metadata com título "não encontrado" — nunca chamava notFound().
  // generateMetadata roda ANTES do corpo da página começar a streamar
  // (esta rota herda o Suspense de app/(public)/eventos/loading.tsx), então
  // a página inteira respondia HTTP 200 pra um evento que não existe
  // (soft-404, confirmado ao vivo com curl). Mesmo padrão já corrigido em
  // anuncio/[slug]/page.tsx.
  if (!data) notFound();

  // DUPLICAÇÃO DE CONTEÚDO CORRIGIDA — ver comentário de findEvent() acima.
  // redirect() aqui (e não só no corpo da página) é necessário pelo mesmo
  // motivo do notFound() acima: por causa do loading.tsx herdado, um
  // redirect() chamado só no corpo chegaria tarde demais pra virar um
  // redirect HTTP de verdade (a resposta já teria começado a streamar como
  // 200) — viraria só uma <meta> de redirect client-side. Permanent (308)
  // porque a duplicidade é estrutural: este id SEMPRE vai pertencer a
  // /leiloes, nunca a uma página de evento própria.
  if (data.kind === 'auction') permanentRedirect(localizedPath(`/leiloes/${data.slug}`, lang));
  // MIGRAÇÃO UUID→SLUG: mesma defesa em profundidade do caso acima — em
  // condições normais proxy.ts já redirecionou antes de chegar aqui.
  if (data.needsRedirect) permanentRedirect(localizedPath(`/eventos/${data.slug}`, lang));

  const coverUrl = data.cover
    ? data.cover.startsWith('http')
      ? data.cover
      : `${STORAGE_BASE}${data.cover}`
    : undefined;

  const description = `${tt.eventOn} ${formatEventDate(data.date, lang)}`;
  const path = `/eventos/${data.slug}`;
  const canonicalUrl = `${SITE_URL}${localizedPath(path, lang)}`;

  return {
    title: data.title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, path),
    },
    openGraph: {
      title: data.title,
      description,
      url: canonicalUrl,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      images: coverUrl
        ? [{ url: coverUrl, width: 1200, height: 630, alt: data.title }]
        : [{ url: FALLBACK_IMG_ABSOLUTE, width: 1200, height: 630, alt: data.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: data.title,
      description,
      images: [coverUrl || FALLBACK_IMG_ABSOLUTE],
    },
  };
}

// Pré-renderizar os próximos eventos no build (auction_events + eventos —
// mesma correção do achado: metade dos eventos reais vem da tabela eventos).
export async function generateStaticParams() {
  try {
    const sb = createAnonClient();
    const [{ data: auctions }, { data: eventos }] = await Promise.all([
      sb.from('auction_events').select('slug').neq('status', 'draft').gte('date', new Date().toISOString()).order('date', { ascending: true }).limit(50),
      sb.from('eventos').select('slug').limit(50),
    ]);

    return [...(auctions || []), ...(eventos || [])].map(ev => ({ slug: ev.slug }));
  } catch {
    return [];
  }
}

export default async function EventDetailPage({
  params
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug: slugParam } = await params
  const lang = await getLocale()
  const tt = TRANSLATIONS[lang]

  const found = await findEvent(slugParam, lang)

  if (!found) {
    notFound()
  }

  // DUPLICAÇÃO DE CONTEÚDO CORRIGIDA — ver comentário de findEvent() e
  // generateMetadata() acima. Mantido aqui também (defesa em profundidade):
  // generateMetadata já redireciona antes do streaming começar em condições
  // normais, mas se algum dia rodar sem esse Suspense herdado, o corpo
  // continua correto por si só.
  if (found.kind === 'auction') {
    permanentRedirect(localizedPath(`/leiloes/${found.slug}`, lang))
  }
  if (found.needsRedirect) {
    permanentRedirect(localizedPath(`/eventos/${found.slug}`, lang))
  }

  const event = found

  // JSON-LD Event — mesmo padrão @graph já usado em /eventos (listagem),
  // adaptado pra um item só. isOnline usa a MESMA regra da listagem
  // (app/(public)/eventos/page.tsx): sem location_str cadastrado, ou
  // contendo "online", trata como evento online — nunca inventa um Place
  // que não existe no banco.
  const isOnline = !event.location || event.location.toLowerCase().includes('online');
  const periodo = periodoIso(event.date);
  // BUG CORRIGIDO (auditoria de SEO): breadcrumb visual real já existe
  // (Início > Eventos > Detalhes, ver <nav className="breadcrumb"> abaixo)
  // mas nunca tinha o schema.org BreadcrumbList correspondente — mesmo
  // padrão já usado em anuncio/[slug]/page.tsx e categoria/[slug]/page.tsx.
  const eventoUrl = `${SITE_URL}${localizedPath(`/eventos/${event.slug}`, lang)}`;
  const breadcrumbJsonLd = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: _t('nav_home', lang), item: `${SITE_URL}${localizedPath('/', lang)}` },
      { '@type': 'ListItem', position: 2, name: _t('events_title', lang), item: `${SITE_URL}${localizedPath('/eventos', lang)}` },
      { '@type': 'ListItem', position: 3, name: event.title, item: eventoUrl },
    ],
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Event',
        name: event.title,
        // Sem data reconhecível, melhor omitir do que inventar "hoje".
        ...(periodo ? { startDate: periodo.inicio, endDate: periodo.fim } : {}),
        url: eventoUrl,
        eventAttendanceMode: isOnline
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
        eventStatus: 'https://schema.org/EventScheduled',
        location: isOnline
          ? { '@type': 'VirtualLocation', url: eventoUrl }
          : {
              '@type': 'Place',
              name: event.location || (lang === 'es' ? 'Ubicación del Evento' : 'Local do Evento'),
              address: {
                '@type': 'PostalAddress',
                addressLocality: event.location || 'Brasil',
                addressCountry: 'BR',
              },
            },
        description: event.title,
        image: event.cover
          ? event.cover.startsWith('http')
            ? event.cover
            : `${STORAGE_BASE}${event.cover}`
          : FALLBACK_IMG_ABSOLUTE,
        organizer: organizadorJsonLd(event.organizer, event.link)
          ?? { '@type': 'Organization', name: 'Tauze Class', url: SITE_URL },
      },
      breadcrumbJsonLd,
    ],
  };

  return (
    <div style={{ marginTop: 'var(--header-h)', flex: 1, paddingBottom: '4rem' }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLd) }}
      />
      <div className="list-hero">
        <div className="container">
          <div className="list-hero-inner">
            <div>
              <nav aria-label={lang === 'es' ? 'Navegación' : 'Navegação'} className="breadcrumb">
                <Link href="/">{_t('nav_home', lang)}</Link>
                <span aria-hidden="true">›</span>
                <Link href="/eventos">{_t('events_title', lang)}</Link>
                <span aria-hidden="true">›</span>
                <span aria-current="page">{tt.breadcrumbDetails}</span>
              </nav>
              <h1 className="list-hero-title">{event.title}</h1>
              {eventoEncerrado(event.date) && (
                <span style={{ display: 'inline-block', background: '#fff', color: '#334155', padding: '0.25rem 0.75rem', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 700, marginTop: '0.75rem' }}>
                  {tt.ended}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="container" style={{ paddingTop: 'var(--sp-6)' }}>
        {event.cover && (
          <div style={{ position: 'relative', width: '100%', height: '400px', backgroundColor: '#f1f5f9', borderRadius: '1rem', overflow: 'hidden', marginBottom: '2rem' }}>
            {/* BUG CORRIGIDO (achado ao vivo: consumo de Image Optimization do
                Vercel bateu no limite do plano, tirando o site do ar) — sem
                `sizes`, fill pede a maior variante disponível "por segurança".
                Esta imagem ocupa 100% do .container (max-width:1280px,
                globals.css), sem divisão de coluna. */}
            <Image
              src={imageUrl(event.cover)}
              alt={event.title}
              fill
              sizes="(max-width: 1280px) 100vw, 1280px"
              style={{ objectFit: 'cover' }}
              priority
            />
          </div>
        )}

        <div style={{ background: 'var(--clr-surface)', padding: '2rem', borderRadius: '1rem', border: '1px solid var(--clr-border)' }}>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1rem' }}>{tt.eventInfo}</h2>
          <p style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
            <strong>{tt.date}</strong> {formatEventDate(event.date, lang)}
          </p>
          <p style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: event.organizer || event.link ? '0.5rem' : '1.5rem' }}>
            <strong>{tt.location}</strong> {event.location || tt.online}
          </p>
          {event.organizer && (
            <p style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <strong>{tt.organization}</strong> {event.organizer}
            </p>
          )}
          {event.link && (
            <p style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {/* BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): href
                  sem validação de protocolo — sem UI de admin pra este campo
                  hoje, mas fecha a lacuna por defesa em profundidade, mesmo
                  padrão de components/Header.tsx::sanitizeLogoUrl. */}
              <a href={isSafeExternalUrl(event.link) ? event.link : '#'} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--clr-primary)' }}>
                {tt.officialSite}
              </a>
            </p>
          )}
          {/* BUG CORRIGIDO (achado de usabilidade): existia aqui uma seção
              "Descrição" que sempre mostrava o mesmo texto fixo de
              "nenhuma descrição disponível" — nenhuma query desta página
              mapeia (nem existe) uma coluna description em `eventos`
              (confirmado direto no banco), então a seção nunca teve
              conteúdo real pra nenhum evento. Removida em vez de manter um
              preenchimento fixo que nunca varia; se uma coluna real for
              adicionada no futuro, a seção volta a fazer sentido. */}
        </div>
      </div>
    </div>
  )
}
