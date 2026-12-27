'use client';

import { useState } from 'react';
import Link from 'next/link';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';
import { useLang } from '@/lib/lang-context';
import { showToast } from '@/lib/toast';
import { imageUrl } from '@/lib/storage';
import { isSafeExternalUrl } from '@/lib/safe-url';
import { baixarIcs } from '@/lib/calendario';
import Countdown from './Countdown';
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
    heroDesc: 'Acompanhe os lotes e dê seu lance em tempo real.',
    heroDescSemLance: 'Acompanhe a transmissão e veja os lotes.',
    accessAuction: 'Acessar Leilão Completo',
    downloadCatalog: 'Baixar Catálogo',
    happeningNow: 'O leilão está acontecendo agora!',
    timeLeft: 'Tempo restante:',
    upcomingAuctions: 'Próximos Leilões',
    subtitle: 'Confira o calendário completo de eventos e remates.',
    searchAuctions: 'Buscar leilões',
    searchPlaceholder: 'Buscar por raça, fazenda, nome...',
    filterDate: 'Filtrar por data',
    filterStatus: 'Filtrar por status',
    statusActive: 'Ativos',
    statusAll: 'Todos os status',
    statusClosed: 'Encerrados',
    statusCancelled: 'Cancelados',
    empty: 'Nenhum leilão encontrado para os filtros selecionados.',
    emptyNone: 'Não há leilão marcado no momento. Novos leilões aparecem aqui assim que forem agendados.',
    seeClosed: 'Ver leilões encerrados',
    loadError: 'Erro ao carregar leilões. Tente novamente em instantes.',
    badgeScheduled: 'AGENDADO',
    badgeLive: 'AO VIVO',
    badgeClosed: 'ENCERRADO',
    badgeCancelled: 'CANCELADO',
    actionCancelled: 'Cancelado',
    actionResults: 'Ver Resultados',
    actionJoin: 'Participar',
    actionViewLots: 'Ver Lotes',
    remindMe: 'Adicionar à agenda',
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
    heroDesc: 'Seguí los lotes y ofertá en tiempo real.',
    heroDescSemLance: 'Seguí la transmisión y mirá los lotes.',
    accessAuction: 'Acceder al Remate Completo',
    downloadCatalog: 'Descargar Catálogo',
    happeningNow: '¡El remate está sucediendo ahora!',
    timeLeft: 'Tiempo restante:',
    upcomingAuctions: 'Próximos Remates',
    subtitle: 'Descubrí el calendario completo de eventos y remates.',
    searchAuctions: 'Buscar remates',
    searchPlaceholder: 'Buscar por raza, establecimiento, nombre...',
    filterDate: 'Filtrar por fecha',
    filterStatus: 'Filtrar por estado',
    statusActive: 'Activos',
    statusAll: 'Todos los estados',
    statusClosed: 'Finalizados',
    statusCancelled: 'Cancelados',
    empty: 'No se encontraron remates para los filtros seleccionados.',
    emptyNone: 'No hay remates programados por el momento. Los nuevos remates aparecen aquí cuando se agenden.',
    seeClosed: 'Ver remates finalizados',
    loadError: 'Error al cargar los remates. Intenta nuevamente en unos instantes.',
    badgeScheduled: 'PROGRAMADO',
    badgeLive: 'EN VIVO',
    badgeClosed: 'FINALIZADO',
    badgeCancelled: 'CANCELADO',
    actionCancelled: 'Cancelado',
    actionResults: 'Ver Resultados',
    actionJoin: 'Participar',
    actionViewLots: 'Ver Lotes',
    remindMe: 'Agregar al calendario',
    reminderOn: 'Descargamos el evento: abre el archivo para agregarlo a tu calendario, con aviso 30 minutos antes.',
    activeFilters: 'FILTROS ACTIVOS:',
    removeFilter: (label: string) => `Quitar filtro de ${label}`,
    clearAll: 'Limpiar Todos',
  },
} as const;

