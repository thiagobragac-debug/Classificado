'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Share2, Heart, AlertTriangle, CheckCircle, ShieldCheck, Mail } from 'lucide-react';
import { AdMessageForm } from './AdMessageForm';
import { AdReportModal } from './AdReportModal';
import { AdBanner } from '@/components/AdBanner';
import { useFavorites } from '@/lib/hooks/useFavorites';
import { useLang } from '@/lib/idioma/lang-context';
import { formatPrecoAnuncio, unidadeDePreco } from '@/lib/currency';

// Traduções locais deste componente (padrão de components/ads/AdsSidebar.tsx)
// — este painel nunca importava useLang, então tudo aqui ficava sempre em
// português independente do idioma selecionado no Header.
const TRANSLATIONS = {
  pt: {
    priceOnRequest: 'Sob consulta',
    negotiable: 'Negociável',
    emailVerified: 'E-mail verificado',
    phoneVerified: 'Telefone verificado',
    identityConfirmed: 'Identidade confirmada',
    memberSince: 'Membro desde',
    whatsappCta: 'Falar pelo WhatsApp',
    whatsappUnavailable: 'Este vendedor não informou WhatsApp. Envie uma mensagem pelo site.',
    sendMessage: 'Enviar Mensagem Interna',
    closeMessage: 'Fechar Mensagem',
    share: 'Compartilhar',
    copied: 'Copiado!',
    save: 'Salvar',
    saved: 'Salvo',
    report: 'Denunciar',
    securityTipTitle: 'Dica de Segurança:',
    securityTipBody: 'Nunca faça depósitos antecipados sem ver o produto pessoalmente. Desconfie de preços muito abaixo do mercado.',
    responsibility: 'Este anúncio é de responsabilidade do anunciante. O Tauze Class não participa da negociação.',
    badgeNote: 'O selo indica que conferimos a identidade do anunciante. Ele não garante o produto nem o negócio.',
    defaultSeller: 'Vendedor',
    justNow: 'agora',
    minAgo: (n: number) => `${n} min atrás`,
    hoursAgo: (n: number) => `${n}h atrás`,
    daysAgo: (n: number) => n === 1 ? 'ontem' : `${n} dias atrás`,
  },
  es: {
    priceOnRequest: 'A consultar',
    negotiable: 'Negociable',
    emailVerified: 'Correo verificado',
    phoneVerified: 'Teléfono verificado',
    identityConfirmed: 'Identidad confirmada',
    memberSince: 'Miembro desde',
    whatsappCta: 'Hablar por WhatsApp',
    whatsappUnavailable: 'Este vendedor no informó WhatsApp. Envía un mensaje por el sitio.',
    sendMessage: 'Enviar Mensaje Interno',
    closeMessage: 'Cerrar Mensaje',
    share: 'Compartir',
    copied: '¡Copiado!',
    save: 'Guardar',
    saved: 'Guardado',
    report: 'Denunciar',
    securityTipTitle: 'Consejo de Seguridad:',
    securityTipBody: 'Nunca hagas depósitos por adelantado sin ver el producto en persona. Desconfía de precios muy por debajo del mercado.',
    responsibility: 'Este anuncio es responsabilidad del anunciante. Tauze Class no participa en la negociación.',
    badgeNote: 'La insignia indica que comprobamos la identidad del anunciante. No garantiza el producto ni el negocio.',
    defaultSeller: 'Vendedor',
    justNow: 'ahora',
    minAgo: (n: number) => `hace ${n} min`,
    hoursAgo: (n: number) => `hace ${n}h`,
    daysAgo: (n: number) => n === 1 ? 'ayer' : `hace ${n} días`,
  },
} as const;

type SidebarLang = keyof typeof TRANSLATIONS;

// Minimal interfaces for the props we need
interface Profile {
  id: string;
  slug: string;
  name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean | null;
  created_at: string;
  email_verified: boolean | null;
  phone_verified: boolean | null;
}

interface Ad {
  id: string;
  title_pt: string | null;
  title_es: string | null;
  price: number | null;
  currency: string | null;
  price_unit_pt: string | null;
  price_unit_es: string | null;
  negotiable: boolean | null;
  city: string | null;
  state: string | null;
  country: string | null;
  views_count: number | null;
  created_at: string;
  user_id: string | null;
  profiles: Profile | null;
  categories: { icon: string | null; name_pt: string; name_es: string } | null;
}

