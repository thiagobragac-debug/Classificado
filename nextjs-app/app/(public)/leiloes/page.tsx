import { fimDoLeilao } from '@/lib/leiloes/termino';
import { STORAGE_BASE } from '@/lib/anuncios/storage';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import AuctionsBrowser from '@/components/auctions/AuctionsBrowser';
import type { AuctionEvent } from '@/components/auctions/AuctionsBrowser';
import { AdBanner } from '@/components/AdBanner';
import { createAnonClient } from '@/lib/supabase-server';
import { escapeJsonLd } from '@/lib/seguranca/json-ld';
import { organizadorJsonLd } from '@/lib/leiloes/organizador-json-ld';
import { getLocale } from '@/lib/idioma/locale-server';
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale';


// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): metadata era um objeto
// estático sempre em português — o <title>/description da aba nunca mudava
// com o idioma selecionado. generateMetadata lendo o cookie tc_lang segue o
// mesmo padrão já usado em app/(public)/layout.tsx e app/(public)/eventos/page.tsx.
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale();

  const title = lang === 'es' ? 'Remates Virtuales' : 'Leilões Virtuais';
  const description = lang === 'es'
    ? 'Seguí los próximos remates virtuales de animales, máquinas e inmuebles rurales. Consultá fechas, lotes y catálogos.'
    : 'Acompanhe os próximos leilões virtuais de animais, máquinas e imóveis rurais. Veja datas, lotes e catálogos.';
  const ogTitle = lang === 'es' ? 'Remates Virtuales | Tauze Class' : 'Leilões Virtuais | Tauze Class';
  const ogDescription = lang === 'es'
    ? 'Seguí los próximos remates virtuales de animales, máquinas e inmuebles rurales en el Mercosur.'
    : 'Acompanhe os próximos leilões virtuais de animais, máquinas e imóveis rurais no Mercosul.';
  const ogAlt = lang === 'es' ? 'Remates Agro | Tauze Class' : 'Leilões Agro | Tauze Class';

  // Canonical fixo intencional (por locale): a página aceita filtros via
  // searchParams (status, q, month — ver fetchAuctions logo abaixo) que
  // mudam os resultados listados, mas o title/description gerados aqui não
  // variam por filtro. Não há conteúdo distinto por parâmetro que
  // justifique um canonical dinâmico; pelo contrário, apontar toda
  // variação de filtro para a URL base do locale ativo evita fragmentar o
  // SEO da página entre inúmeras combinações de query (duplicate content /
  // index bloat). BUG CRÍTICO CORRIGIDO (migração de SEO): antes o
  // canonical/OG url era sempre a URL em PT mesmo quando lang === 'es' —
  // /es/leiloes agora é uma URL real e distinta (rewrite em proxy.ts).
  const path = '/leiloes';
  const canonicalUrl = `${SITE_URL}${localizedPath(path, lang)}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, path),
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: canonicalUrl,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      // BUG CORRIGIDO (auditoria de SEO): og-home.jpg nunca existiu em
      // public/assets/ — og:image quebrado (404) em toda a página de
      // leilões. Mesmo fallback comprovadamente existente já usado em
      // listagem/page.tsx e anuncio/[slug]/page.tsx.
      images: [{ url: `${SITE_URL}/assets/hero_farm.webp`, width: 1200, height: 630, alt: ogAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: ogDescription,
      images: [`${SITE_URL}/assets/hero_farm.webp`],
    },
  };
}

export const revalidate = 60; // ISR 1 minuto

// BUG CORRIGIDO (varredura cruzada de cenários): factoriza os filtros
// compartilhados (status/mês/ordenação) pra poderem ser reaplicados em
// queries independentes — necessário pra buscar por title E title_es sem
// duplicar a lógica de status/mês em cada uma.
type TabelaLeiloes = ReturnType<ReturnType<typeof createAnonClient>['from']>;
type SelecaoLeiloes = (tabela: TabelaLeiloes) => ReturnType<typeof tabela.select<'*'>>;
type ConsultaLeiloes = ReturnType<SelecaoLeiloes>;

interface LinhaLeilao extends AuctionEvent {
  ends_at?: string | null;
  organizer?: string | null;
  organizer_site?: string | null;
  organizer_contact?: string | null;
  // Não vêm no select; o JSON-LD os consulta mesmo assim.
  location?: string;
  description?: string;
}

function applySharedFilters(query: ConsultaLeiloes, status: string, month: string | undefined) {
  // BUG CORRIGIDO (achado desde a 1ª rodada do teste completo, 2026-08-24,
  // só agora corrigido): o valor real de status para leilão encerrado é
  // 'closed' (confirmado contra admin/leiloes/page.tsx e o resto do
  // sistema) — 'finished' nunca existiu em nenhum auction_event real, então
  // "Encerrados"/"Todos os status" nunca retornavam os leilões encerrados
  // de verdade.
  if (status === 'active') {
    query = query.in('status', ['live', 'scheduled']);
  } else if (status === 'closed') {
    query = query.in('status', ['closed']);
  } else if (status === 'cancelled') {
    query = query.in('status', ['cancelled']);
  } else if (status === 'todos') {
    query = query.in('status', ['live', 'scheduled', 'closed', 'cancelled']);
  } else {
    // Default fallback
    query = query.in('status', ['live', 'scheduled']);
  }

  if (month) {
    const parts = month.split('-');
    // Validar partes antes de usar como Date (evitar Date injection)
    if (parts.length >= 3 && parts.every((p: string) => /^\d+$/.test(p))) {
      // YYYY-MM-DD (Filtrar leilões a partir desta data)
      const startOfDay = new Date(
        parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2])
      ).toISOString();
      query = query.gte('date', startOfDay);
    } else if (parts.length === 2 && parts.every((p: string) => /^\d+$/.test(p))) {
      // YYYY-MM (Filtrar mês inteiro)
      const startOfMonth = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, 1).toISOString();
      const endOfMonth = new Date(parseInt(parts[0]), parseInt(parts[1]), 0, 23, 59, 59).toISOString();
      query = query.gte('date', startOfMonth).lte('date', endOfMonth);
    }
  }

  return query.order('date', { ascending: true }).limit(100);
}

async function fetchAuctions(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const params = await searchParams;
  // Sanitizar e limitar parâmetros de entrada
  const status = typeof params?.status === 'string' ? params.status.slice(0, 20) : 'active';
  const q = typeof params?.q === 'string' ? params.q.trim().slice(0, 100) : undefined;
  const month = typeof params?.month === 'string' ? params.month.slice(0, 10) : undefined;

  // 60 s: com a 1 h padrão, um leilão que já começou seguia como "Agendado".
  const sb = createAnonClient(60);
  // (title_es: auditoria de i18n — coluna nova, com fallback pra title)
  const fields = 'id, slug, title, title_es, date, ends_at, cover, status, youtube, catalog, accepts_bids, organizer, organizer_contact, organizer_site';

  // BUG CORRIGIDO (varredura cruzada de cenários): a busca só comparava
  // contra `title`, nunca `title_es` — um usuário em espanhol buscando por
  // um termo que só existe no título traduzido (ex.: "Remate" em vez de
  // "Leilão") nunca encontrava o leilão, mesmo o card exibindo esse texto
  // na tela. Mesmo padrão já corrigido em eventos/page.tsx: duas queries
  // separadas (title e title_es), mescladas e deduplicadas por id.
  let data: LinhaLeilao[] | null = null;
  let error: { message: string } | null = null;

  if (q && q.length <= 100) {
    const sanitized = q.replace(/[%_\\]/g, '\\$&');
    const [resTitulo, resTituloEs] = await Promise.all([
      applySharedFilters(sb.from('auction_events').select(fields).ilike('title', `%${sanitized}%`), status, month),
      applySharedFilters(sb.from('auction_events').select(fields).ilike('title_es', `%${sanitized}%`), status, month),
    ]);
    if (resTitulo.error) error = resTitulo.error;
    else if (resTituloEs.error) error = resTituloEs.error;
    else {
      const vistos = new Set<string>();
      data = [];
      for (const ev of [...(resTitulo.data || []), ...(resTituloEs.data || [])]) {
        if (!vistos.has(ev.id)) { vistos.add(ev.id); data.push(ev); }
      }
      data.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }
  } else {
    const res = await applySharedFilters(sb.from('auction_events').select(fields), status, month);
    data = res.data;
    error = res.error;
  }

  // BUG CORRIGIDO (varredura cruzada de cenários): um erro real do Supabase
  // (rede, RLS) era engolido em silêncio e tratado como "zero resultados",
  // indistinguível pro usuário de uma busca legítima sem leilões.
  if (error) {
    console.error('[leiloes] Failed to fetch auctions:', error?.message || error);
    return { auctions: [], loadError: true };
  }

  // Ao vivo primeiro; o resto segue pela data.
  const auctions = (data || []).sort((a, b) => Number(b.status === 'live') - Number(a.status === 'live'));
  return { auctions, loadError: false };
}

export default async function LeiloesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { auctions: events, loadError } = await fetchAuctions(searchParams);
  const lang = await getLocale();

  const jsonLdArray = {
    '@context': 'https://schema.org',
    '@graph': events.map((ev: LinhaLeilao) => {
      const startDate = ev.date;
      const endDate = fimDoLeilao(ev).toISOString();
      const isOnline = !ev.location || ev.location.toLowerCase().includes('online');
      const evTitle = lang === 'es' && ev.title_es ? ev.title_es : ev.title;
      const evUrl = `${SITE_URL}${localizedPath(`/leiloes/${ev.slug}`, lang)}`;
      return {
        '@type': 'Event',
        name: evTitle,
        startDate,
        endDate,
        url: evUrl,
        eventAttendanceMode: isOnline
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
        // GAP CORRIGIDO (reteste do site, 2026-08-25): leilão 'closed'
        // (encerrado normalmente) mapeava pra EventCancelled — schema.org
        // não tem um status "concluído", mas cancelado é semanticamente
        // errado pra um evento que só terminou. Só o status real
        // 'cancelled' (agora suportado) deve virar EventCancelled.
        eventStatus:
          ev.status === 'cancelled'
            ? 'https://schema.org/EventCancelled'
            : 'https://schema.org/EventScheduled',
        location: isOnline
          ? { '@type': 'VirtualLocation', url: evUrl }
          : {
              '@type': 'Place',
              name: ev.location || (lang === 'es' ? 'Ubicación del Remate' : 'Local do Leilão'),
              address: {
                '@type': 'PostalAddress',
                addressLocality: ev.location || 'Brasil',
                addressCountry: 'BR',
              },
            },
        description: ev.description || evTitle,
        image: ev.cover
          ? ev.cover.startsWith('http')
            ? ev.cover
            : `${STORAGE_BASE}${ev.cover}`
          : `${SITE_URL}/assets/hero_farm.webp`,
        // Só o organizador informado: o Tauze Class divulga, não organiza.
        organizer: organizadorJsonLd(ev.organizer, ev.organizer_site || ev.organizer_contact),
      };
    }),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLdArray) }}
      />
      <Suspense
        fallback={
          <div className="container skeleton-listagem-container" style={{ minHeight: '60vh' }}>
            <div className="skeleton-hero-right" style={{ height: 'var(--banner-altura)', marginBottom: '2rem' }}></div>
            <div className="skeleton-listagem-grid-outer">
              <div className="skeleton-listagem-grid-inner">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="skeleton-listagem-card" aria-hidden="true"></div>
                ))}
              </div>
            </div>
          </div>
        }
      >
        <AuctionsBrowser events={events} loadError={loadError} />
      </Suspense>

      <p className="container" style={{ paddingBottom: '2rem', color: 'var(--clr-text-muted)' }}>
        {lang === 'es' ? '¿Sos casa de remates u organizás remates?' : 'É leiloeira ou organiza leilões?'}{' '}
        <Link href={localizedPath('/divulgue-seu-leilao', lang)} style={{ display: 'inline-block', padding: '0.6rem 0', color: 'var(--clr-primary)', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: '3px' }}>
          {lang === 'es' ? 'Publicá tu remate' : 'Divulgue seu leilão'}
        </Link>
      </p>

      {/* Banner - Rodape horizontal da listagem de leiloes */}
      <div className="container" style={{ minHeight: '120px' }}>
        <AdBanner position="leilao_footer" />
      </div>
    </>
  );
}
