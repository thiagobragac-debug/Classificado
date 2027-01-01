'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState, useRef } from 'react';
import useSWR from 'swr';
import { useLang } from '@/lib/idioma/lang-context';
import { switchLocalePath, switchLocaleQuery, stripLocale, localizedPath } from '@/lib/idioma/locale';
import { getSupabase, getSession, contarNaoLidas, CHAVE_NAO_LIDAS } from '@/lib/supabase';
import { SECRET_SETTING_KEYS } from '@/lib/seguranca/secret-settings';
import type { Session } from '@supabase/supabase-js';

// ─── Sanitiza URL do logo (mesmo critério do main.js original) ────────────────
function sanitizeLogoUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'data:'].includes(parsed.protocol)) return null;
    if (parsed.protocol === 'data:' && !url.startsWith('data:image/')) return null;
    return url;
  } catch {
    // URL relativa/inválida (sem esquema reconhecível pelo parser) — mesmo
    // critério do Footer.tsx: sem allowlist de protocolo pra confirmar,
    // não aceita o valor bruto (bloqueava só 'javascript' via blocklist,
    // que bypassa com maiúsculas, espaço/tab inicial etc.).
    return null;
  }
}

// ─── Sanitiza cor CSS (mesmo critério do main.js original) ───────────────────
function sanitizeCssColor(value: string | null): string | null {
  if (typeof value !== 'string') return null;
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*[\d.]+)?\s*\)$/.test(value)) return value;
  return null;
}

const TRANSLATIONS = {
  pt: {
    tagline: 'Classificados Agro',
    homeAria: 'Tauze Class — Início',
    navAria: 'Menu principal',
    mobileNavAria: 'Menu mobile',
    myMessages: 'Minhas Mensagens',
    unread: '{n} mensagens não lidas',
    myAccountAria: 'Minha conta',
    myPanel: 'Meu Painel',
    myAds: 'Meus Anúncios',
    mySubscription: 'Minha Assinatura',
    signOut: 'Sair da Conta',
    user: 'Usuário',
    premiumUser: 'Usuário Premium',
    langGroupAria: 'Selecionar idioma',
    closeMenu: 'Fechar menu',
    openMenu: 'Abrir menu',
    myAccountMobile: 'Minha Conta',
    createAccount: 'Criar conta',
    favorites: 'Favoritos',
    help: 'Ajuda',
  },
  es: {
    tagline: 'Clasificados Agro',
    homeAria: 'Tauze Class — Inicio',
    navAria: 'Menú principal',
    mobileNavAria: 'Menú móvil',
    myMessages: 'Mis Mensajes',
    unread: '{n} mensajes sin leer',
    myAccountAria: 'Mi cuenta',
    myPanel: 'Mi Panel',
    myAds: 'Mis Anuncios',
    mySubscription: 'Mi Suscripción',
    signOut: 'Cerrar Sesión',
    user: 'Usuario',
    premiumUser: 'Usuario Premium',
    langGroupAria: 'Seleccionar idioma',
    closeMenu: 'Cerrar menú',
    openMenu: 'Abrir menú',
    myAccountMobile: 'Mi Cuenta',
    createAccount: 'Crear cuenta',
    favorites: 'Favoritos',
    help: 'Ayuda',
  },
} as const;

