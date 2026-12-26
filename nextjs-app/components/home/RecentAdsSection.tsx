'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { LazyMotion, domAnimation } from 'framer-motion';
import { useLang } from '@/lib/lang-context';
import { useFavorites } from '@/lib/useFavorites';
import { useRecentViews } from '@/lib/useRecentViews';
import { AdCardHome } from './AdCardHome';

const TRANSLATIONS = {
  pt: {
    forYouLabel: 'Para Você',
    forYouTitle: 'Recomendados para Você',
    recentGridAria: 'Últimos anúncios publicados',
    empty: 'Nenhum anúncio recente encontrado.',
    emptyCta: 'Seja o primeiro a anunciar!',
  },
  es: {
    forYouLabel: 'Para ti',
    forYouTitle: 'Recomendados para ti',
    recentGridAria: 'Últimos anuncios publicados',
    empty: 'Ningún anuncio reciente encontrado.',
    emptyCta: '¡Sé el primero en publicar!',
  },
} as const;

export function RecentAdsSection({
  initialRecent, 
  initialHasMore,
  city,
  state,
  country
}: { 
  initialRecent: any[], 
  initialHasMore?: boolean,
  city?: string,
  state?: string,
  country?: string
}) {
  const { lang, t } = useLang();
  const { favs, toggleFav } = useFavorites();
  const { recentViews } = useRecentViews();
  const tt = TRANSLATIONS[lang as 'pt' | 'es'];

  // UseMemo instead of sorting on every render
  const sortedRecentAds = useMemo(() => {
    return [...(initialRecent || [])].sort((a, b) => {
      const favoriteCategory = recentViews[0]?.category_id;
      if (!favoriteCategory) return 0;
      const aMatch = a.category_id === favoriteCategory ? 1 : 0;
      const bMatch = b.category_id === favoriteCategory ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [initialRecent, recentViews]);

  return (
    <>
      {recentViews.length > 0 && (
        <section className="section" style={{ paddingBottom: 0 }} aria-labelledby="recently-viewed-heading">
          <div className="container">
            <h2 className="section-title" id="recently-viewed-heading" style={{ marginBottom: '1.5rem' }}>
              {t('recently_viewed') || 'Vistos Recentemente'}
            </h2>
            <LazyMotion features={domAnimation}>
              <div className="ads-grid" style={{ marginBottom: '2.5rem' }}>
                {recentViews.map((ad: any) => (
                  <AdCardHome key={ad.id} ad={ad} lang={lang} isFav={!!favs[ad.id]} toggleFav={toggleFav} />
                ))}
              </div>
            </LazyMotion>
          </div>
        </section>
      )}

      <section className="section" style={{ background: 'var(--clr-bg-alt)' }} aria-labelledby="recent-heading">
        <div className="container">
          <div className="section-header">
            <div>
              <div className="section-label">{recentViews.length > 0 ? tt.forYouLabel : t('section_recent')}</div>
              <h2 className="section-title" id="recent-heading">
                {recentViews.length > 0 ? tt.forYouTitle : t('section_recent_title')}
              </h2>
            </div>
            <Link href="/listagem" className="view-all">
              <span>{t('view_all')}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="5" y1="12" x2="19" y2="12"/>
                <polyline points="12 5 19 12 12 19"/>
              </svg>
            </Link>
          </div>
          <LazyMotion features={domAnimation}>
            <div className="ads-grid" id="recent-ads" role="group" aria-label={tt.recentGridAria}>
              {sortedRecentAds.length === 0 ? (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '3rem', background: 'white', borderRadius: 16, border: '1px dashed var(--clr-border)' }}>
                  <p style={{ color: 'var(--clr-text-muted)', marginBottom: '1rem' }}>{tt.empty}</p>
                  <Link href="/login?mode=register" className="btn btn--primary">{tt.emptyCta}</Link>
                </div>
              ) : (
                sortedRecentAds.map(ad => (
                  <AdCardHome key={ad.id} ad={ad} lang={lang} isFav={!!favs[ad.id]} toggleFav={toggleFav} />
                ))
              )}
            </div>
          </LazyMotion>
        </div>
      </section>
    </>
  );
}
