import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import Script from 'next/script';
import '../globals.css';
import { LangProvider } from '@/lib/idioma/lang-context';
import { getLocale } from '@/lib/idioma/locale-server';
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { AuthProvider } from '@/components/AuthProvider';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import { PwaPrompt } from '@/components/PwaPrompt';
import { CookieConsent } from '@/components/CookieConsent';
import { COOKIE_CONSENTIMENTO, validarConsentimento } from '@/lib/seguranca/cookie-consent';
import { CapacitorAuthBridge } from '@/components/CapacitorAuthBridge';
import { CommandPaletteLazy } from '@/components/CommandPaletteLazy';
import { NavigationProgress } from '@/components/NavigationProgress';
import { linhaDaEmpresa } from '@/lib/empresa';
import { createClient, getServerCategories, getServerAdsenseClientId, getDadosDaEmpresa } from '@/lib/supabase-server';
import { CategoriesProvider } from '@/lib/categories-context';
import { Inter, Sora } from 'next/font/google';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const sora = Sora({
  subsets: ['latin'],
  variable: '--font-sora',
  display: 'swap',
});

const METADATA_TRANSLATIONS = {
  pt: {
    title: { default: 'Tauze Class — Classificados do Agronegócio Mercosul', template: '%s | Tauze Class' },
    description: 'Tauze Class — Portal de classificados do agronegócio do Mercosul. Compre e venda animais, insumos, máquinas e imóveis rurais no Brasil, Argentina, Paraguai e Uruguai.',
    keywords: ['classificados agronegócio', 'venda animais', 'bovinos', 'equinos', 'máquinas agrícolas', 'imóveis rurais', 'mercosul'],
    ogTitle: 'Tauze Class — Classificados do Agronegócio Mercosul',
    ogDescription: 'Portal de classificados do agronegócio do Mercosul. Bovinos, equinos, máquinas, insumos e imóveis rurais.',
    ogImageAlt: 'Tauze Class — Classificados do Agronegócio',
    locale: 'pt_BR',
    twitterTitle: 'Tauze Class — Classificados do Agronegócio',
    twitterDescription: 'Compre e venda nos classificados agro do Mercosul.',
  },
  es: {
    title: { default: 'Tauze Class — Clasificados del Agronegocio Mercosur', template: '%s | Tauze Class' },
    description: 'Tauze Class — Portal de clasificados del agronegocio del Mercosur. Compra y vende animales, insumos, maquinaria e inmuebles rurales en Brasil, Argentina, Paraguay y Uruguay.',
    keywords: ['clasificados agronegocio', 'venta animales', 'bovinos', 'equinos', 'maquinaria agrícola', 'inmuebles rurales', 'mercosur'],
    ogTitle: 'Tauze Class — Clasificados del Agronegocio Mercosur',
    ogDescription: 'Portal de clasificados del agronegocio del Mercosur. Bovinos, equinos, maquinaria, insumos e inmuebles rurales.',
    ogImageAlt: 'Tauze Class — Clasificados del Agronegocio',
    locale: 'es_AR',
    twitterTitle: 'Tauze Class — Clasificados del Agronegocio',
    twitterDescription: 'Compra y vende en los clasificados agro del Mercosur.',
  },
} as const;


export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale();
  const m = METADATA_TRANSLATIONS[lang];
  // BUG CRÍTICO CORRIGIDO (migração de SEO): canonical era SEMPRE a raiz em
  // PT, mesmo quando a requisição era /es (a variante em ES "canonicalizava"
  // pra si mesma incorretamente, contradizendo o próprio hreflang logo
  // abaixo). Agora é auto-referente por locale, e alternates.languages
  // aponta pra URL REAL de cada idioma (/ e /es) — antes disso não existia
  // URL nenhuma em ES pra declarar, só o x-default fazia sentido.
  const canonicalUrl = `${SITE_URL}${localizedPath('/', lang)}`;

  return {
    title: m.title,
    description: m.description,
    keywords: [...m.keywords],
    robots: { index: true, follow: true },
    openGraph: {
      type: 'website',
      title: m.ogTitle,
      description: m.ogDescription,
      url: canonicalUrl,
      // Fallback temporário — ainda não existe uma imagem de marca 1200x630
      // dedicada (og-home.jpg nunca existiu em public/assets/). Usa o mesmo
      // fallback já estabelecido em components/ads/AdGallery.tsx e
      // app/(public)/anuncio/[id]/page.tsx até haver um asset de OG real.
      images: [{ url: `${SITE_URL}/assets/hero_farm.webp`, width: 1200, height: 630, alt: m.ogImageAlt }],
      locale: m.locale,
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      siteName: 'Tauze Class',
    },
    twitter: {
      card: 'summary_large_image',
      title: m.twitterTitle,
      description: m.twitterDescription,
      images: [`${SITE_URL}/assets/hero_farm.webp`],
    },
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, '/'),
    },
    manifest: '/manifest.json',
    icons: {
      icon: [{ url: '/api/favicon', type: 'image/png' }],
      apple: '/icon-192.svg',
      shortcut: '/api/favicon',
    },
    // BUG CORRIGIDO (auditoria de SEO, 2ª rodada): nenhuma verificação do
    // Google Search Console (nem Bing) existia no código — a propriedade
    // do site não tinha como ser comprovada via meta tag, bloqueando o
    // envio do sitemap.xml e o acesso aos relatórios de indexação/cobertura.
    // Lê de env var — sem valor configurado, o campo de Metadata do Next
    // sai vazio (não gera <meta> nenhuma), então isso é um no-op até
    // alguém colar o código real de verificação nas envs de produção.
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION ? {
      verification: {
        ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } : {}),
        ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION ? { other: { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION } } : {}),
      },
    } : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#16A34A',
};

