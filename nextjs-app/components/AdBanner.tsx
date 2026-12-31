'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useGeoLocation } from '@/lib/hooks/useGeoLocation';
import { getBanners } from '@/lib/supabase';
import { useLang } from '@/lib/idioma/lang-context';
import { aoMudarConsentimento, lerConsentimento } from '@/lib/seguranca/cookie-consent';

// Espaço sem anunciante: convite do próprio site, nunca a arte de uma empresa.
const CONVITE = {
  pt: { titulo: 'Anuncie sua empresa aqui', texto: 'Fale com quem compra e vende no agro.', botao: 'Falar com a equipe' },
  es: { titulo: 'Anuncie su empresa aquí', texto: 'Llegue a quienes compran y venden en el agro.', botao: 'Hablar con el equipo' },
} as const;
/** Arte provisória (retângulo com texto, de um site externo) conta como espaço vazio. */
const temArte = (b: Banner) => !/^https?:\/\/placehold\.co\//i.test(b.image_url || b.image || '');

// A posição "Anuncie Aqui" tinha só 2 estados — banner real cadastrado (segmentado por geolocalização,
// ver getBanners() em lib/supabase.ts) ou um placeholder estático (placehold.co) apontando pra
// /planos. Nenhum dos dois gera receita quando não existe anunciante direto pra aquela posição/região.
// AdSense entra como um TERCEIRO nível, só quando os dois primeiros não têm nada pra mostrar — nunca
// substitui banner direto vendido (que paga mais, é relevante pro nicho) nem precisa de nenhuma
// configuração pra continuar funcionando exatamente como hoje.
function useAdsenseConfig(position: string) {
  const [config, setConfig] = useState<{ clientId: string; slotId: string } | null>(null);
  useEffect(() => {
    // Mesmo mecanismo de tc_logo_url/social_instagram — Header.tsx já
    // sincroniza toda chave não-secreta de platform_settings pro
    // localStorage. adsense_client_id e os slots por posição NÃO são
    // segredo: um client id/slot do AdSense é público por definição (sai
    // no HTML da página pra qualquer visitante ver), diferente das chaves
    // de gateway/e-mail.
    const clientId = localStorage.getItem('adsense_client_id');
    const slotId = localStorage.getItem(`adsense_slot_${position}`);
    // Sem aceite de cookies o script do Google não carrega (CookieConsent).
    const atualizar = () =>
      setConfig(clientId && slotId && lerConsentimento() === 'todos' ? { clientId, slotId } : null);
    atualizar();
    return aoMudarConsentimento(atualizar);
  }, [position]);
  return config;
}

function AdSenseUnit({ clientId, slotId, heightStyle }: { clientId: string; slotId: string; heightStyle: string }) {
  const insRef = useRef<HTMLModElement>(null);
  const pushed = useRef(false);

  useEffect(() => {
    if (pushed.current || !insRef.current) return;
    try {
      // Esta função carregava adsbygoogle.js DE NOVO via <Script>, além do <script> global já injetado
      // em app/(public)/layout.tsx:192-198 (mesma platform_settings.adsense_client_id — se este
      // componente está montado é porque o admin configurou AdSense, logo o layout já injetou o script
      // global nesta mesma página). O padrão push({}) na fila é desenhado pra funcionar independente
      // de o script já ter terminado de carregar ou não — não precisa de onLoad/segunda tag.
      // @ts-expect-error -- adsbygoogle é injetado pelo script do Google, sem tipos.
      (window.adsbygoogle = window.adsbygoogle || []).push({});
      pushed.current = true;
    } catch {
      // Fila ainda não disponível nesta renderização — inofensivo, o script
      // global do layout processa a fila assim que carregar.
    }
  }, []);

  return (
    <ins
      ref={insRef}
      className="adsbygoogle"
      style={{ display: 'block', width: '100%', height: heightStyle }}
      data-ad-client={clientId}
      data-ad-slot={slotId}
      data-ad-format="auto"
      data-full-width-responsive="true"
    />
  );
}

interface Banner {
  image_url?: string | null;
  link_url?: string | null;
  name?: string | null;
  image?: string | null;
  link?: string | null;
}

