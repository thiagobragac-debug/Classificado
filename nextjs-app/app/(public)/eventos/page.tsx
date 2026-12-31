import { STORAGE_BASE } from '@/lib/anuncios/storage';
import React from 'react'
import type { Metadata } from 'next'
import { createAnonClient } from '@/lib/supabase-server'
import { t as _t } from '@/lib/constants'
import { compararAgenda, periodoIso, eventoEncerrado } from '@/lib/leiloes/event-date'
import { escapeJsonLd } from '@/lib/seguranca/json-ld'
import { organizadorJsonLd } from '@/lib/leiloes/organizador-json-ld'
import EventCard, { AuctionEvent } from './EventCard'
import EventSearch from './EventSearch'
import Link from 'next/link'
import { getLocale } from '@/lib/idioma/locale-server'
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale'


// Achado do teste completo do site (2026-08-24) sobre "loading.tsx duplicado
// no DOM" foi investigado e descartado: é o marcador de streaming SSR do
// React (<!--$?--> + <template id="B:0">) aparecendo normalmente no HTML
// cru (curl, sem JS) — o navegador real resolve e remove o fallback na
// hidratação (confirmado ao vivo: exatamente 2 <main>, sem skeleton, depois
// de navegar de verdade). O agente de teste capturou isso numa aba que não
// estava sendo composta visualmente (document.hidden=true), mesma classe de
// falso alarme já documentada nesta sessão para outras leituras de DOM.
export const revalidate = 3600; // ISR — página de eventos raramente muda