interface AdSidebarProps {
  ad: Ad;
  adTitle: string;
  catName: string;
  hasWhatsapp: boolean;
}

function timeAgo(dateStr: string, lang: SidebarLang): string {
  const tr = TRANSLATIONS[lang];
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return tr.justNow;
  if (diff < 3600) return tr.minAgo(Math.floor(diff / 60));
  if (diff < 86400) return tr.hoursAgo(Math.floor(diff / 3600));
  if (diff < 2592000) return tr.daysAgo(Math.floor(diff / 86400));
  return new Date(dateStr).toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });
}

function memberSince(dateStr: string, lang: SidebarLang): string {
  return new Date(dateStr).toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
}

export function AdSidebar({ ad, adTitle, catName, hasWhatsapp }: AdSidebarProps) {
  const { lang } = useLang();
  const tr = TRANSLATIONS[lang as SidebarLang] || TRANSLATIONS.pt;
  const [copied, setCopied] = useState(false);
  const [msgOpen, setMsgOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  // BUG CORRIGIDO (varredura de usabilidade): CTA fixo mobile sem WhatsApp
  // não tinha alternativa — virava botão morto mesmo com "Enviar Mensagem
  // Interna" disponível aqui no sidebar. O CTA (em
  // app/(public)/anuncio/[id]/page.tsx, fora da árvore deste componente)
  // dispara este evento pra abrir o formulário e então rolar/focar até ele.
  // Mesmo padrão de comunicação entre componentes já usado em
  // Header.tsx/PainelClient.tsx (evento "painel:switchtab").
  useEffect(() => {
    const openMessageForm = () => setMsgOpen(true);
    window.addEventListener('ad:openmessageform', openMessageForm);
    return () => window.removeEventListener('ad:openmessageform', openMessageForm);
  }, []);

  // BUG CORRIGIDO (teste do plano Grátis, 2026-08-25): este componente tinha
  // sua própria implementação de "favoritar" que só gravava no localStorage
  // — nunca chamava a RPC toggle_favorite_atomic. O favorito parecia salvar
  // (botão virava "Salvo"), mas nunca aparecia em /painel > Favoritos e
  // sumia ao trocar de dispositivo. useFavorites() é o hook correto, já
  // usado pelos cards de listagem/home (RecentAdsSection, FeaturedAdsSection,
  // AdsGrid) — persiste no backend quando logado.
  const { favs, toggleFav: toggleFavHook } = useFavorites();
  const isFav = !!favs[ad.id];
  const toggleFav = () => toggleFavHook(ad.id);

  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: adTitle, url });
      } catch { /* ignore cancel */ }
    } else {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const sellerName = ad.profiles?.display_name || ad.profiles?.name || tr.defaultSeller;
  const sellerInitial = sellerName.charAt(0).toUpperCase();
  const locationParts = [ad.city, ad.state, ad.country].filter(Boolean);
  // Mesmo padrão já correto de components/ads/AdCard.tsx pra price_unit_es
  const priceUnit = unidadeDePreco(ad.price_unit_pt, ad.price_unit_es, lang);

  return (
    <div className="sidebar-fixed-container">
      <div className="sidebar-sticky-wrapper">
        <div className="product-info-panel">
          
          {/* Meta top */}
          <div className="product-meta-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.875rem' }}>
            <span className="tag-status" style={{ background: 'var(--clr-surface-alt)', padding: '0.25rem 0.75rem', borderRadius: '1rem', fontWeight: 500 }}>
              {catName && `${ad.categories?.icon || '🗂️'} ${catName}`}
            </span>
            <span className="views-count" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--clr-text-muted)' }}>
              👁️ {ad.views_count ?? 0}
              <span style={{ marginLeft: '0.25rem' }}>· {timeAgo(ad.created_at, lang as SidebarLang)}</span>
            </span>
          </div>

          {/* BUG CORRIGIDO (opinião dada ao vivo, usuário pediu ajuste): no
              mobile este título/preço/local só aparecia depois da descrição
              inteira. Agora tem uma cópia compacta logo após a galeria
              (app/(public)/anuncio/[slug]/page.tsx, .ad-mobile-summary) —
              esta aqui vira exclusiva do desktop via
              .sidebar-title-price-location (globals.css), pra nunca
              duplicar as duas ao mesmo tempo. */}
          <div className="sidebar-title-price-location">
            <h1 data-traduzir className="product-title" style={{ fontSize: '1.75rem', fontWeight: 700, lineHeight: 1.2 }}>
              {adTitle}
            </h1>

            {/* Price */}
            <div className="product-price">
              {ad.price !== null ? (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '2.25rem', fontWeight: 800, color: 'var(--clr-primary, #16A34A)' }}>
                    {/* BUG CORRIGIDO (validação do zero, rodada 6): símbolo de
                        moeda via Intl.NumberFormat variava com o locale de
                        exibição — es-AR não tem símbolo de BRL no CLDR,
                        mostrava "BRL" cru em vez de "R$" (ver lib/currency.ts). */}
                    {formatPrecoAnuncio(ad.price, ad.currency, lang as 'pt' | 'es')}
                  </span>
                  {priceUnit && <span className="product-price-unit" style={{ color: 'var(--clr-text-muted)', fontWeight: 500 }}>/ {priceUnit}</span>}
                </div>
              ) : (
                // BUG CORRIGIDO (teste completo do site, 2026-08-24): texto
                // diferente de AdCard.tsx/SimilarAdsCarousel.tsx pro mesmo
                // estado (preço nulo) — unificado em "Sob consulta".
                <span style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--clr-text-muted)' }}>{tr.priceOnRequest}</span>
              )}
              {ad.negotiable && <span className="tag-negotiable" style={{ display: 'inline-block', marginTop: '0.5rem', background: '#dcfce7', color: '#166534', padding: '0.25rem 0.5rem', borderRadius: '0.5rem', fontSize: '0.75rem', fontWeight: 600 }}>{tr.negotiable}</span>}
            </div>

            {/* Location */}
            {locationParts.length > 0 && (
              <div className="ad-location-line" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--clr-text-muted)' }}>
                📍 {locationParts.join(', ')}
              </div>
            )}
          </div>

          {/* Seller card */}
          {/* BUG CORRIGIDO (varredura cruzada de cenários): ad.user_id é
              tipado nullable (conta de vendedor excluída?) mas o Link nunca
              tratava esse caso, montando href="/vendedor/null". Sem link
              nenhum quando não há usuário associado. */}
          {(() => {
            const sellerCardContent = (
              <>
                <div className="seller-avatar-lg" style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--clr-primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem', fontWeight: 700, overflow: 'hidden', flexShrink: 0 }}>
                  {ad.profiles?.avatar_url ? (
                    // <img> comum, não next/image: avatar_url é livre (qualquer
                    // host que o usuário tenha salvo) — next/image derruba a
                    // página inteira via error boundary quando o host não está
                    // em next.config.ts remotePatterns. Mesmo padrão documentado
                    // em components/home/TopSellersSection.tsx.
                    <img src={ad.profiles.avatar_url} alt={sellerName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    sellerInitial
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="seller-name" style={{ fontWeight: 700, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    {sellerName}
                    {ad.profiles?.verified && <CheckCircle className="w-4 h-4 text-green-600" />}
                  </div>

                  <div className="seller-badges" style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                    {ad.profiles?.email_verified && <span style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', background: '#e0f2fe', color: '#0369a1', padding: '4px 8px', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '4px' }}>✓ {tr.emailVerified}</span>}
                    {ad.profiles?.phone_verified && <span style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', background: '#dcfce7', color: '#15803d', padding: '4px 8px', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '4px' }}>✓ {tr.phoneVerified}</span>}
                    {ad.profiles?.verified && <span style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', background: 'linear-gradient(to right, #fef3c7, #fde68a)', color: '#92400e', padding: '4px 8px', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '4px' }}><ShieldCheck className="w-3 h-3"/> {tr.identityConfirmed}</span>}
                  </div>
                  <div className="seller-member" style={{ fontSize: '0.85rem', color: 'var(--clr-text-muted)', marginTop: '0.75rem' }}>
                    {tr.memberSince} {ad.profiles?.created_at ? memberSince(ad.profiles.created_at, lang as SidebarLang) : '—'}
                  </div>
                </div>
              </>
            );
            return ad.profiles?.slug ? (
              <Link href={`/vendedor/${ad.profiles.slug}`} className="seller-card-mini" style={{ display: 'flex', gap: '1rem', padding: '1rem', background: 'var(--clr-surface-alt)', borderRadius: '1rem', textDecoration: 'none', color: 'inherit' }}>
                {sellerCardContent}
              </Link>
            ) : (
              <div className="seller-card-mini" style={{ display: 'flex', gap: '1rem', padding: '1rem', background: 'var(--clr-surface-alt)', borderRadius: '1rem', color: 'inherit' }}>
                {sellerCardContent}
              </div>
            );
          })()}

          {ad.profiles?.verified && (
            <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--clr-text-muted)' }}>{tr.badgeNote}</p>
          )}

          {/* Action buttons */}
          <div className="action-column" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {hasWhatsapp ? (
              <a
                href={`/api/contact-seller?adId=${ad.id}`}
                target="_blank" rel="noopener noreferrer"
                className="btn btn--primary"
                style={{ width: '100%', padding: '1rem', fontSize: '1.1rem', fontWeight: 600, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', background: '#25D366', color: '#052e16', borderRadius: '0.8rem', textDecoration: 'none' }}
              >
                {tr.whatsappCta}
              </a>
            ) : (
              <p style={{ width: '100%', padding: '0.9rem 1rem', margin: 0, borderRadius: '0.8rem', background: '#F3F4F6', color: '#374151', fontSize: '0.95rem', textAlign: 'center' }}>
                {tr.whatsappUnavailable}
              </p>
            )}

            <button
              className="btn btn--outline"
              onClick={() => setMsgOpen(!msgOpen)}
              style={{ width: '100%', padding: '0.8rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', borderRadius: '0.8rem', border: '1px solid var(--clr-border)', background: 'transparent', cursor: 'pointer' }}
            >
              <Mail className="w-5 h-5" />
              {msgOpen ? tr.closeMessage : tr.sendMessage}
            </button>
            
            {msgOpen && <AdMessageForm adId={ad.id} receiverId={ad.user_id} />}

            {/* Discreet actions */}
            <div className="discreet-actions-row" style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem 1.5rem', marginTop: '0.5rem', borderTop: 'none', borderBottom: 'none' }}>
              <button onClick={share} style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--clr-text-muted)', cursor: 'pointer', fontSize: '0.9rem' }}>
                <Share2 className="w-4 h-4" /> <RotuloFixo atual={copied ? tr.copied : tr.share} outro={copied ? tr.share : tr.copied} />
              </button>
              <button onClick={toggleFav} style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '0.35rem', color: isFav ? '#dc2626' : 'var(--clr-text-muted)', cursor: 'pointer', fontSize: '0.9rem' }}>
                <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} /> <RotuloFixo atual={isFav ? tr.saved : tr.save} outro={isFav ? tr.save : tr.saved} />
              </button>
              <button onClick={() => setReportOpen(true)} style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--clr-text-muted)', cursor: 'pointer', fontSize: '0.9rem' }}>
                <AlertTriangle className="w-4 h-4" /> {tr.report}
              </button>
            </div>
          </div>

          <AdReportModal adId={ad.id} isOpen={reportOpen} onClose={() => setReportOpen(false)} />

          <div className="security-tip-box" style={{ padding: '1rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '0.8rem', color: '#991b1b', fontSize: '0.875rem', lineHeight: 1.5 }}>
            <strong>🔒 {tr.securityTipTitle}</strong> {tr.securityTipBody}
          </div>
          <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--clr-text-muted)' }}>{tr.responsibility}</p>
        </div>
      </div>

      {/* BUG CORRIGIDO (achado ao vivo pelo usuário, layout desktop): o
          banner "Anuncie Aqui" (position="anuncio_sidebar" — o próprio nome
          já indicava a intenção original) tinha sido extraído pra uma linha
          própria full-width no fim da página, abaixo de "Anúncios
          Similares". O usuário pediu de volta "na mesma linha" (ao lado,
          sem quebrar pra linha nova abaixo) — a classe .sidebar-banner-fixed
          (sticky, já pronta em globals.css) existia sem nenhum elemento
          usando, confirmando que o design original era o banner morar aqui
          dentro do sidebar, acompanhando o scroll enquanto o usuário rola
          pela descrição/Anúncios Similares na coluna esquerda. */}
      <div className="sidebar-banner-fixed">
        <AdBanner position="anuncio_sidebar" />
      </div>
    </div>
  );
}

/** Reserva a largura do texto maior: ao trocar "Salvar" por "Salvo", o segundo clique caía em "Denunciar". */
function RotuloFixo({ atual, outro }: { atual: string; outro: string }) {
  return (
    <span style={{ display: 'inline-grid', justifyItems: 'start' }}>
      <span style={{ gridArea: '1 / 1' }}>{atual}</span>
      <span aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden' }}>{outro}</span>
    </span>
  )
}
