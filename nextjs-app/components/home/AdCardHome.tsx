'use client';

import { corDeSelo } from '@/lib/anuncios/cor-de-selo';
import { memo } from 'react';
import Link from 'next/link';
import { LinkPendingOverlay } from '@/components/ads/LinkPendingOverlay';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { CAT_COLORS } from '@/lib/constants';
import { useCategories } from '@/lib/categories-context';
import { imageUrl } from '@/lib/anuncios/storage';
import { formatPrecoAnuncio } from '@/lib/currency';

const TRANSLATIONS = {
  pt: { now: 'agora', favorite: 'Favoritar', noTitle: 'Sem título' },
  es: { now: 'ahora', favorite: 'Marcar como favorito', noTitle: 'Sin título' },
} as const;

function formatRelativeTime(dateStr: string, lang: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return TRANSLATIONS[lang === 'es' ? 'es' : 'pt'].now;
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  const es = lang === 'es';
  if (d < 30) return d === 1 ? (es ? '1 día' : '1 dia') : `${d} ${es ? 'días' : 'dias'}`;
  const meses = Math.floor(d / 30);
  if (meses < 12) return meses === 1 ? (es ? '1 mes' : '1 mês') : `${meses} meses`;
  const anos = Math.floor(d / 365) || 1;
  return anos === 1 ? (es ? '1 año' : '1 ano') : `${anos} ${es ? 'años' : 'anos'}`;
}

export interface AnuncioCard {
  id: string;
  slug: string;
  category_id?: string;
  images?: string[] | null;
  title_pt?: string | null;
  title_es?: string | null;
  featured?: boolean;
  price: number | null;
  currency?: string;
  city?: string | null;
  state?: string | null;
  created_at: string;
}

const NO_PRICE_LABEL: Record<string, string> = { pt: 'Sob consulta', es: 'A consultar' };

// BUG CORRIGIDO (validação do zero, rodada 6): símbolo de moeda via
// Intl.NumberFormat variava com o locale de exibição — es-AR não tem
// símbolo de BRL no CLDR, mostrava "BRL 160.000" cru em vez de "R$
// 160.000" (ver lib/currency.ts).
function formatPrice(price: number | null, currency = 'BRL', lang: string): string {
  if (!price || price === 0) return NO_PRICE_LABEL[lang] ?? 'Sob consulta';
  const langCode = lang === 'es' ? 'es' : 'pt';
  return formatPrecoAnuncio(price, currency, langCode);
}

// BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS,
// 2026-09-24): recebia o objeto `favs` INTEIRO como prop e computava
// isFav internamente — como setFavs sempre retorna um objeto novo
// (useFavorites.ts), a referência de `favs` muda a CADA toggle, então
// nenhum React.memo bloquearia o re-render dos outros cards (a comparação
// rasa sempre veria esse prop como "mudou", mesmo pra cards cujo isFav
// individual não mudou). Agora recebe só o booleano já resolvido pelo
// chamador (mesmo padrão já usado em AdsGrid.tsx/AdCard.tsx) — memo
// consegue de fato bloquear os cards não afetados.
function AdCardHomeImpl({ ad, lang, isFav, toggleFav, priority = false }: { ad: AnuncioCard; lang: string; isFav: boolean; toggleFav: (id: string) => void; priority?: boolean }) {
  const categories = useCategories();
  const cat = ad.category_id?.replace('cat-', '') || '';
  const colors = CAT_COLORS[cat] || { bg: '#F8FAFC', clr: '#475569' };
  const img = ad.images?.[0] ? imageUrl(ad.images[0], '') : '';
  const tt = TRANSLATIONS[lang === 'es' ? 'es' : 'pt'];
  const adTitle = lang === 'es' && ad.title_es ? ad.title_es : (ad.title_pt || tt.noTitle);

  return (
    <div
      style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
    >
      <Link href={`/anuncio/${ad.slug}`} className={`ad-card${ad.featured ? ' ad-card--featured' : ''}`} style={{ flex: 1, width: '100%' }}>
      <LinkPendingOverlay />
      <div className="ad-card__image" style={{ position: 'relative' }}>
        {img ? (
          <Image miniatura src={img} alt={adTitle} fill style={{ objectFit: 'cover' }} sizes="(max-width: 768px) 100vw, 300px" priority={priority} />
        ) : (
          <div style={{ position: 'absolute', inset: 0, background: colors.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '2rem' }}>
            🌿
          </div>
        )}
        {/* Favorite button */}
        <button
          className={`ad-card__fav ${isFav ? 'active' : ''}`}
          aria-label={tt.favorite}
          onClick={(e) => { e.preventDefault(); toggleFav(ad.id); }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
          </svg>
        </button>
        {cat && (
          <div
            className="ad-card__category-badge"
            style={{ background: colors.bg, color: corDeSelo(colors.clr, 5.2) }}
          >
            {/* c.id tem o prefixo 'cat-': comparar sem ele mostrava "MAQUINAS", sem acento */}
            {categories.find((c: { id: string }) => c.id === ad.category_id)?.[lang === 'es' ? 'name_es' : 'name_pt'] || categories.find((c: { id: string }) => c.id === ad.category_id)?.name_pt || cat}
          </div>
        )}
      </div>
      <div className="ad-card__body">
        <p className="ad-card__title">{adTitle}</p>
        <div className="ad-card__price">
          {formatPrice(ad.price, ad.currency, lang)}
        </div>
        <div className="ad-card__meta">
          <div className="ad-card__location">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
            <span>{[ad.city, ad.state].filter(Boolean).join(', ') || '—'}</span>
          </div>
          <span className="ad-card__time" suppressHydrationWarning>{formatRelativeTime(ad.created_at, lang)}</span>
        </div>
      </div>
    </Link>
    </div>
  );
}

export const AdCardHome = memo(AdCardHomeImpl);