// BUG CORRIGIDO (auditoria de i18n, 2026-08-27): metadata estática nunca lia
// tc_lang — título da aba e meta description/OG/Twitter ficavam sempre em
// português mesmo com ES selecionado. Mesmo padrão de generateMetadata já
// usado em app/(public)/eventos/[id]/page.tsx.
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale();

  const META = {
    pt: {
      title: 'Agenda de Eventos',
      description: 'Encontre feiras, exposições e congressos do Agronegócio no Mercosul. Agenda completa de eventos rurais no Brasil, Argentina, Paraguai e Uruguai.',
      ogTitle: 'Agenda de Eventos | Tauze Class',
      ogDescription: 'Encontre feiras, exposições e congressos do Agronegócio no Mercosul.',
      ogAlt: 'Agenda de Eventos Agro | Tauze Class',
    },
    es: {
      title: 'Agenda de Eventos',
      description: 'Encuentra ferias, exposiciones y congresos del Agronegocio en el Mercosur. Agenda completa de eventos rurales en Brasil, Argentina, Paraguay y Uruguay.',
      ogTitle: 'Agenda de Eventos | Tauze Class',
      ogDescription: 'Encuentra ferias, exposiciones y congresos del Agronegocio en el Mercosur.',
      ogAlt: 'Agenda de Eventos Agro | Tauze Class',
    },
  }[lang];

  return {
    title: META.title,
    description: META.description,
    // Canonical fixo intencional: a página aceita busca via searchParams.q
    // (ver EventosPage logo abaixo) que filtra a lista de eventos exibida,
    // mas o title/description gerados aqui não variam com o termo buscado
    // (permanecem os mesmos independente da query). Não há conteúdo
    // distinto por parâmetro que justifique um canonical dinâmico; pelo
    // contrário, apontar toda variação de busca para a URL base /eventos
    // evita fragmentar o SEO entre inúmeras combinações de query (duplicate
    // content / index bloat).
    alternates: {
      canonical: `${SITE_URL}${localizedPath('/eventos', lang)}`,
      languages: buildHreflangAlternates(SITE_URL, '/eventos'),
    },
    openGraph: {
      title: META.ogTitle,
      description: META.ogDescription,
      url: `${SITE_URL}${localizedPath('/eventos', lang)}`,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      // BUG CORRIGIDO (auditoria de SEO): og-home.jpg nunca existiu em
      // public/assets/ — og:image quebrado (404) em toda a página de
      // eventos. Mesmo fallback comprovadamente existente já usado em
      // listagem/page.tsx e anuncio/[slug]/page.tsx.
      images: [{ url: `${SITE_URL}/assets/hero_farm.webp`, width: 1200, height: 630, alt: META.ogAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: META.ogTitle,
      description: META.ogDescription,
      images: [`${SITE_URL}/assets/hero_farm.webp`],
    },
  };
}

interface LinhaLeilao {
  id: string
  slug: string
  title: string
  title_es?: string | null
  date: string
  cover?: string
  status?: string
  organizer?: string | null
  organizer_site?: string | null
  organizer_contact?: string | null
}

interface LinhaEvento {
  id: string
  slug: string
  title: string
  title_es?: string | null
  date: string
  image?: string
  location_str?: string
  location_str_es?: string | null
  organizer?: string | null
  organizer_es?: string | null
  link?: string | null
}

export default async function EventosPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  // BUG CORRIGIDO (teste completo do site, 2026-08-24): página inteira
  // ficava fixa em português mesmo com ES selecionado no header — o
  // componente nunca lia o cookie de idioma nem chamava t().
  const lang = await getLocale()
  const t = (key: string) => _t(key, lang)

  const query = await searchParams
  // Sanitizar e limitar comprimento da query de busca
  const rawSearch = typeof query?.q === 'string' ? query.q : ''
  const searchQuery = rawSearch.trim().slice(0, 100) // máximo 100 chars

  const sb = createAnonClient(60);

  let events: AuctionEvent[] = []
  let proximos: AuctionEvent[] = []
  let realizados: AuctionEvent[] = []
  // Usado tanto na ordenação (dentro do try) quanto no JSON-LD (fora dele) —
  // hoisted pra fora do try/catch pra ficar acessível nos dois lugares.
  const now = Date.now();
  // BUG CORRIGIDO (varredura cruzada de cenários): o catch abaixo só fazia
  // console.error e deixava `events` vazio — uma falha real de fetch
  // (rede, RLS) renderizava a MESMA UI de "nenhum evento encontrado",
  // indistinguível de genuinamente não ter eventos cadastrados.
  let loadError = false;
  // Sem ordem, o corte tirava itens ao acaso. Corta os mais antigos.
  const TETO_AGENDA = 300;

  try {
    // Selecionar as colunas necessárias para renderização correta
    // BUG CORRIGIDO (varredura cruzada de cenários): não selecionava
    // title_es — ao contrário de `eventos` (já corrigido antes), o título
    // de um leilão continuava sempre em português na listagem mesmo com
    // ES selecionado.
    let qAuctions = sb.from('auction_events')
      .select('id, slug, title, title_es, date, cover, status, organizer, organizer_contact, organizer_site')
      .neq('status', 'draft')
      .order('date', { ascending: false })
      .limit(TETO_AGENDA)

    const eventosFields = 'id, slug, title, title_es, date, image, location_str, location_str_es, organizer, organizer_es, link'

    if (searchQuery) {
      qAuctions = qAuctions.ilike('title', `%${searchQuery}%`)
    }

    // Busca também por title_es dos leilões — mesma técnica das queries
    // paralelas de `eventos` logo abaixo (não dá pra ramificar qAuctions
    // com um .or(), então é uma query independente, mesclada por id).
    const qAuctionsPorTituloEs = searchQuery
      ? sb.from('auction_events').select('id, slug, title, title_es, date, cover, status, organizer, organizer_contact, organizer_site').neq('status', 'draft').ilike('title_es', `%${searchQuery}%`).order('date', { ascending: false }).limit(TETO_AGENDA)
      : null

    // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): a
    // primeira tentativa desta correção usava .or() com o termo sanitizado
    // (vírgulas/parênteses trocados por espaço) pra não quebrar a sintaxe do
    // filtro — mas isso quebrou o próprio caso que motivou a correção: o
    // botão de GPS gera "Cidade, UF" (com vírgula), e sanitizar o termo
    // fazia ele nunca mais bater como substring contra location_str, que no
    // banco SEMPRE tem a vírgula (ex.: "Cascavel, PR"). Buscar por GPS numa
    // cidade com eventos reais lá voltava "Nenhum evento encontrado" —
    // reproduzido ao vivo. Corrigido: duas queries SEPARADAS (título e
    // location_str), cada uma com o termo ORIGINAL sem nenhuma sanitização
    // (o valor vai como parâmetro do PostgREST, não embutido numa string de
    // filtro — não precisa escapar vírgula/parênteses), mescladas e
    // deduplicadas por id em memória. Leilões (auction_events) não têm
    // coluna de localização, continuam só por título.
    // BUG CORRIGIDO (retomada da verificação independente, 2ª rodada de
    // revisão adversarial): esta busca nunca olhava pra title_es/
    // location_str_es — um visitante em espanhol via título em português na
    // listagem (a página de detalhe já localizava corretamente) e buscar
    // pelo termo traduzido pro espanhol voltava "Nenhum evento encontrado"
    // mesmo com o evento existindo. Mesma técnica já usada acima pra
    // title/location_str: uma query .ilike() separada por coluna, sem
    // sanitizar o termo, mescladas e deduplicadas por id.
    const qEventosPorTitulo = searchQuery
      ? sb.from('eventos').select(eventosFields).ilike('title', `%${searchQuery}%`).order('created_at', { ascending: false }).limit(TETO_AGENDA)
      : sb.from('eventos').select(eventosFields).order('created_at', { ascending: false }).limit(TETO_AGENDA)
    const qEventosPorTituloEs = searchQuery
      ? sb.from('eventos').select(eventosFields).ilike('title_es', `%${searchQuery}%`).order('created_at', { ascending: false }).limit(TETO_AGENDA)
      : null
    const qEventosPorLocal = searchQuery
      ? sb.from('eventos').select(eventosFields).ilike('location_str', `%${searchQuery}%`).order('created_at', { ascending: false }).limit(TETO_AGENDA)
      : null
    const qEventosPorLocalEs = searchQuery
      ? sb.from('eventos').select(eventosFields).ilike('location_str_es', `%${searchQuery}%`).order('created_at', { ascending: false }).limit(TETO_AGENDA)
      : null

    const [resAuctions, resAuctionsPorTituloEs, resEventosPorTitulo, resEventosPorTituloEs, resEventosPorLocal, resEventosPorLocalEs] = await Promise.all([
      qAuctions,
      qAuctionsPorTituloEs ?? Promise.resolve({ data: [], error: null }),
      qEventosPorTitulo,
      qEventosPorTituloEs ?? Promise.resolve({ data: [], error: null }),
      qEventosPorLocal ?? Promise.resolve({ data: [], error: null }),
      qEventosPorLocalEs ?? Promise.resolve({ data: [], error: null }),
    ])

    if (resAuctions.error) throw resAuctions.error
    if (resAuctionsPorTituloEs.error) throw resAuctionsPorTituloEs.error
    if (resEventosPorTitulo.error) throw resEventosPorTitulo.error
    if (resEventosPorTituloEs.error) throw resEventosPorTituloEs.error
    if (resEventosPorLocal.error) throw resEventosPorLocal.error
    if (resEventosPorLocalEs.error) throw resEventosPorLocalEs.error

    const auctionsVistos = new Set<string>()
    const auctionsMesclados: LinhaLeilao[] = []
    for (const a of [...(resAuctions.data || []), ...(resAuctionsPorTituloEs.data || [])]) {
      if (!auctionsVistos.has(a.id)) {
        auctionsVistos.add(a.id)
        auctionsMesclados.push(a)
      }
    }
    const resAuctionsMerged = { data: auctionsMesclados }

    const eventosVistos = new Set<string>()
    const eventosMesclados: LinhaEvento[] = []
    for (const e of [
      ...(resEventosPorTitulo.data || []),
      ...(resEventosPorTituloEs.data || []),
      ...(resEventosPorLocal.data || []),
      ...(resEventosPorLocalEs.data || []),
    ]) {
      if (!eventosVistos.has(e.id)) {
        eventosVistos.add(e.id)
        eventosMesclados.push(e)
      }
    }
    const resEventos = { data: eventosMesclados, error: null }

    const normalizedAuctions = (resAuctionsMerged.data || []).map(a => ({
      id: a.id,
      slug: a.slug,
      kind: 'auction' as const,
      title: lang === 'es' && a.title_es ? a.title_es : a.title,
      date: a.date,
      cover: a.cover,
      status: a.status,
      location: undefined,
      organizer: a.organizer,
      organizerSite: a.organizer_site || a.organizer_contact
    }));

    const normalizedEventos = (resEventos.data || []).map(e => ({
      id: e.id,
      slug: e.slug,
      kind: 'evento' as const,
      title: lang === 'es' && e.title_es ? e.title_es : e.title,
      date: e.date,
      cover: e.image,
      location: lang === 'es' && e.location_str_es ? e.location_str_es : e.location_str,
      organizer: lang === 'es' && e.organizer_es ? e.organizer_es : e.organizer,
      organizerSite: e.link
    }));

    events = [...normalizedAuctions, ...normalizedEventos];

    // BUG CORRIGIDO (teste completo do site, 2026-08-24): ordenação puramente
    // ascendente por data colocava um leilão encerrado com data já passada
    // (ex: fechado há 2 semanas) na FRENTE de eventos futuros reais em
    // "Grandes Destaques Nacionais", só porque uma data passada é
    // numericamente "menor" que uma futura. Eventos já ocorridos (data válida
    // e no passado) agora vão para o final da lista, sem deixar de aparecer.

    // BUG CORRIGIDO (reteste do site, 2026-08-25): a correção acima só
    // funcionava pra auction_events (data ISO) — o byDate/isPast originais
    // caíam direto no fallback "now+1dia" pra qualquer data da tabela
    // `eventos`, porque é texto livre em português (ex: "28 de Abril a 06
    // de Maio", "2 - 6 fev 2026") que `new Date(...)` não consegue
    // parsear. Resultado: toda "feira" ficava sempre no bucket "upcoming"
    // com o mesmo valor de fallback, mantendo a ordem de inserção em vez
    // da ordem real por data — feiras já passadas continuavam aparecendo
    // antes de eventos futuros de verdade. parseEventDate tenta ISO
    // primeiro; se falhar, extrai o primeiro dia+mês do texto livre (mesmo
    // padrão de regex já usado em EventCard.tsx pra exibição) e assume o
    // ano corrente, com heurística de virada de ano pra meses "passados"
    // que na verdade são do ano seguinte.
    const byDate = (a: AuctionEvent, b: AuctionEvent) => compararAgenda(a, b, now);
    const isPast = (ev: AuctionEvent) => eventoEncerrado(ev.date, now, ev.status);
    const upcoming = events.filter(e => !isPast(e)).sort(byDate);
    const past = events.filter(isPast).sort(byDate);
    // Já realizados: do mais recente para o mais antigo, em seção própria.
    proximos = upcoming;
    realizados = past.reverse();
    events = [...proximos, ...realizados];

  } catch (err) {
    console.error('Erro ao carregar eventos:', err)
    loadError = true;
  }

  const ORGANIZER = {
    '@type': 'Organization',
    name: 'Tauze Class',
    url: SITE_URL,
  } as const;

  const jsonLdGraph = {
    '@context': 'https://schema.org',
    '@graph': events.map(ev => {
      const periodo = periodoIso(ev.date, now);

      const isOnline = !ev.location || ev.location.toLowerCase().includes('online');
      // MIGRAÇÃO UUID→SLUG (auditoria de SEO, 2026-09-26): mesmo branch por
      // kind já usado no <Link> de EventCard.tsx — leilão sempre aponta pra
      // /leiloes/{slug} (URL canônica de verdade), nunca pra /eventos/{id}.
      const evUrl = `${SITE_URL}${localizedPath(ev.kind === 'auction' ? `/leiloes/${ev.slug}` : `/eventos/${ev.slug}`, lang)}`;
      return {
        '@type': 'Event',
        name: ev.title,
        ...(periodo ? { startDate: periodo.inicio, endDate: periodo.fim } : {}),
        url: evUrl,
        eventAttendanceMode: isOnline
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
        eventStatus: 'https://schema.org/EventScheduled',
        location: isOnline
          ? { '@type': 'VirtualLocation', url: evUrl }
          : {
              '@type': 'Place',
              name: ev.location || (lang === 'es' ? 'Ubicación del Evento' : 'Local do Evento'),
              address: {
                '@type': 'PostalAddress',
                addressLocality: ev.location || 'Brasil',
                addressCountry: 'BR',
              },
            },
        description: ev.description || ev.title,
        image: ev.cover
          ? ev.cover.startsWith('http')
            ? ev.cover
            : `${STORAGE_BASE}${ev.cover}`
          : `${SITE_URL}/assets/hero_farm.webp`,
        // Leilão sem leiloeira informada fica sem organizador: o Tauze Class
        // divulga, não organiza (mesma regra de /leiloes).
        organizer: organizadorJsonLd(ev.organizer, ev.organizerSite) ?? (ev.kind === 'evento' ? ORGANIZER : undefined),
      };
    }),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLdGraph) }}
      />
      <div className="flex-1 pb-16" style={{ marginTop: 'var(--header-h)', background: 'var(--clr-bg-alt)' }}>
        <div className="list-hero list-hero--foto">
          <div className="container">
            <div className="list-hero-inner">
              <div>
                <nav aria-label={lang === 'es' ? 'Navegación' : 'Navegação'} className="breadcrumb">
                  <Link href="/">{t('nav_home')}</Link>
                  <span aria-hidden="true">›</span>
                  <span aria-current="page">{t('events_title')}</span>
                </nav>
                <h1 className="list-hero-title">{t('events_title')}</h1>
                <p className="list-hero-count">{t('events_subtitle')}</p>
              </div>

              <EventSearch lang={lang} />
            </div>
          </div>
        </div>

        <div className="container" style={{ paddingTop: 'var(--sp-6)', paddingBottom: 'var(--sp-16, 4rem)' }}>
          <div className="events-section">
            <h2 className="section-title">{t('events_highlights')}</h2>

            {loadError ? (
              <div className="text-center py-12">
                <p className="text-gray-500 mb-4">{t('events_load_error')}</p>
              </div>
            ) : events.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-500 mb-4">
                  {t('events_empty')}{searchQuery ? ` ${t('events_empty_for')} "${searchQuery}"` : ''}.
                </p>
                {searchQuery && (
                  <Link href="/eventos" className="text-green-600 hover:underline font-medium">
                    {t('events_clear_search')}
                  </Link>
                )}
              </div>
            ) : (
              <>
                {proximos.length > 0 ? (
                  <div className="events-grid">
                    {proximos.map((ev) => <EventCard key={ev.id} ev={ev} lang={lang} />)}
                  </div>
                ) : (
                  <p style={{ color: 'var(--clr-text-muted)', margin: '1rem 0 2rem' }}>{t('events_none_upcoming')}</p>
                )}
                {realizados.length > 0 && (
                  <>
                    <h2 className="section-title" style={{ marginTop: '2.5rem' }}>{t('events_past')}</h2>
                    <div className="events-grid">
                      {realizados.map((ev) => <EventCard key={ev.id} ev={ev} lang={lang} encerrado />)}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
