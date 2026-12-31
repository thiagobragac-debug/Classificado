'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';
import { useLang } from '@/lib/idioma/lang-context';
import { showToast } from '@/lib/toast';
import { imageUrl } from '@/lib/anuncios/storage';
import { fimDoLeilao } from '@/lib/leiloes/termino';
import { baixarIcs } from '@/lib/leiloes/calendario';
import Countdown from './Countdown';
import ContagemLeilao from './ContagemLeilao';
import styles from '@/app/(public)/leiloes/leiloes.module.css';

export interface AuctionEvent {
  id: string;
  slug: string;
  title: string;
  // Coluna nova (auditoria de i18n, 2026-08-26/27) — fallback pra title
  // quando vazia/nula, igual ao padrão já usado em ads.title_es.
  title_es?: string | null;
  date: string;
  status: 'live' | 'scheduled' | 'closed' | 'cancelled' | 'active' | 'draft';
  youtube: string | null;
  cover: string | null;
  catalog: string | null;
  accepts_bids?: boolean | null;
}

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): useLang() já estava
// importado mas nunca era usado de verdade — toda a UI deste componente
// (hero, filtros, badges de status, cards, toasts) ficava fixa em
// português mesmo com ES selecionado no seletor do Header. Strings novas
// que não existem no dicionário global (lib/constants.ts) seguem o
// mesmo padrão local já usado em components/ads/AdsSidebar.tsx.
const TRANSLATIONS = {
  pt: {
    liveNow: 'Transmissão Ao Vivo',
    scheduledEvent: 'Evento Agendado',
    prevAuction: 'Leilão anterior',
    nextAuction: 'Próximo leilão',
    happeningNow: 'O leilão está acontecendo agora!',
    upcomingAuctions: 'Próximos Leilões',
    subtitle: 'Veja as datas e os lotes de cada leilão.',
    searchAuctions: 'Buscar',
    searchPlaceholder: 'Raça, fazenda ou nome',
    filterDate: 'Data',
    filterStatus: 'Situação',
    statusActive: 'Ativos',
    statusAll: 'Todos',
    statusClosed: 'Encerrados',
    statusCancelled: 'Cancelados',
    empty: 'Nenhum leilão encontrado para os filtros selecionados.',
    emptyNone: 'Não há leilão marcado no momento. Novos leilões aparecem aqui assim que forem agendados.',
    seeClosed: 'Ver leilões encerrados',
    loadError: 'Erro ao carregar leilões. Tente novamente em instantes.',
    badgeScheduled: 'Agendado',
    badgeLive: 'Ao vivo',
    badgeClosed: 'Encerrado',
    badgeCancelled: 'Cancelado',
    actionCancelled: 'Ver detalhes',
    actionResults: 'Ver resultados',
    actionJoin: 'Participar',
    actionViewLots: 'Ver lotes',
    actionEnter: 'Entrar no leilão',
    remindMe: 'Pôr na agenda',
    now: 'Acontecendo agora',
    whenText: (data: string, h: string, min: string) => `${data}, às ${Number(h)}h${min === '00' ? '' : min}`,
    reminderOn: 'Baixamos o evento: abra o arquivo para pôr na sua agenda, com aviso 30 minutos antes.',
    // BUG CORRIGIDO (achado de usabilidade, leilões): mesmo padrão de
    // resumo de filtros ativos já usado em components/ads/ActiveFiltersList.tsx.
    activeFilters: 'FILTROS ATIVOS:',
    removeFilter: (label: string) => `Remover filtro de ${label}`,
    clearAll: 'Limpar Todos',
  },
  es: {
    liveNow: 'Transmisión En Vivo',
    scheduledEvent: 'Evento Programado',
    prevAuction: 'Remate anterior',
    nextAuction: 'Próximo remate',
    happeningNow: '¡El remate está sucediendo ahora!',
    upcomingAuctions: 'Próximos Remates',
    subtitle: 'Mira las fechas y los lotes de cada remate.',
    searchAuctions: 'Buscar',
    searchPlaceholder: 'Raza, establecimiento o nombre',
    filterDate: 'Fecha',
    filterStatus: 'Estado',
    statusActive: 'Activos',
    statusAll: 'Todos',
    statusClosed: 'Finalizados',
    statusCancelled: 'Cancelados',
    empty: 'No se encontraron remates para los filtros seleccionados.',
    emptyNone: 'No hay remates programados por el momento. Los nuevos remates aparecen aquí cuando se agenden.',
    seeClosed: 'Ver remates finalizados',
    loadError: 'Error al cargar los remates. Intenta nuevamente en unos instantes.',
    badgeScheduled: 'Programado',
    badgeLive: 'En vivo',
    badgeClosed: 'Finalizado',
    badgeCancelled: 'Cancelado',
    actionCancelled: 'Ver detalles',
    actionResults: 'Ver resultados',
    actionJoin: 'Participar',
    actionViewLots: 'Ver lotes',
    actionEnter: 'Entrar al remate',
    remindMe: 'Agendar',
    now: 'En curso ahora',
    whenText: (data: string, h: string, min: string) => `${data}, a las ${h}:${min} h`,
    reminderOn: 'Descargamos el evento: abre el archivo para agregarlo a tu calendario, con aviso 30 minutos antes.',
    activeFilters: 'FILTROS ACTIVOS:',
    removeFilter: (label: string) => `Quitar filtro de ${label}`,
    clearAll: 'Limpiar Todos',
  },
} as const;