export function AdBanner({ position }: { position: string }) {
  const { lang } = useLang();
  const { geo, loading: geoLoading } = useGeoLocation();
  const [banner, setBanner] = useState<Banner | null>(null);
  const [loading, setLoading] = useState(true);
  const adsenseConfig = useAdsenseConfig(position);

  useEffect(() => {
    if (geoLoading) return; // Espera a geolocalização terminar

    let isMounted = true;

    getBanners(position, geo).then(banners => {
      if (!isMounted) return;
      setBanner((banners as Banner[] | null)?.find(temArte) ?? null);
      setLoading(false);
    }).catch(e => {
      console.error('Falha ao carregar banners:', e);
      if (isMounted) setLoading(false);
    });

    return () => { isMounted = false; };
  }, [position, geo, geoLoading]);

  const isSidebar = position.includes('sidebar');
  const heightStyle = isSidebar ? '250px' : '120px';

  if (loading || geoLoading) {
    return null; // Não renderiza nada enquanto carrega
  }

  // Sem banner direto (nem segmentado por geo, nem global) cadastrado pra
  // esta posição, mas AdSense configurado pro admin: preenche o espaço com
  // AdSense em vez do placeholder estático — banner direto sempre tem
  // prioridade quando existe.
  if (!banner && adsenseConfig) {
    return (
      <div className="promo-container" style={{ width: '100%', height: heightStyle, margin: '1.5rem 0' }}>
        <AdSenseUnit clientId={adsenseConfig.clientId} slotId={adsenseConfig.slotId} heightStyle={heightStyle} />
      </div>
    );
  }

  if (!banner) {
    const t = CONVITE[lang];
    return (
      <div className="promo-container promo-convite" style={{ minHeight: heightStyle }}>
        <strong>{t.titulo}</strong>
        <span>{t.texto}</span>
        <Link href="/institucional?page=contato">{t.botao}</Link>
      </div>
    );
  }

  const imageUrl = banner.image_url || banner.image || '';
  const linkUrl = banner.link_url || banner.link || '#';
  const bannerName = banner.name || 'Banner';

  // Blocklist `startsWith('javascript')` bypassável com maiúsculas ou espaço/tab inicial (ex: "
  // javascript:..."). link_url vem de um campo de texto livre no admin (banners), renderizado em
  // target="_blank" pra todo visitante — allowlist de protocolo em vez de blocklist, mesmo critério de
  // sanitizeLogoUrl em components/Header.tsx. Rotas internas relativas (ex: '/planos') continuam
  // permitidas sem passar pelo parser de URL absoluta.
  const safeLink = (() => {
    // "//evil.com" também começa com '/' — é uma URL protocol-relative que o browser resolve pro
    // protocolo atual (https:), então "aceitar por começar com /" deixava passar um domínio externo
    // sem cair no parser de URL absoluta abaixo.
    if (linkUrl.startsWith('/') && !linkUrl.startsWith('//')) return linkUrl;
    try {
      const parsed = new URL(linkUrl);
      if (['http:', 'https:'].includes(parsed.protocol)) return linkUrl;
    } catch {
      // URL absoluta inválida — cai no fallback abaixo
    }
    return '#';
  })();

  return (
    <div className="promo-container" style={{
      width: '100%',
      height: heightStyle,
      position: 'relative',
      margin: '1.5rem 0',
      overflow: 'hidden',
      borderRadius: '12px',
      background: 'var(--clr-surface-alt, #f1f5f9)',
      boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)'
    }}>
      {/* <img> comum, não next/image: image_url é um campo de texto livre no
          admin (banners), qualquer host — next/image derruba a página
          inteira via error boundary quando o host não está em
          next.config.ts remotePatterns. Mesmo padrão documentado em
          components/home/TopSellersSection.tsx pro mesmo tipo de risco. */}
      <a href={safeLink} target="_blank" rel="noopener sponsored" style={{ display: 'block', width: '100%', height: '100%', position: 'relative' }}>
        <img
          src={imageUrl}
          alt={bannerName}
          // objectFit:'cover' presume que a imagem tem aspect-ratio parecido com o slot. Na época o
          // anuncio_sidebar renderizava numa faixa full-width fora da sidebar — hoje voltou a morar
          // dentro do AdSidebar (components/ads/AdSidebar.tsx, .sidebar-banner-fixed), mas 'contain'
          // continua valendo pra qualquer posição/slot: garante a imagem inteira sempre visível, sem
          // distorcer/cortar, não importa o aspect-ratio do slot ou da arte cadastrada.
          style={{ width: '100%', height: '100%', objectFit: 'contain', opacity: 0.85, transition: 'opacity 0.3s' }}
          onMouseOver={(e) => (e.currentTarget.style.opacity = '1')}
          onMouseOut={(e) => (e.currentTarget.style.opacity = '0.85')}
          loading="lazy"
          decoding="async"
        />
      </a>
    </div>
  );
}