export default function Header({ 
  initialIsLoggedIn = false,
  initialUserInitials = ''
}: { 
  initialIsLoggedIn?: boolean;
  initialUserInitials?: string;
} = {}) {
  const pathname = usePathname();
  // usePathname() nesta versão do Next.js devolve o path CRU visto pelo navegador (com o prefixo /es
  // quando presente), não o path reescrito internamente — todo `pathname?.startsWith('/rota')' abaixo
  // comparava contra um path SEM prefixo, então nunca batia pra quem estava em /es/algo. Efeito
  // visível: o Header inteiro (nav completa) aparecia por cima do layout dedicado de /login quando o
  // idioma era espanhol (checagem `startsWith('/login')` nunca via `/es/login` como login), e o
  // destaque do link ativo no menu também ficava sempre apagado em qualquer página servida em /es/*.
  // `stripLocale` (mesmo helper que já resolve o seletor de idioma logo abaixo) normaliza antes de
  // comparar.
  const effectivePathname = pathname ? stripLocale(pathname) : pathname;
  const searchParamsForLang = useSearchParams();
  const { lang, t } = useLang();
  const tt = TRANSLATIONS[lang];
  // LENTIDÃO Os links do menu eram sempre sem prefixo ('/listagem', '/eventos'...). Pra quem navega em
  // espanhol o proxy.ts respondia 307 → /es/... a CADA clique (duas idas ao servidor por navegação).
  // Com o prefixo já no href a navegação vai direto. /painel fica de fora de propósito: o proxy não
  // prefixa /painel, /admin nem /auth.
  const L = (path: string) => localizedPath(path, lang);
  // usePathname() nunca inclui querystring — preserva ela via useSearchParams() (hidrata igual no
  // server/client, diferente de window.location), senão trocar de idioma no meio de uma busca/filtro
  // (?categoria=X) perderia o filtro ativo. switchLocaleQuery mescla esses parâmetros com o
  // `setLocale` que o proxy precisa pra resolver a troca de idioma de verdade (ver comentário em
  // lib/idioma/locale.ts).
  const currentSearch = searchParamsForLang.toString();
  const ptHref = switchLocalePath(pathname, 'pt') + switchLocaleQuery('pt', currentSearch);
  const esHref = switchLocalePath(pathname, 'es') + switchLocaleQuery('es', currentSearch);

  // ─── All hooks must be declared unconditionally before any early return ──
  const [scrolled, setScrolled]         = useState(false);
  const [mobileOpen, setMobileOpen]     = useState(false);
  const [isLoggedIn, setIsLoggedIn]     = useState(initialIsLoggedIn);
  const [userInitials, setUserInitials] = useState(initialUserInitials);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [userSession, setUserSession]   = useState<Session | null>(null);
  const userMenuRef                     = useRef<HTMLDivElement>(null);
  // Contador de mensagens não lidas. Consulta leve a cada minuto (pausa com a aba
  // oculta) em vez de uma conexão em tempo real por visitante logado.
  const userId: string | undefined = userSession?.user?.id;
  const { data: naoLidas = 0 } = useSWR(
    userId ? [CHAVE_NAO_LIDAS, userId] : null,
    () => contarNaoLidas(userId!),
    { refreshInterval: 60000, shouldRetryOnError: false },
  );
  const rotuloNaoLidas = naoLidas > 9 ? '9+' : String(naoLidas);

  // Logo e cor dinâmicos (buscados do admin / platform_settings)
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const logoMarkRef           = useRef<HTMLDivElement>(null);
  const dynStyleRef           = useRef<HTMLStyleElement | null>(null);

  // ─── applyDynamicSettings ────────────────────────────────────────────────
  const applyDynamicSettings = () => {
    const rawLogo     = localStorage.getItem('tc_logo_url');
    // O admin (app/(admin)/admin/configuracoes) salva e o syncPlatformSettings abaixo espelha no
    // localStorage sob a chave 'primary_color' (nome da linha em platform_settings), nunca
    // 'tc_primary_color'. Com o nome errado aqui, rawColor era sempre null e a cor primária definida
    // no admin nunca era aplicada ao site.
    const rawColor    = localStorage.getItem('primary_color');
    const safeLogoUrl = sanitizeLogoUrl(rawLogo);

    setLogoUrl(safeLogoUrl);

    // Cor primária dinâmica
    const primaryColor = sanitizeCssColor(rawColor);
    if (primaryColor) {
      if (!dynStyleRef.current) {
        const s = document.createElement('style');
        s.id = 'tc-dynamic-colors';
        document.head.appendChild(s);
        dynStyleRef.current = s;
      }
      dynStyleRef.current.textContent =
        `:root { --clr-primary: ${primaryColor} !important; --clr-primary-mid: ${primaryColor} !important; }`;
    }
  };

  // ─── syncPlatformSettings — busca do Supabase e salva no localStorage ────
  const syncPlatformSettings = async () => {
    try {
      // No máximo 1 sincronização a cada 5 min por aba: a resposta traz todas
      // as configurações públicas (inclusive o logo embutido em base64) e
      // era baixada de novo a cada carregamento de página.
      try {
        const ultima = Number(sessionStorage.getItem('tc_settings_sync_em') || 0);
        if (Date.now() - ultima < 5 * 60 * 1000) return;
        sessionStorage.setItem('tc_settings_sync_em', String(Date.now()));
      } catch {
        // sessionStorage indisponível (modo restrito): sincroniza sempre.
      }
      const sb = getSupabase();
      // select('*') aqui devolvia TODAS as colunas de platform_settings pra quem tem is_admin=true via
      // RLS — incluindo os segredos dos 4 gateways de pagamento (stripe/mp/pagarme/asaas) — e o código
      // gravava cada key/value retornado direto no localStorage sem filtro nenhum, ao contrário de
      // app/api/admin/settings/route.ts, que já tem essa proteção. O logout não limpa localStorage,
      // então os segredos ficavam expostos a qualquer script da página (inclusive XSS)
      // indefinidamente, mesmo depois do admin sair da conta. Agora as linhas secretas são excluídas
      // já na query (nunca chegam ao navegador) e, por segurança extra, filtradas de novo antes de
      // gravar.
      const { data, error } = await sb
        .from('platform_settings')
        .select('key, value')
        .not('key', 'in', `(${SECRET_SETTING_KEYS.join(',')})`);
      if (!error && data && data.length > 0) {
        let changed = false;
        data.forEach((s: { key: string; value: string }) => {
          if ((SECRET_SETTING_KEYS as readonly string[]).includes(s.key)) return;
          if (localStorage.getItem(s.key) !== s.value) {
            localStorage.setItem(s.key, s.value);
            changed = true;
          }
        });
        if (changed) applyDynamicSettings();
      }
    } catch (err) {
      console.error('[TC] syncPlatformSettings error:', err);
    }
  };

  useEffect(() => {
    const closeUserMenu = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeUserMenu);
    return () => document.removeEventListener('mousedown', closeUserMenu);
  }, []);

  // Esc fecha o menu aberto e devolve o foco ao botão que o abriu.
  useEffect(() => {
    if (!mobileOpen && !userMenuOpen) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      document.querySelector<HTMLElement>(userMenuOpen ? '#header-avatar' : '.hamburger')?.focus();
      setMobileOpen(false);
      setUserMenuOpen(false);
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [mobileOpen, userMenuOpen]);

  useEffect(() => {
    // Autenticação
    getSession().then(session => {
      setIsLoggedIn(!!session);
      setUserSession(session);
      if (session) {
        const ini = localStorage.getItem('tc_user_initials');
        if (ini) {
          setUserInitials(ini);
        } else {
          const email = session.user.email || '';
          const name = session.user.user_metadata?.name || session.user.user_metadata?.display_name || email.split('@')[0] || 'U';
          const initials = name.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();
          setUserInitials(initials);
          localStorage.setItem('tc_user_initials', initials);
        }
      }
    });

    // Aplica configurações salvas localmente (rápido, sem rede)
    applyDynamicSettings();

    // Sincroniza do Supabase em background (mesmo comportamento do original)
    syncPlatformSettings();

    // Scroll listener
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Aqui havia um efeito que, quando o logo do admin carregava, apagava do <head> todos os <link
  // rel="icon"> /<link rel="shortcut icon"> e criava um novo na mão. Só que esses <link> são do React
  // (vêm de `metadata.icons` em app/(public)/layout.tsx; no React 19 são "hoistables" com dono). Na
  // navegação seguinte o React ia remover os <link> da página anterior, chamava
  // `link.parentNode.removeChild(link)` com parentNode já nulo e estourava "Cannot read properties of
  // null (reading 'removeChild')" no meio do commit: a URL mudava, a tela ficava presa na página
  // antiga, e dali em diante todo clique virava recarga completa. Acontecia sempre que o logo chegava
  // DEPOIS da hidratação — ou seja, na primeira visita de todo navegador (localStorage vazio → espera
  // o Supabase responder), em aba anônima e em aparelho novo. Era a mesma classe de erro atribuída ao
  // Service Worker em 2026-09-02 (ver public/sw.js).
  //
  // O efeito também era redundante: /api/favicon (já declarado em
  // metadata.icons) lê o mesmo platform_settings.tc_logo_url e devolve o
  // logo do admin. NÃO recriar manipulação manual de <link>/<meta>/<title>
  // no <head> — o que vem de `metadata` pertence ao React.

  // Fecha o menu mobile ao navegar
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  // ─── Early returns AFTER all hooks (Rules of Hooks) ─────────────────────
  if (effectivePathname?.startsWith('/admin')) return null;
  if (effectivePathname?.startsWith('/login')) return null;

  const isActive = (href: string) => effectivePathname === href || effectivePathname?.startsWith(href + '/');

  const blocos: { href: string; rotulo: string; icone: React.ReactNode; ativo?: boolean; aoVivo?: boolean; aoTocar?: () => void }[] = [
    { href: L('/'), rotulo: t('nav_home'), ativo: effectivePathname === '/', icone: <><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-7h6v7"/></> },
    { href: L('/listagem'), rotulo: t('nav_ads'), ativo: isActive('/listagem'), icone: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><path d="M7.5 7.5h.01"/></> },
    { href: L('/eventos'), rotulo: t('nav_events'), ativo: isActive('/eventos'), icone: <><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></> },
    { href: L('/leiloes'), rotulo: t('nav_auctions'), ativo: isActive('/leiloes'), aoVivo: true, icone: <><path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/></> },
    isLoggedIn
      ? { href: '/painel#favorites', rotulo: tt.favorites, aoTocar: () => window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'favorites' })), icone: <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/> }
      : { href: L('/planos'), rotulo: t('nav_plans'), ativo: isActive('/planos'), icone: <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1z"/> },
    { href: L('/institucional') + '?page=ajuda', rotulo: tt.help, icone: <><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></> },
  ];

  // ─── Estilo do logo-mark (imagem ou gradiente CSS) ───────────────────────
  const logoMarkStyle = logoUrl ? {
    backgroundImage: `url('${logoUrl}')`,
    backgroundSize: 'contain',
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'center',
    backgroundColor: 'transparent',
  } : undefined;

  return (
    <>
      {/* ─── HEADER ─────────────────────────────── */}
      <header className={`site-header${scrolled ? ' scrolled' : ''}`} role="banner">
        <div className="container header-inner">

          <Link href={L('/')} className="logo" aria-label={tt.homeAria}>
            <div className="logo-mark" ref={logoMarkRef} style={logoMarkStyle}>
              {!logoUrl && 'TC'}
            </div>
            <div className="logo-text">
              <span className="logo-name">Tauze Class</span>
              <span className="logo-tagline">{tt.tagline}</span>
            </div>
          </Link>

          <nav className="header-nav" role="navigation" aria-label={tt.navAria}>
            <Link href={L('/')}          className={isActive('/') && effectivePathname === '/' ? 'active' : ''}>{t('nav_home')}</Link>
            <Link href={L('/listagem')}  className={isActive('/listagem') ? 'active' : ''}>{t('nav_ads')}</Link>
            <Link href={L('/eventos')}   className={isActive('/eventos') ? 'active' : ''}>{t('nav_events')}</Link>
            <Link href={L('/leiloes')}   className={`nav-live${isActive('/leiloes') ? ' active' : ''}`}>
              <span className="live-indicator"></span>
              <span>{t('nav_auctions')}</span>
            </Link>
            {!isLoggedIn && (
              <Link href={L('/planos')} className={isActive('/planos') ? 'active' : ''}>{t('nav_plans')}</Link>
            )}
            <div className="auth-wrapper">
              {isLoggedIn ? (
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '16px' }}>
                  <Link href="/painel#messages" title={tt.myMessages}
                    onClick={() => window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'messages' }))}
                    style={{
                      position: 'relative', cursor: 'pointer', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', width: 42, height: 42, borderRadius: '50%',
                      background: '#f8fafc', transition: 'background 0.2s, box-shadow 0.2s',
                      border: '1px solid #e2e8f0', textDecoration: 'none'
                    }}
                    onMouseOver={e => e.currentTarget.style.background = '#f1f5f9'}
                    onMouseOut={e => e.currentTarget.style.background = '#f8fafc'}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transition: 'stroke 0.2s, transform 0.2s' }}>
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>
                    </svg>
                    {naoLidas > 0 && (
                      <span data-testid="nao-lidas" aria-label={tt.unread.replace('{n}', String(naoLidas))} style={{
                        position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, padding: '0 5px',
                        borderRadius: 10, background: '#dc2626', color: '#fff', border: '2px solid #fff',
                        fontSize: '0.68rem', fontWeight: 700, lineHeight: 1,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>{rotuloNaoLidas}</span>
                    )}
                  </Link>
                  <div ref={userMenuRef} style={{ position: 'relative' }}>
                    <button id="header-avatar" aria-label={tt.myAccountAria} aria-expanded={userMenuOpen}
                      onClick={() => setUserMenuOpen(!userMenuOpen)}
                      onMouseOver={e => { e.currentTarget.style.transform = 'scale(1.08) translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 14px rgba(22, 163, 74, 0.35)'; }}
                      onMouseOut={e => { e.currentTarget.style.transform = 'scale(1) translateY(0)'; e.currentTarget.style.boxShadow = '0 4px 10px rgba(22, 163, 74, 0.25)'; }}
                      style={{
                        display: 'flex', width: 42, height: 42, borderRadius: '50%',
                        background: 'linear-gradient(135deg, var(--clr-primary), #0ea5e9)', color: 'white',
                        alignItems: 'center', justifyContent: 'center',
                        fontWeight: 700, fontSize: '1rem', border: '2px solid #fff', cursor: 'pointer',
                        boxShadow: '0 4px 10px rgba(22, 163, 74, 0.25)',
                        transition: 'all .3s cubic-bezier(0.4, 0, 0.2, 1)', userSelect: 'none'
                      }}>
                      {userInitials || 'U'}
                    </button>
                    {userMenuOpen && (
                      <div className="header-user-dropdown"
                        onMouseLeave={() => setUserMenuOpen(false)}
                        style={{
                          position: 'absolute', top: 'calc(100% + 12px)', right: 0,
                          width: 240, background: '#fff', borderRadius: 16,
                          boxShadow: '0 10px 40px rgba(0,0,0,0.12)', border: '1px solid rgba(0,0,0,0.06)',
                          display: 'flex', flexDirection: 'column', padding: 8, zIndex: 1000,
                          animation: 'fadeIn 0.2s ease'
                        }}>
                        <div style={{ padding: '12px 16px', marginBottom: 8, borderBottom: '1px solid rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ fontWeight: 700, color: 'var(--clr-heading)', fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {userSession?.user?.user_metadata?.name || userSession?.user?.user_metadata?.display_name || userSession?.user?.email?.split('@')[0] || tt.user}
                          </span>
                          <span style={{ fontSize: '0.8rem', color: 'var(--clr-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {userSession?.user?.email || tt.premiumUser}
                          </span>
                        </div>
                        <Link href="/painel" onClick={() => { setUserMenuOpen(false); window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'ads' })) }} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', color: 'var(--clr-text)', textDecoration: 'none', fontSize: '0.92rem', borderRadius: 10, fontWeight: 600 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}><rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/></svg>
                          <span>{tt.myPanel}</span>
                        </Link>
                        <Link href="/painel#ads" onClick={() => { setUserMenuOpen(false); window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'ads' })) }} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', color: 'var(--clr-text)', textDecoration: 'none', fontSize: '0.92rem', borderRadius: 10, fontWeight: 600 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                          <span>{tt.myAds}</span>
                        </Link>
                        <Link href="/painel#messages" onClick={() => { setUserMenuOpen(false); window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'messages' })) }} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', color: 'var(--clr-text)', textDecoration: 'none', fontSize: '0.92rem', borderRadius: 10, fontWeight: 600 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                          <span>{tt.myMessages}</span>
                        </Link>
                        <Link href="/painel#billing" onClick={() => { setUserMenuOpen(false); window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'billing' })) }} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', color: 'var(--clr-text)', textDecoration: 'none', fontSize: '0.92rem', borderRadius: 10, fontWeight: 600 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
                          <span>{tt.mySubscription}</span>
                        </Link>
                        <div style={{ height: 1, background: 'rgba(0,0,0,0.06)', margin: '4px 8px' }}></div>
                        <button onClick={async () => {
                          setUserMenuOpen(false);
                          // Defesa em profundidade: limpa qualquer resíduo de
                          // chave secreta que possa ter sido gravado antes
                          // desta correção (ou por algum bug futuro).
                          SECRET_SETTING_KEYS.forEach(k => localStorage.removeItem(k));
                          // Mesmo que logout() de lib/supabase.ts: sem isto, o
                          // próximo usuário neste navegador via as iniciais do
                          // anterior no avatar e herdava os favoritos locais.
                          ['tc_favorites', 'tc_user_initials', 'tc_user_id'].forEach(k => localStorage.removeItem(k));
                          await getSupabase().auth.signOut();
                          window.location.assign(L('/login'));
                        }}
                          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', color: '#DC2626', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '0.92rem', borderRadius: 10, fontWeight: 600 }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.8 }}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                          <span>{tt.signOut}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <Link href={L('/login')}>{t('nav_login')}</Link>
              )}
            </div>
          </nav>

          <div className="lang-toggle" role="group" aria-label={tt.langGroupAria}>
            {/* Estes dois eram <Link> do Next (navegação client-side). O destino final de
                setLocale=pt/es é sempre o MESMO pathname que o usuário já está vendo (proxy.ts só
                troca o cookie tc_lang e redireciona de volta pra cá) — confirmado ao vivo que o
                Next busca o RSC novo (request _rsc de fato sai e volta 200 com o HTML no idioma
                certo), mas o client router não repinta a página porque o pathname não mudou.
                Resultado: o clique "não fazia nada" — cookie e URL certos, conteúdo visível preso
                no idioma antigo. `<a>` puro força navegação de página inteira (o browser segue o
                redirect 307 do proxy.ts como uma requisição nova de verdade), que é exatamente o
                que trocar de idioma precisa. */}
            <a data-lang="pt" href={ptHref} className={lang === 'pt' ? 'active' : ''} aria-label="Português">PT</a>
            <a data-lang="es" href={esHref} className={lang === 'es' ? 'active' : ''} aria-label="Español">ES</a>
          </div>

          <Link href={L('/anunciar')} className="btn-anunciar-header" id="btn-post-header">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            <span className="btn-anunciar-full">{t('btn_post')}</span>
            {/* Versão curta ("Anunciar", sem "Grátis") só aparece em telas bem
                estreitas (ver @media max-width:480px em globals.css) — troca o
                ícone sozinho (ambíguo, achado ao vivo pelo usuário) sem
                estourar a largura do header como o texto completo estourava. */}
            <span className="btn-anunciar-short">{t('btn_post_short')}</span>
          </Link>

          <button
            className={`hamburger${mobileOpen ? ' open' : ''}`}
            aria-label={(mobileOpen ? tt.closeMenu : tt.openMenu) + (naoLidas > 0 ? ` (${tt.unread.replace('{n}', String(naoLidas))})` : '')}
            style={{ position: 'relative' }}
            aria-expanded={mobileOpen}
            aria-controls="mobile-menu"
            onClick={() => setMobileOpen(!mobileOpen)}
          >
            <span></span><span></span><span></span>
            {/* <i> e não <span>: .hamburger span estiliza as três barras. */}
            {naoLidas > 0 && !mobileOpen && (
              <i data-testid="nao-lidas-menu" aria-hidden="true" style={{ position: 'absolute', top: 6, right: 4, width: 11, height: 11, borderRadius: '50%', background: '#dc2626', border: '2px solid #fff' }} />
            )}
          </button>
        </div>
      </header>

      {/* ─── MOBILE MENU ─────────────────────────── */}
      {/* Tocar fora fecha, sem acionar o que está por baixo. Esc e o próprio botão também fecham. */}
      {mobileOpen && <div className="mobile-menu-fundo" aria-hidden="true" onClick={() => setMobileOpen(false)} />}
      {/* Fecha com qualquer toque aqui dentro: no espaço vazio e nos links da página em que já se está
          (o endereço não muda, e o efeito acima não rodava). */}
      <nav className={`mobile-menu${mobileOpen ? ' open' : ''}`} id="mobile-menu" aria-label={tt.mobileNavAria} onClick={() => setMobileOpen(false)}>
        {/* A conta vem primeiro e em botão: no fim da lista, com a mesma cara dos outros itens, custava achar. */}
        <div className="mobile-menu-conta">
          {isLoggedIn ? (
            <>
              <Link href="/painel" className="btn-login-mobile">{tt.myAccountMobile}</Link>
              <Link href="/painel#messages" className="btn-conta-secundario" onClick={() => window.dispatchEvent(new CustomEvent('painel:switchtab', { detail: 'messages' }))}>
                {tt.myMessages}
                {naoLidas > 0 && (
                  <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 11, background: '#dc2626', color: '#fff', fontSize: '0.75rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{rotuloNaoLidas}</span>
                )}
              </Link>
            </>
          ) : (
            <>
              <Link href={L('/login')} className="btn-login-mobile">{t('nav_login')}</Link>
              <Link href={`${L('/login')}?mode=register`} className="btn-conta-secundario">{tt.createAccount}</Link>
            </>
          )}
        </div>
        {/* Mesmos blocos do menu do painel (painel.module.css, .sidebarBtn no celular). */}
        <div className="menu-blocos">
          {blocos.map(b => (
            <Link key={b.href} href={b.href} className={`menu-bloco${b.ativo ? ' active' : ''}${b.aoVivo ? ' menu-bloco-ao-vivo' : ''}`} aria-current={b.ativo ? 'page' : undefined} onClick={b.aoTocar}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{b.icone}</svg>
              <span>{b.rotulo}</span>
              {b.aoVivo && <span className="live-indicator" aria-hidden="true"></span>}
            </Link>
          ))}
        </div>
        {/* O toggle de idioma do header (.lang-toggle logo acima) some no mobile via CSS, sem
            nenhum substituto aqui dentro — usuário mobile ficava sem NENHUMA forma de trocar de
            idioma nas páginas que usam este Header. */}
        <div className="lang-toggle" role="group" aria-label={tt.langGroupAria} style={{ alignSelf: 'center', marginTop: 'var(--sp-1)' }}>
          {/* <a> puro de propósito, não <Link> — ver comentário no toggle
              do header acima (mesma navegação client-side "não fazia
              nada" quando o pathname final é igual ao atual). */}
          <a data-lang="pt" href={ptHref} className={lang === 'pt' ? 'active' : ''} aria-label="Português">PT</a>
          <a data-lang="es" href={esHref} className={lang === 'es' ? 'active' : ''} aria-label="Español">ES</a>
        </div>
      </nav>
    </>
  );
}