export default function AuctionsBrowser({ events, loadError }: { events: AuctionEvent[]; loadError?: boolean }) {
  const { lang } = useLang();
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const dateLocale = lang === 'es' ? 'es-AR' : 'pt-BR';
  const router = useRouter();
  const searchParams = useSearchParams();

  // Local state for inputs to allow typing before submitting
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [monthFilter, setMonthFilter] = useState(searchParams.get('month') || '');

  // Debounced search — fires 400ms after last keystroke
  const debouncedSearch = useDebouncedCallback((value: string) => {
    handleFilterChange('q', value);
  }, 400);

  const handleFilterChange = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    router.push(`/leiloes?${params.toString()}`, { scroll: false });
  };

  // BUG CORRIGIDO (achado de usabilidade, leilões): AuctionsBrowser tinha 3
  // filtros (busca, data, status) mas nada mostrava quais estavam ativos nem
  // dava um jeito rápido de limpá-los — mesmo padrão (reduzido) já usado em
  // components/ads/ActiveFiltersList.tsx.
  const activeAuctionFilters = (() => {
    const list: { key: string; label: string; action: () => void }[] = [];

    const qParam = searchParams.get('q');
    if (qParam) {
      list.push({
        key: 'q',
        label: `"${qParam}"`,
        action: () => { setSearchQuery(''); handleFilterChange('q', ''); },
      });
    }

    const monthParam = searchParams.get('month');
    if (monthParam) {
      const monthDate = new Date(`${monthParam}T00:00:00`);
      const monthLabel = isNaN(monthDate.getTime()) ? monthParam : monthDate.toLocaleDateString(dateLocale, { timeZone: 'America/Sao_Paulo' });
      list.push({
        key: 'month',
        label: monthLabel,
        action: () => { setMonthFilter(''); handleFilterChange('month', ''); },
      });
    }

    const statusParam = searchParams.get('status');
    if (statusParam && statusParam !== 'active') {
      const statusLabel = statusParam === 'todos' ? T.statusAll
        : statusParam === 'closed' ? T.statusClosed
        : statusParam === 'cancelled' ? T.statusCancelled
        : statusParam;
      list.push({
        key: 'status',
        label: statusLabel,
        action: () => handleFilterChange('status', ''),
      });
    }

    return list;
  })();

  const clearAllAuctionFilters = () => {
    setSearchQuery('');
    setMonthFilter('');
    router.push('/leiloes', { scroll: false });
  };

  const heroEvents = events.filter(ev => ev.status === 'active' || ev.status === 'live' || ev.status === 'scheduled');
  // O banner começa no leilão ao vivo ou, sem nenhum, no próximo. As setas (e o
  // arrastar do dedo) passam para os outros.
  const [heroId, setHeroId] = useState<string | null>(null);
  const heroEvent = heroEvents.find(ev => ev.id === heroId) ?? heroEvents.find(ev => ev.status === 'live') ?? heroEvents[0];
  const passarHero = (passo: number) => {
    if (heroEvents.length < 2) return;
    const atual = heroEvents.indexOf(heroEvent);
    setHeroId(heroEvents[(atual + passo + heroEvents.length) % heroEvents.length].id);
  };
  const toque = useRef<{ x: number; y: number } | null>(null);

  const getEventState = (ev: AuctionEvent) => {
    if (ev.status === 'cancelled') return { isClosed: false, isLive: false, isScheduled: false, isCancelled: true };
    if (ev.status === 'closed') return { isClosed: true, isLive: false, isScheduled: false, isCancelled: false };
    if (ev.status === 'live') return { isClosed: false, isLive: true, isScheduled: false, isCancelled: false };
    if (ev.status === 'scheduled') return { isClosed: false, isLive: false, isScheduled: true, isCancelled: false };

    const evDate = new Date(ev.date).getTime();
    const now = new Date().getTime();
    if (evDate > now) {
      return { isClosed: false, isLive: false, isScheduled: true, isCancelled: false };
    } else {
      return { isClosed: false, isLive: true, isScheduled: false, isCancelled: false };
    }
  };

  return (
    <>
      {heroEvent && (
        <section
          className={`${styles.heroSection} ${heroEvents.length > 1 ? styles.heroVarios : ''}`}
          onTouchStart={e => { toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
          onTouchEnd={e => {
            if (!toque.current) return;
            const dx = e.changedTouches[0].clientX - toque.current.x;
            const dy = e.changedTouches[0].clientY - toque.current.y;
            toque.current = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) passarHero(dx < 0 ? 1 : -1);
          }}
        >
          <div key={heroEvent.id} className="banner-fundo">
            <Image src={imageUrl(heroEvent.cover)} alt="" fill sizes="(min-width: 769px) 640px, 100vw" priority />
          </div>
          <div className={`container ${styles.heroGrid}`}>
            <div className={styles.heroInfo}>
              <div className={`${styles.statusBadge} ${getEventState(heroEvent).isLive ? styles.statusLive : styles.statusScheduled}`}>
                {getEventState(heroEvent).isLive ? <><span className="live-indicator"></span> {T.liveNow}</> : T.scheduledEvent}
              </div>
              <h2 className={styles.heroTitle}>
                <Link href={`/leiloes/${heroEvent.slug}`}>{lang === 'es' && heroEvent.title_es ? heroEvent.title_es : heroEvent.title}</Link>
              </h2>
            </div>
            <div className={styles.heroLado}>
              {getEventState(heroEvent).isScheduled ? (
                // Ao zerar, busca no servidor se o leilão já está ao vivo.
                <Countdown targetDateStr={heroEvent.date} onExpire={() => router.refresh()} />
              ) : (
                <p className={styles.heroAgora}>{T.happeningNow}</p>
              )}
            </div>
          </div>
          {heroEvents.length > 1 && (
            <>
              <button type="button" onClick={() => passarHero(-1)} className={`${styles.seta} ${styles.setaAnterior}`} aria-label={T.prevAuction} title={T.prevAuction}>
                <svg viewBox="0 0 24 24" width="28" height="28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>
              </button>
              <button type="button" onClick={() => passarHero(1)} className={`${styles.seta} ${styles.setaProxima}`} aria-label={T.nextAuction} title={T.nextAuction}>
                <svg viewBox="0 0 24 24" width="28" height="28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
              </button>
            </>
          )}
        </section>
      )}

    <div className="container" style={{ paddingTop: heroEvent ? 'var(--sp-6)' : 'calc(var(--header-h) + 2rem)', paddingBottom: '3rem' }}>
      <div className={styles.topo}>
        <div>
          <h1 className="section-title">{T.upcomingAuctions}</h1>
          <p>{T.subtitle}</p>
        </div>
        <div className={styles.filtros}>
          <div className={`${styles.campo} ${styles.busca}`}>
            <label htmlFor="search-auctions">{T.searchAuctions}</label>
            <input
              id="search-auctions"
              type="search"
              placeholder={T.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                debouncedSearch(e.target.value);
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleFilterChange('q', searchQuery)}
            />
          </div>
          <div className={styles.campo}>
            <label htmlFor="filter-date">{T.filterDate}</label>
            <input
              id="filter-date"
              type="date"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                handleFilterChange('month', e.target.value);
              }}
            />
          </div>
          <div className={styles.campo}>
            <label htmlFor="filter-status">{T.filterStatus}</label>
            <select
              id="filter-status"
              value={searchParams.get('status') || 'active'}
              onChange={(e) => handleFilterChange('status', e.target.value === 'active' ? '' : e.target.value)}
            >
              <option value="active">{T.statusActive}</option>
              <option value="todos">{T.statusAll}</option>
              <option value="closed">{T.statusClosed}</option>
              <option value="cancelled">{T.statusCancelled}</option>
            </select>
          </div>
        </div>
      </div>

      {activeAuctionFilters.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)', alignItems: 'center', marginBottom: 'var(--sp-4)' }}>
          <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--clr-text-muted)', fontWeight: 600 }}>{T.activeFilters}</span>
          {activeAuctionFilters.map(f => (
            <span
              key={f.key}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px',
                background: 'var(--clr-primary-pale)', color: 'var(--clr-primary-mid)',
                padding: '4px 12px', borderRadius: 'var(--r-full)', maxWidth: '100%',
                fontSize: 'var(--fs-xs)', fontWeight: 600,
                border: '1px solid var(--clr-primary-soft)'
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{f.label}</span>
              <button
                aria-label={T.removeFilter(f.label)}
                onClick={f.action}
                style={{
                  background: 'rgba(22,163,74,0.15)', color: 'var(--clr-primary)',
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', width: '28px', height: '28px', margin: '-4px -6px -4px 0', flexShrink: 0, borderRadius: '50%'
                }}
              >✕</button>
            </span>
          ))}
          <button
            onClick={clearAllAuctionFilters}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              fontSize: 'var(--fs-sm)', color: 'var(--clr-text-muted)', minHeight: 44, padding: '0 8px',
              textDecoration: 'underline', fontWeight: 500, marginLeft: 'var(--sp-2)'
            }}
          >
            {T.clearAll}
          </button>
        </div>
      )}

      <div className={styles.grade}>
        {events.length === 0 ? (
          <div className={styles.emptyState}>
            <p>{loadError ? T.loadError : activeAuctionFilters.length > 0 ? T.empty : T.emptyNone}</p>
            {!loadError && activeAuctionFilters.length === 0 && (
              <button
                type="button"
                className="btn btn--outline"
                style={{ marginTop: '1rem' }}
                onClick={() => handleFilterChange('status', 'closed')}
              >
                {T.seeClosed}
              </button>
            )}
          </div>
        ) : (
          events.map(ev => {
            const { isLive, isClosed, isScheduled, isCancelled } = getEventState(ev);

            const selo = isLive ? T.badgeLive : isClosed ? T.badgeClosed : isCancelled ? T.badgeCancelled : T.badgeScheduled;
            const seloCor = isLive ? styles.aoVivo : isClosed ? styles.encerrado : isCancelled ? styles.cancelado : styles.agendado;
            const imgFilter = isClosed || isCancelled ? 'grayscale(80%) opacity(0.85)' : 'none';
            const evTitle = lang === 'es' && ev.title_es ? ev.title_es : ev.title;
            const dateObj = new Date(ev.date);
            // BUG CORRIGIDO (achado ao vivo em produção, 2026-09-25): sem
            // timeZone explícito, toLocaleDateString/toLocaleTimeString usa o
            // fuso do PROCESSO que roda o código — o servidor (Render, UTC)
            // formata diferente do navegador (fuso do visitante, ex.
            // America/Maceio, UTC-3), gerando um texto de hora diferente no
            // HTML do servidor vs. no client component na hidratação. Erro
            // React #418 (hydration mismatch) reproduzido 2x em abas
            // totalmente novas em /leiloes. Fixando o fuso em
            // America/Sao_Paulo (mesmo já usado em admin/cupons/page.tsx)
            // elimina a divergência E mostra o horário certo do leilão
            // (fuso do Brasil) pra qualquer visitante, independente do fuso
            // do dispositivo dele.
            const dataPorExtenso = dateObj.toLocaleDateString(dateLocale, { dateStyle: 'long', timeZone: 'America/Sao_Paulo' });
            const [hora, minuto] = dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).split(':');

            return (
              <article key={ev.id} className={isLive ? `${styles.cartao} ${styles.cartaoAoVivo}` : styles.cartao}>
                <div className={styles.foto}>
                  <Image
                    src={imageUrl(ev.cover)}
                    alt=""
                    fill
                    sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 33vw"
                    style={{ filter: imgFilter }}
                  />
                </div>
                <div className={styles.corpo}>
                  <span className={`${styles.selo} ${seloCor}`}>
                    {isLive && <span className="live-indicator" />}
                    {selo}
                  </span>
                  <h2>{evTitle}</h2>
                  <p className={styles.quando}>
                    {isLive ? T.now : T.whenText(dataPorExtenso, hora, minuto)}
                    {isScheduled && <span><ContagemLeilao data={ev.date} /></span>}
                  </p>
                  <div className={styles.acoes}>
                    {/* O link cobre o cartão inteiro (::after); o botão da agenda fica por cima. */}
                    <Link href={`/leiloes/${ev.slug}`} className={styles.ver}>
                      {isCancelled ? T.actionCancelled : isClosed ? T.actionResults : isLive ? (ev.accepts_bids !== false ? T.actionJoin : T.actionEnter) : T.actionViewLots}
                      <span className="sr-only">: {evTitle}</span>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                    </Link>
                    {isScheduled && (
                      <button
                        type="button"
                        className={styles.agenda}
                        onClick={() => {
                          baixarIcs({ id: ev.id, titulo: evTitle, inicio: dateObj, fim: fimDoLeilao(ev), url: `${window.location.origin}/leiloes/${ev.slug}` });
                          showToast(T.reminderOn, 'success');
                        }}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M12 13v6M9 16h6" /></svg>
                        {T.remindMe}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
    </>
  );
}