const LAYOUT_TRANSLATIONS = {
  pt: { skipToContent: 'Pular para o conteúdo principal' },
  es: { skipToContent: 'Saltar al contenido principal' },
} as const;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const tcLang = await getLocale();
  const lt = LAYOUT_TRANSLATIONS[tcLang];

  // Ler nonce gerado pelo proxy para usar nos scripts inline
  const headersList = await headers();
  const nonce = headersList.get('x-nonce') || '';
  const escolhaDeCookies = validarConsentimento((await cookies()).get(COOKIE_CONSENTIMENTO)?.value);

  const supabase = await createClient();

  // BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24):
  // getUser() sempre faz um round-trip de rede pro Supabase Auth pra
  // revalidar o JWT — rodando em TODA página pública, pra todo visitante.
  // O proxy.ts já validou a mesma sessão localmente via getClaims() (JWT
  // ES256, sem ida de rede — ver proxy.ts:658-663), e este layout duplicava
  // esse trabalho do zero. Troca pro mesmo padrão do proxy: getClaims() aqui
  // também valida local. Junto disso, as 3 buscas independentes (sessão,
  // categorias, config do AdSense) agora rodam em paralelo em vez de
  // sequenciais — cada uma delas era um round-trip somado ao TTFB de toda
  // página pública.
  const [claimsResult, serverCategories, adsenseClientId, empresa] = await Promise.all([
    supabase.auth.getClaims(),
    getServerCategories(),
    // GAP FECHADO (achado ao vivo pelo usuário, conta AdSense recém-criada
    // pedindo verificação de propriedade do site): é um passo DIFERENTE de
    // configurar onde os anúncios aparecem (aba Publicidade em /admin/
    // configuracoes, ver AdBanner.tsx) — o Google precisa achar este script
    // exato dentro de <head></head>, em toda página, ANTES de aprovar a
    // conta, independente de existir algum <ins class="adsbygoogle"> na
    // página ou não. Mesma chave platform_settings.adsense_client_id (não é
    // segredo — client id do AdSense é público por definição, sai no HTML
    // de qualquer jeito) alimenta os dois usos. Cacheada (ver
    // getServerAdsenseClientId em lib/supabase-server.ts) — não precisa
    // bater no banco a cada request pra um valor que quase nunca muda.
    getServerAdsenseClientId(),
    getDadosDaEmpresa(),
  ]);

  const claims = claimsResult.data?.claims as { sub?: string; email?: unknown; user_metadata?: { name?: string; display_name?: string } } | undefined;
  const isLogged = !!claims?.sub;

  let userInitials = '';
  if (claims) {
    const meta = (claims.user_metadata as { name?: string; display_name?: string } | undefined) || {};
    const email = typeof claims.email === 'string' ? claims.email : undefined;
    const name = meta.name || meta.display_name || email?.split('@')[0] || 'U';
    userInitials = String(name).split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();
  }

  return (
    <html lang={tcLang === 'es' ? 'es' : 'pt-BR'} className={isLogged ? 'user-logged-in' : ''}>
      <head>
        {/* Preconnects — elimina latência de handshake TLS */}
        <link rel="preconnect" href={process.env.NEXT_PUBLIC_SUPABASE_URL} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://ipapi.co" />
        <link rel="dns-prefetch" href="https://flagcdn.com" />
        {/* PWA */}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Tauze Class" />
        {/* Prova de propriedade do AdSense por meta tag (método oficial do
            Google): não grava cookie nem carrega script. O script em si só
            entra depois do aceite, em CookieConsent. */}
        {adsenseClientId && <meta name="google-adsense-account" content={adsenseClientId} />}
      </head>
      <body className={`antialiased ${inter.variable} ${sora.variable}`}>
        <LangProvider initialLang={tcLang}>
          <CategoriesProvider categories={serverCategories}>
            <AuthProvider>
              <ConfirmProvider>
                <a href="#main-content" className="skip-to-content" style={{
                  position: 'absolute',
                  top: 0,
                  left: '0',
                  background: '#000',
                  color: 'white',
                  padding: '8px',
                  zIndex: 100000,
                  transition: 'transform 0.2s'
                }}>
                  {lt.skipToContent}
                </a>
                <NavigationProgress />
                <CommandPaletteLazy />
                <Header initialIsLoggedIn={isLogged} initialUserInitials={userInitials} />
                <main id="main-content">{children}</main>
                <Footer empresa={empresa ? linhaDaEmpresa(empresa) : null} />
                <PwaPrompt />
                <CookieConsent
                  adsenseClientId={adsenseClientId}
                  gaId={process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID}
                  nonce={nonce}
                  escolhaInicial={escolhaDeCookies}
                />
                <CapacitorAuthBridge />
              </ConfirmProvider>
            </AuthProvider>
          </CategoriesProvider>
        </LangProvider>
        {/* Service Worker — nonce necessário para CSP nonce-based */}
        <Script
          id="sw-registration"
          strategy="afterInteractive"
          nonce={nonce}
          dangerouslySetInnerHTML={{
            // Comentários ficam aqui, fora do texto: dentro dele iam no HTML de toda página.
            // BUG CORRIGIDO (achado ao vivo pelo usuário em produção,
            // 2026-09-02): depois de um deploy, uma aba que já estava
            // aberta continua rodando o JS/HTML da versão ANTERIOR —
            // navegação (Link, window.location.href) tentava buscar
            // pedaços de uma build que a Vercel não serve mais,
            // aparecendo como ERR_FAILED, obrigando o usuário a
            // descobrir sozinho que precisava dar um hard refresh.
            // 'controllerchange' dispara quando o Service Worker ATIVO
            // desta aba é substituído por um novo (skipWaiting +
            // clients.claim, já configurados em sw.js, fazem isso
            // acontecer assim que o novo SW termina de instalar) — o
            // sinal mais confiável de "existe uma build mais nova no
            // ar" sem precisar de polling. 'hadController' evita
            // recarregar na PRIMEIRA ativação de uma aba nova (toda
            // aba nova ganha um controller pela primeira vez via
            // clients.claim(), o que também dispara este evento —
            // recarregar aí seria um refresh inútil pra quem acabou
            // de abrir o site).
            // strategy="afterInteractive" pode executar DEPOIS do evento
            // load. Nesse caso o listener nunca dispararia e o service
            // worker jamais era registrado — era o que acontecia aqui.
            // BUG CORRIGIDO (achado ao vivo depurando o seletor de
            // idioma): sw.js cacheia /_next/static/* em cache-first,
            // assumindo nome de arquivo com hash e conteúdo imutável —
            // premissa válida em produção (next build), mas NÃO em
            // next dev (Turbopack pode reusar a mesma URL de chunk
            // entre edições). Resultado: qualquer visitante que já
            // tivesse o SW registrado de uma sessão de dev anterior
            // continuava recebendo JS ANTIGO depois de uma correção de
            // código, mesmo com o servidor já recompilado — mascarando
            // o próprio fix sem erro nenhum visível. Fora de produção,
            // desregistra qualquer SW remanescente em vez de registrar
            // um novo.
            __html: `
              if ('serviceWorker' in navigator) {
                if (${process.env.NODE_ENV === 'production'}) {
                  var hadController = !!navigator.serviceWorker.controller;
                  var recarregandoPorSW = false;
                  navigator.serviceWorker.addEventListener('controllerchange', function() {
                    if (!hadController) { hadController = true; return; }
                    if (recarregandoPorSW) return;
                    recarregandoPorSW = true;
                    window.location.reload();
                  });
                  var registrarSW = function() {
                    navigator.serviceWorker.register('/sw.js')
                      .then(function(r) { console.log('[SW] Registrado:', r.scope); })
                      .catch(function(e) { console.warn('[SW] Falha:', e); });
                  };
                  if (document.readyState === 'complete') registrarSW();
                  else window.addEventListener('load', registrarSW);
                } else {
                  navigator.serviceWorker.getRegistrations().then(function(regs) {
                    regs.forEach(function(r) { r.unregister(); });
                  });
                }
              }
            `
          }}
        />
      </body>
    </html>
  );
}