export default function AuctionsBrowser({ events, loadError }: { events: AuctionEvent[]; loadError?: boolean }) {
  const { lang, t } = useLang();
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

  const [currentHeroIndex, setCurrentHeroIndex] = useState(0);

  const heroEvents = events.filter(ev => ev.status === 'active' || ev.status === 'live' || ev.status === 'scheduled');
  const heroEvent = heroEvents[currentHeroIndex];

  const nextHero = () => setCurrentHeroIndex(prev => (prev + 1) % heroEvents.length);
  const prevHero = () => setCurrentHeroIndex(prev => (prev - 1 + heroEvents.length) % heroEvents.length);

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
        <section className={styles.heroSection} style={{ backgroundImage: `url(${heroEvent.cover}), linear-gradient(135deg, #111827, #1f2937)` }}>
          <div className={styles.heroOverlay}></div>
          
          <div className={styles.heroContent}>
            {heroEvents.length > 1 && (
              <>
                <button onClick={prevHero} className={`${styles.navButton} ${styles.navPrev}`} aria-label={t('pagination_prev')}>
                  <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><polyline points="15 18 9 12 15 6"></polyline></svg>
                </button>
                <button onClick={nextHero} className={`${styles.navButton} ${styles.navNext}`} aria-label={t('pagination_next')}>
                  <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><polyline points="9 18 15 12 9 6"></polyline></svg>
                </button>
              </>
            )}

            <div className={styles.heroGrid}>
              <div className={styles.heroInfo}>
                <div>
                  <div className={`${styles.statusBadge} ${getEventState(heroEvent).isLive ? styles.statusLive : styles.statusScheduled}`}>
                    {getEventState(heroEvent).isLive ? <><span className="live-indicator"></span> {T.liveNow}</> : T.scheduledEvent}
                  </div>
                </div>
                <h2 className={styles.heroTitle}>{lang === 'es' && heroEvent.title_es ? heroEvent.title_es : heroEvent.title}</h2>
                <p className={styles.heroDesc}>{heroEvent.accepts_bids === false ? T.heroDescSemLance : T.heroDesc}</p>
                <div className={styles.heroActions}>
                  <Link href={`/leiloes/${heroEvent.slug}`} className="btn btn--outline" style={{ color: 'white', borderColor: 'rgba(255,255,255,0.3)' }}>{T.accessAuction}</Link>
                  {heroEvent.catalog && (
                    /* BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): href
                       sem validação de protocolo — defesa em profundidade. */
                    <a href={isSafeExternalUrl(heroEvent.catalog) ? heroEvent.catalog : '#'} target="_blank" rel="noopener noreferrer" className="btn btn--accent" style={{ background: '#10b981', color: 'white', border: 'none' }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '8px' }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                      {T.downloadCatalog}
                    </a>
                  )}
                </div>
              </div>

              <div className={styles.countdownWrapper}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                  <h3 className={styles.countdownTitle}>{getEventState(heroEvent).isLive ? T.happeningNow : T.timeLeft}</h3>
                  {getEventState(heroEvent).isScheduled && (
                    <Countdown
                      targetDateStr={heroEvent.date}
                      // BUG CORRIGIDO (achado de usabilidade, leilões): sem isso, ao
                      // zerar o contador a página ficava com o badge "AGENDADO" e a
                      // área do cronômetro em branco até um F5 manual — o status real
                      // ('live') só existe no servidor. router.refresh() busca o
                      // status atualizado assim que o contador expira.
                      onExpire={() => router.refresh()}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

    <div className="container" style={{ paddingTop: heroEvent ? '1.5rem' : 'calc(var(--header-h) + 2rem)', paddingBottom: '3rem' }}>
      <div className={styles.filtersRow}>
        <div>
          <h1 className="section-title">{T.upcomingAuctions}</h1>
          <p style={{ color: 'var(--clr-text-light)' }}>{T.subtitle}</p>
        </div>
        <div className={styles.filtersGroup}>
          
          <div className={styles.searchInputWrapper}>
            <svg className={styles.searchIcon} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <label htmlFor="search-auctions" className="sr-only">{T.searchAuctions}</label>
            <input
              id="search-auctions"
              type="text"
              placeholder={T.searchPlaceholder}
              className="form-input premium-filter"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                debouncedSearch(e.target.value);
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleFilterChange('q', searchQuery)}
              style={{ paddingLeft: '2.5rem' }}
            />
          </div>
            
          <div className={styles.filterSelectWrapper} style={{ minWidth: '155px', width: '155px', flex: '0 0 155px' }}>
            <label htmlFor="filter-date" className="sr-only">{T.filterDate}</label>
            <input
              id="filter-date"
              type="date"
              className="form-input premium-filter"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                handleFilterChange('month', e.target.value);
              }}
              style={{ paddingLeft: '1.2rem', paddingRight: '1.2rem', cursor: 'pointer' }}
            />
          </div>
  
          <div className={styles.filterSelectWrapper} style={{ minWidth: '150px', width: '150px', flex: '0 0 150px' }}>
            <label htmlFor="filter-status" className="sr-only">{T.filterStatus}</label>
            <select
              id="filter-status"
              className="form-input premium-filter"
              value={searchParams.get('status') || 'active'}
              onChange={(e) => handleFilterChange('status', e.target.value === 'active' ? '' : e.target.value)}
              style={{ paddingLeft: '1.2rem', paddingRight: '2.5rem', appearance: 'none' }}
            >
              <option value="active">{T.statusActive}</option>
              <option value="todos">{T.statusAll}</option>
              <option value="closed">{T.statusClosed}</option>
              <option value="cancelled">{T.statusCancelled}</option>
            </select>
            <svg className={styles.selectIcon} viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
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
                padding: '4px 12px', borderRadius: 'var(--r-full)',
                fontSize: 'var(--fs-xs)', fontWeight: 600,
                border: '1px solid var(--clr-primary-soft)'
              }}
            >
              {f.label}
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

      <div className="ads-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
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

            let statusText: string = T.badgeScheduled;
            let statusBg = '#1d4ed8';
            let stripeColor = '#3b82f6';

            if (isLive) {
              statusText = T.badgeLive;
              statusBg = '#b91c1c';
              stripeColor = '#ef4444';
            } else if (isClosed) {
              statusText = T.badgeClosed;
              statusBg = '#6b7280';
              stripeColor = '#6b7280';
            } else if (isCancelled) {
              statusText = T.badgeCancelled;
              statusBg = '#991b1b';
              stripeColor = '#991b1b';
            }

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
            const formattedDate = dateObj.toLocaleDateString(dateLocale, { timeZone: 'America/Sao_Paulo' });
            const formattedTime = dateObj.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

            return (
              <Link href={`/leiloes/${ev.slug}`} key={ev.id} className="ad-card" style={{ display: 'flex', flexDirection: 'column', textDecoration: 'none', color: 'inherit' }}>
                <div style={{ background: stripeColor, height: '4px', width: '100%' }}></div>
                <div className={styles.adCardImgWrapper}>
                  <div className={styles.adCardBadge} style={{ background: statusBg }}>
                    {isLive && <span className={styles.pulseDot} style={{ background: '#fff' }}></span>}
                    {isScheduled && <span className={styles.pulseDot} style={{ background: '#4ade80' }}></span>}
                    {statusText}
                  </div>
                  <Image
                    src={imageUrl(ev.cover)}
                    alt={evTitle}
                    fill
                    sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                    className={styles.adCardImg}
                    style={{ filter: imgFilter }}
                  />
                </div>

                <div className={styles.cardBody}>
                  <div className={styles.cardMeta} style={{ fontSize: '0.85rem' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg> {formattedDate}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--clr-text)', fontWeight: 800 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg> {formattedTime}</span>
                  </div>
                  <h3 className={styles.cardTitle}>
                    {evTitle}
                  </h3>

                  <div className={styles.cardActions}>
                    <span className="btn btn--accent" style={{ flex: 1, justifyContent: 'center', pointerEvents: 'none' }}>
                      {isCancelled ? T.actionCancelled : isClosed ? T.actionResults : isLive && ev.accepts_bids !== false ? T.actionJoin : T.actionViewLots}
                    </span>
                    {!isClosed && !isCancelled && (
                      <button
                        className="btn btn--outline"
                        aria-label={T.remindMe}
                        title={T.remindMe}
                        style={{ padding: '0 1rem' }}
                        onClick={(e) => {
                          e.preventDefault();
                          baixarIcs({ id: ev.id, titulo: evTitle, inicio: dateObj, url: `${window.location.origin}/leiloes/${ev.slug}` });
                          showToast(T.reminderOn, 'success');
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
                      </button>
                    )}
                  </div>
                </div>
              </Link>
            );
          })
        )}
      </div>
    </div>
    </>
  );
}
