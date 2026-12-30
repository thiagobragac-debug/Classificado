import Link from 'next/link';
import Image from 'next/image';
import { getLocale } from '@/lib/idioma/locale-server';
import { t as _t } from '@/lib/constants';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { HeroSearchBar } from './HeroSearchBar';

interface EstatisticasHome {
  total_ads: number;
  total_sellers: number;
  total_bovinos: number;
  total_machines: number;
  total_auctions: number;
  total_imoveis: number;
  total_cities: number;
  total_countries: number;
}

export async function HeroSection({ stats }: { stats: EstatisticasHome }) {
  const lang = await getLocale();
  const t = (key: string) => _t(key, lang);

  return (
    <section className="hero" aria-labelledby="hero-heading">
      <div className="container">
        <div className="hero-grid">
          {/* LEFT */}
          <div className="hero-left fade-in-up visible">
            <div className="hero-badge" aria-label={t('mercosul_label')}>
              <span className="hero-badge-dot" aria-hidden="true"></span>
              <span>{t('hero_badge')}</span>
            </div>

            <h1 className="hero-h1" id="hero-heading">
              <span>{t('hero_title')}</span>
              <span className="grad"> {t('hero_highlight')}</span><br />{' '}
              <span>{t('hero_title2')}</span>
            </h1>

            <p className="hero-sub">{t('hero_sub')}</p>

            {/* Search Box & Popular Tags */}
            <HeroSearchBar />

            {/* Actions */}
            <div className="hero-actions">
              <Link href="/anunciar" className="btn btn--accent btn--lg btn--shimmer" id="btn-post-hero">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19"/>
                  <line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
                <span>{t('btn_post_hero')}</span>
              </Link>
              <Link href="/listagem" className="hero-explore-link">
                <span>{t('btn_explore')}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="5" y1="12" x2="19" y2="12"/>
                  <polyline points="12 5 19 12 12 19"/>
                </svg>
              </Link>
            </div>

            {/* Mini Stats */}
            <div className="hero-mini-stats" role="group" aria-label={t('hero_stats_aria')}>
              {[
                { id: 'stat-ads',     target: stats?.total_ads ?? 0, lbl: t('stats_0') },
                { id: 'stat-users',   target: stats?.total_sellers ?? 0, lbl: t('stats_3') },
                { id: 'stat-paises',  target: (stats?.total_countries ?? 0) > 1 ? stats.total_countries : 0, lbl: t('stats_2') },
                { id: 'stat-cidades', target: stats?.total_cities ?? 0, lbl: t('stats_1') },
              ].filter(s => s.target > 0).map(s => (
                <div key={s.id} className="hero-mini-stat">
                  <span className="num" id={s.id}>
                    <AnimatedNumber target={s.target} />
                  </span>
                  <span className="lbl">{s.lbl}</span>
                </div>
              ))}
            </div>
          </div>{/* /.hero-left */}

          {/* RIGHT */}
          <div className="hero-right fade-in-up visible" style={{ transitionDelay: '.15s' }}>
            <div className="hero-img-frame">

              {/* Contagens reais; cartão zerado não aparece. */}
              {stats?.total_bovinos > 0 && (
                <div className="hero-float-card hero-float-card--1" aria-hidden="true">
                  <div className="fc-icon fc-icon--green">🐄</div>
                  <div>
                    <div className="fc-text-main">
                      <AnimatedNumber target={stats?.total_bovinos ?? 0} /> <span>{t('fc_bovinos')}</span>
                    </div>
                    <div className="fc-text-sub">{t('fc_ads_available')}</div>
                  </div>
                </div>
              )}

              {stats?.total_sellers > 0 && (
                <div className="hero-float-card hero-float-card--2" aria-hidden="true">
                  <div className="fc-icon fc-icon--amber">⭐</div>
                  <div>
                    <div className="fc-text-main">{t('fc_verified')}</div>
                    <div className="fc-text-sub">
                      <AnimatedNumber target={stats?.total_sellers ?? 0} /> <span>{t('fc_sellers')}</span>
                    </div>
                  </div>
                </div>
              )}

              {stats?.total_auctions > 0 && (
                <div className="hero-float-card hero-float-card--3" aria-hidden="true">
                  <div className="fc-icon" style={{ color: 'var(--clr-accent)' }}>🔨</div>
                  <div>
                    <div className="fc-text-main">
                      <AnimatedNumber target={stats?.total_auctions ?? 0} /> <span>{t('fc_auctions')}</span>
                    </div>
                    <div className="fc-text-sub">{t('fc_scheduled')}</div>
                  </div>
                </div>
              )}

              {stats?.total_machines > 0 && (
                <div className="hero-float-card hero-float-card--4" aria-hidden="true">
                  <div className="fc-icon" style={{ color: 'var(--clr-primary)' }}>🚜</div>
                  <div>
                    <div className="fc-text-main">
                      <AnimatedNumber target={stats?.total_machines ?? 0} /> <span>{t('fc_machines')}</span>
                    </div>
                    <div className="fc-text-sub">{t('fc_machines_sub')}</div>
                  </div>
                </div>
              )}

              {stats?.total_imoveis > 0 && (
                <div className="hero-float-card hero-float-card--5" aria-hidden="true">
                  <div className="fc-icon" style={{ color: '#92400E' }}>🏡</div>
                  <div>
                    <div className="fc-text-main">
                      <AnimatedNumber target={stats?.total_imoveis ?? 0} /> <span>{t('fc_imoveis')}</span>
                    </div>
                    <div className="fc-text-sub">{t('fc_imoveis_sub')}</div>
                  </div>
                </div>
              )}

              {/* Main image */}
              <div className="hero-img-wrap">
                <Image
                  src="/assets/hero_farm.webp"
                  alt={t('hero_img_alt')}
                  fill
                  // BUG CORRIGIDO (achado ao vivo: consumo de Image
                  // Optimization do Vercel bateu no limite do plano) — sem
                  // `sizes`, fill pede a maior variante "por segurança" mesmo
                  // em telas onde .hero-right vira display:none (globals.css,
                  // <=992px) e essa imagem nunca aparece. .hero-right é 1fr de
                  // um grid 1fr/1fr (.hero-grid) dentro do .container
                  // (max-width:1280px) — ~50% do container quando visível.
                  sizes="(max-width: 992px) 0px, (max-width: 1280px) 50vw, 620px"
                  priority
                  fetchPriority="high"
                  placeholder="blur"
                  blurDataURL="data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAAAfQ//73v/+BiOh/AAA="
                  style={{ objectFit: 'cover' }}
                />
              </div>

            </div>
          </div>{/* /.hero-right */}

        </div>{/* /.hero-grid */}
      </div>
    </section>
  );
}
