'use client';

import React, { useState, useEffect, useRef } from 'react';
import { depoisDeFechar, janelaNoHistorico } from '@/lib/telas/voltar-fecha';
import dynamic from 'next/dynamic';
import useSWR, { mutate } from 'swr';
import { useRouter, useSearchParams } from 'next/navigation';
import { logout, getMyBilling, getSupabase, contarNaoLidas, CHAVE_NAO_LIDAS } from '@/lib/supabase';
import { useLang } from '@/lib/idioma/lang-context';
import styles from './painel.module.css';

import { MyAdsTab } from './_components/MyAdsTab';
import { MessagesTab } from './_components/MessagesTab';
import { FavoritesTab } from './_components/FavoritesTab';
import { BidsTab } from './_components/BidsTab';
import { ProfileTab } from './_components/ProfileTab';
import { BillingTab } from './_components/BillingTab';
import AvisoTermos from '@/components/AvisoTermos';
import { assinaturaParaTrocarCartao } from '@/lib/contas/assinatura-vencida';

// Só baixa o código da operadora quando a pessoa abre a janela.
const TrocarCartaoModal = dynamic(() => import('@/components/ui/TrocarCartaoModal'), { ssr: false });

type Tab = 'ads' | 'messages' | 'favorites' | 'bids' | 'profile' | 'billing';

const TRANSLATIONS = {
  pt: {
    myAds: 'Meus Anúncios', messages: 'Mensagens', favorites: 'Favoritos', bids: 'Meus lances',
    myProfile: 'Meu Perfil', billing: 'Assinatura e Faturas', logout: 'Sair',
    adsUsed: 'Anúncios usados', unlimited: 'Ilimitado',
    sections: 'Seções do painel',
    cancelledBanner: 'Assinatura não concluída. Você pode tentar novamente em Assinatura e Faturas.',
    successBanner: 'Assinatura ativada com sucesso! Seu plano já está ativo.',
    confirmingBanner: 'Pagamento enviado! Estamos confirmando com a operadora; seu plano é liberado em instantes.',
    close: 'Fechar',
    atrasoTitulo: 'O cartão recusou a cobrança da sua assinatura {plano}.',
    atrasoTexto: 'Troque o cartão para manter o plano.',
    atrasoBotao: 'Trocar cartão',
  },
  es: {
    myAds: 'Mis Anuncios', messages: 'Mensajes', favorites: 'Favoritos', bids: 'Mis pujas',
    myProfile: 'Mi Perfil', billing: 'Suscripción y Facturas', logout: 'Salir',
    adsUsed: 'Anuncios usados', unlimited: 'Ilimitado',
    sections: 'Secciones del panel',
    cancelledBanner: 'Suscripción no completada. Puedes intentarlo de nuevo en Suscripción y Facturas.',
    successBanner: '¡Suscripción activada con éxito! Tu plan ya está activo.',
    confirmingBanner: '¡Pago enviado! Lo estamos confirmando con el emisor; tu plan se activa en instantes.',
    close: 'Cerrar',
    atrasoTitulo: 'La tarjeta rechazó el cobro de tu suscripción {plano}.',
    atrasoTexto: 'Cambia la tarjeta para mantener el plan.',
    atrasoBotao: 'Cambiar tarjeta',
  },
};

// No celular o menu ocupa a tela inteira e o conteúdo da aba abre abaixo, fora
// da vista: o toque (ou o link do e-mail) parecia não fazer nada. Leva a tela
// até o conteúdo quando ele não está visível (no computador fica ao lado e
// nada se move).
const ABAS: Tab[] = ['ads', 'messages', 'favorites', 'bids', 'profile', 'billing']

function mostrarConteudo(tab: Tab) {
  requestAnimationFrame(() => {
    const painel = document.getElementById('panel-' + tab);
    if (!painel) return;
    const topo = painel.getBoundingClientRect().top;
    if (topo > window.innerHeight * 0.5 || topo < 0) {
      const semAnimacao = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // No celular as seções ficam acima do conteúdo: para nelas, com o conteúdo logo abaixo.
      const alvo = window.matchMedia('(max-width: 860px)').matches ? document.getElementById('painel-secoes') ?? painel : painel;
      alvo.scrollIntoView({ behavior: semAnimacao ? 'auto' : 'smooth', block: 'start' });
    }
  });
}

import type { UsuarioPainel } from './_components/ProfileTab'

interface PlanMetaPainel {
  label: string
  desc: string
  ads: number
  featured?: number
  unlimited: boolean
}

export default function PainelClient({ initialUser, initialStats, initialPlanMeta }: { initialUser: UsuarioPainel, initialStats: { total: number, active: number }, initialPlanMeta: PlanMetaPainel }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { lang } = useLang()
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt
  const [subscriptionSuccess, setSubscriptionSuccess] = useState<false | 'confirming' | 'active'>(false)
  const [checkoutCancelled, setCheckoutCancelled] = useState(false)
  const [trocandoCartao, setTrocandoCartao] = useState(false)
  // planMeta vem do servidor (page.tsx) só com a coluna PT (plans.name).
  // Busca aqui a linha correspondente em `plans` só pra pegar o name_es —
  // plano gratuito/PRO/Premium são poucas linhas, cacheáveis, sem custo de
  // um novo endpoint dedicado.
  const [planLabelEs, setPlanLabelEs] = useState<string | null>(null)

  // Sempre nasce em 'ads', igual ao servidor (fragmentos de URL nunca chegam
  // ao servidor, então ele não tem como saber qual aba a URL pedia). A
  // versão anterior lia window.location.hash direto no useState — parecia
  // funcionar, mas causava hydration mismatch toda vez que alguém abria
  // /painel#messages (ou qualquer link com hash) direto: o servidor
  // renderizava 'ads', o cliente já nascia em outra aba, e o React
  // descartava a árvore inteira pra regenerar do zero (visível como
  // "Hydration failed" no console, sem nenhum erro visual óbvio pro
  // usuário — mas gastando um render inteiro à toa).
  const [activeTab, setActiveTab] = useState<Tab>('ads');

  // Lê a hash da URL uma vez ao montar, pra abrir já na aba certa quando a
  // própria URL pedir uma (link externo, bookmark, F5) — sem quebrar a
  // hidratação, por isso é useEffect e não o useState acima.
  useEffect(() => {
    const hash = window.location.hash.replace('#', '') as Tab
    if (ABAS.includes(hash)) {
      setActiveTab(hash)
      mostrarConteudo(hash)
    }
  }, [])

  // Troca de aba pedida de FORA deste componente — hoje só o Header, nos
  // links "Minhas Mensagens"/"Meus Anúncios"/"Assinatura e Faturas". Esses
  // links usam next/link para /painel#hash: como a rota não muda (já
  // estamos em /painel), o React não remonta este componente, então o
  // useEffect acima nunca roda de novo. 'hashchange' não ajuda (o next/link
  // não dispara esse evento nativo) e nem dá pra confiar em
  // history.pushState/Navigation API — o Header dispara este evento próprio
  // no onClick como sinal direto, sem depender de nenhum mecanismo interno
  // do framework.
  useEffect(() => {
    const onSwitchTab = (e: Event) => {
      const tab = (e as CustomEvent<Tab>).detail
      if (ABAS.includes(tab)) {
        setActiveTab(tab)
        mostrarConteudo(tab)
      }
    }
    window.addEventListener('painel:switchtab', onSwitchTab)
    return () => window.removeEventListener('painel:switchtab', onSwitchTab)
  }, [])

  // Link do e-mail de cobrança recusada (/painel/cartao): abre direto na troca.
  useEffect(() => {
    if (searchParams.get('cartao') !== '1') return
    setActiveTab('billing')
    setTrocandoCartao(true)
    window.history.replaceState(null, '', window.location.pathname + '#billing')
  }, [searchParams])

  // Mesma chave da aba Assinatura e Faturas: uma consulta só.
  const { data: assinaturas } = useSWR(initialUser?.id ? ['myBilling', initialUser.id] : null, () => getMyBilling())
  const paraTroca = assinaturaParaTrocarCartao(assinaturas || [])
  const emAtraso = paraTroca && paraTroca.status !== 'active' ? paraTroca : null

  // Show success banner if redirected from checkout
  useEffect(() => {
    if (searchParams.get('subscribed') === '1') {
      setSubscriptionSuccess('confirming')
      // Remove param from URL without reload
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href)
        url.searchParams.delete('subscribed')
        window.history.replaceState(null, '', url.toString())
      }
      return
    }
    if (searchParams.get('cancelled') === '1') {
      setCheckoutCancelled(true)
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href)
        url.searchParams.delete('cancelled')
        window.history.replaceState(null, '', url.toString())
      }
      const timer = setTimeout(() => setCheckoutCancelled(false), 6000)
      return () => clearTimeout(timer)
    }
  }, [searchParams])

  // O gateway cobra na hora, mas o plano só é liberado quando a confirmação dele
  // (webhook) chega. Antes o painel dizia 'seu plano já está ativo' ao lado de
  // 'Grátis 0/3'. Agora confere a assinatura e só então afirma — e atualiza os
  // dados da tela. Efeito separado de searchParams: limpar o parâmetro da URL
  // cancelava o temporizador e o aviso nunca sumia sozinho.
  useEffect(() => {
    if (!subscriptionSuccess) return
    if (subscriptionSuccess === 'active') {
      const timer = setTimeout(() => setSubscriptionSuccess(false), 8000)
      return () => clearTimeout(timer)
    }
    let parado = false
    let tentativas = 0
    let timer: ReturnType<typeof setTimeout>
    const conferir = async () => {
      const { data } = await getSupabase().from('subscriptions').select('status')
        .eq('user_id', initialUser?.id).neq('status', 'switch_applied')
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (parado) return
      if (data?.status === 'active') {
        setSubscriptionSuccess('active')
        router.refresh()
      } else if (++tentativas < 40) {
        timer = setTimeout(conferir, 3000)
      }
    }
    conferir()
    return () => { parado = true; clearTimeout(timer) }
  }, [subscriptionSuccess, initialUser?.id, router])

  // planMeta vem do servidor só com o nome PT (plans.name) — busca a
  // tradução ES da mesma linha (mesma fonte de verdade, `plans`) pra
  // mostrar o nome do plano corretamente com ES ativo.
  useEffect(() => {
    let cancelled = false
    if (!initialPlanMeta?.label) return
    getSupabase().from('plans').select('name_es').eq('name', initialPlanMeta.label).maybeSingle()
      .then((res: { data: { name_es?: string | null } | null }) => { if (!cancelled) setPlanLabelEs(res.data?.name_es || null) })
    return () => { cancelled = true }
  }, [initialPlanMeta?.label])

  // Props vindas do SSR — sem loading state necessário
  const user = initialUser;
  const planLabel = lang === 'es' && planLabelEs ? planLabelEs : initialPlanMeta?.label;

  // adStats vinha só do SSR (initialStats) e nunca revalidava no cliente — pausar, excluir ou reativar
  // um anúncio em MyAdsTab (que tem seu próprio SWR, com outra chave) não refletia na cota mostrada
  // aqui na sidebar até um F5. Usa a mesma RPC get_user_ad_stats já chamada no servidor (page.tsx),
  // agora sob uma chave SWR compartilhada ('adStats', <userId>) que MyAdsTab também invalida via
  // mutate() global após qualquer ação que mude o status de um anúncio.
  const { data: liveAdStats } = useSWR(
    user?.id ? ['adStats', user.id] : null,
    async () => {
      const { data, error } = await getSupabase().rpc('get_user_ad_stats', { p_user_id: user.id });
      if (error || !data || data.length === 0) return initialStats;
      return { total: data[0].total_ads || 0, active: data[0].active_ads || 0 };
    },
    { fallbackData: initialStats }
  );
  const adStats = liveAdStats || initialStats;

  const abaRef = useRef<Tab>('ads');
  const switchTab = (tab: Tab) => {
    setActiveTab(tab);
    if (typeof window === 'undefined') return;
    abaRef.current = tab;
    const gravar = () => window.history.replaceState(null, '', '#' + abaRef.current);
    // Com uma conversa aberta, a troca de aba a fecha e desfaz a parada dela no histórico: o endereço
    // só muda depois, senão sobrava um "voltar" sem efeito.
    if (janelaNoHistorico()) depoisDeFechar(gravar);
    else gravar();
    mostrarConteudo(tab);
  };

  // Mesma chave do Header: uma consulta só, os dois contadores andam juntos.
  const { data: naoLidas = 0 } = useSWR(
    user?.id ? [CHAVE_NAO_LIDAS, user.id] : null,
    () => contarNaoLidas(user.id),
    { refreshInterval: 60000, shouldRetryOnError: false },
  );
  const profile = user?.profile || {};
  const planMeta = initialPlanMeta;
  const name = profile.display_name || profile.name || user?.email?.split('@')[0] || 'Usuário';
  const initials = name.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();

  const sidebarBtns: { id: Tab; icon: React.ReactNode; label: string }[] = [
    {
      id: 'ads', label: t.myAds,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
    },
    {
      id: 'messages', label: t.messages,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    },
    {
      id: 'favorites', label: t.favorites,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
    },
    {
      id: 'bids', label: t.bids,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/></svg>
    },
    {
      id: 'profile', label: t.myProfile,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
    },
    {
      id: 'billing', label: t.billing,
      icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2" ry="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
    },
  ];

  return (
    <>
      {/* Cancelled banner — user abandoned Stripe checkout */}
      {checkoutCancelled && (
        <div style={{
          position: 'fixed', top: 'calc(var(--header-h) + 12px)', left: '50%', width: 'max-content', maxWidth: 'calc(100vw - 2rem)', transform: 'translateX(-50%)',
          background: '#f59e0b', color: '#fff', padding: '12px 24px',
          borderRadius: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
          zIndex: 9999, fontWeight: 600, fontSize: '0.95rem',
          display: 'flex', alignItems: 'center', gap: 10
        }}>
          <span>⚠️</span>
          <span>{t.cancelledBanner}</span>
          <button onClick={() => setCheckoutCancelled(false)} aria-label={t.close}
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '1.2rem', lineHeight: 1 }}>
            ×
          </button>
        </div>
      )}
      {subscriptionSuccess && (
        <div style={{
          position: 'fixed', top: 'calc(var(--header-h) + 12px)', left: '50%', width: 'max-content', maxWidth: 'calc(100vw - 2rem)', transform: 'translateX(-50%)',
          background: '#10b981', color: '#fff', padding: '12px 24px',
          borderRadius: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
          zIndex: 9999, fontWeight: 600, fontSize: '0.95rem',
          display: 'flex', alignItems: 'center', gap: 10
        }}>
          <span>✅</span>
          <span>{subscriptionSuccess === 'active' ? t.successBanner : t.confirmingBanner}</span>
          <button onClick={() => setSubscriptionSuccess(false)} aria-label={t.close}
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', fontSize: '1.2rem', lineHeight: 1 }}>
            ×
          </button>
        </div>
      )}
      <div className={styles.container}>
        {/* Dentro do container: ele já compensa a altura do cabeçalho fixo. */}
        <AvisoTermos contaCriadaEm={initialUser.created_at} />
        {emAtraso && (
          <div role="alert" style={{ gridColumn: '1 / -1', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '.85rem', color: '#7f1d1d' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.75rem 1rem', padding: '1rem' }}>
              <span style={{ flex: '1 1 240px' }}>
                <strong>{t.atrasoTitulo.replace('{plano}', emAtraso.plan || '').replace(' .', '.')}</strong> {t.atrasoTexto}
              </span>
              <button type="button" onClick={() => setTrocandoCartao(true)}
                style={{ background: '#b91c1c', color: '#fff', border: 'none', borderRadius: 8, padding: '.7rem 1.2rem', font: 'inherit', fontWeight: 700, cursor: 'pointer' }}>
                {t.atrasoBotao}
              </button>
            </div>
          </div>
        )}
        {trocandoCartao && (
          <TrocarCartaoModal
            onClose={() => setTrocandoCartao(false)}
            onTrocado={() => { void mutate(['myBilling', initialUser?.id]); router.refresh() }}
          />
        )}
        <aside className={styles.sidebar}>
          <div className={styles.sidebarHeader}>
            <div className={styles.sidebarAvatar}>{initials}</div>
            <div className={styles.sidebarName}>{name}</div>
            <div className={styles.sidebarEmail}>{user?.email}</div>
            <div className={styles.sidebarPlan}>{planLabel}</div>
          </div>

          <div className={styles.sidebarUsage}>
            <div className={styles.sidebarUsageLabels}>
              <span>{t.adsUsed}</span>
              <span>{adStats.active} / {planMeta.unlimited ? t.unlimited : planMeta.ads}</span>
            </div>
            <div className={styles.sidebarUsageBar}>
              <div
                className={styles.sidebarUsageBarFill}
                style={{ width: planMeta.unlimited ? '100%' : `${Math.min(100, (adStats.active / planMeta.ads) * 100)}%` }}
              />
            </div>
          </div>

          <nav className={styles.sidebarNav}>
            {/* ARIA tablist on the nav button group */}
            <div role="tablist" id="painel-secoes" className={styles.sidebarSecoes} aria-label={t.sections}>
              {sidebarBtns.map(btn => (
                <button
                  key={btn.id}
                  id={`tab-${btn.id}`}
                  role="tab"
                  aria-selected={activeTab === btn.id}
                  aria-controls={`panel-${btn.id}`}
                  onClick={() => switchTab(btn.id)}
                  className={`${styles.sidebarBtn} ${activeTab === btn.id ? styles.active : ''}`}
                >
                  {btn.icon}
                  <span>{btn.label}</span>
                  {btn.id === 'messages' && naoLidas > 0 && (
                    <span data-testid="nao-lidas-aba" className={styles.naoLidas} style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: '#dc2626', color: '#fff', fontSize: '.7rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      {naoLidas > 9 ? '9+' : naoLidas}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className={styles.sidebarDivider} />
            <button onClick={() => logout()} className={styles.sidebarLogout}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              {t.logout}
            </button>
          </nav>
        </aside>

        {/* ARIA tabpanels — um por aba, sempre montados. Antes, um único <div> trocava de conteúdo
            via `{activeTab === 'x' && <XTab/>}`, desmontando a aba anterior por completo — qualquer
            estado local não salvo (ex.: um rascunho de mensagem digitado em MessagesTab, um filtro
            em MyAdsTab) se perdia ao trocar de aba. Agora as 5 abas ficam sempre montadas,
            alternando visibilidade via `hidden` — decisão explícita do usuário, ciente de que isso
            significa todas buscando dados (e a subscription de Realtime de MessagesTab ficando
            sempre aberta) desde a abertura do painel, não só quando a aba é selecionada. */}
        {sidebarBtns.map(btn => (
          <div
            key={btn.id}
            role="tabpanel"
            id={`panel-${btn.id}`}
            aria-labelledby={`tab-${btn.id}`}
            tabIndex={0}
            hidden={activeTab !== btn.id}
            style={{ minWidth: 0, scrollMarginTop: 'calc(var(--header-h) + 12px)' }}
          >
            {btn.id === 'ads'       && <MyAdsTab userId={user?.id} adStats={adStats} planMeta={planMeta} />}
            {btn.id === 'messages'  && <MessagesTab userId={user?.id} visivel={activeTab === 'messages'} />}
            {btn.id === 'favorites' && <FavoritesTab />}
            {btn.id === 'bids'      && <BidsTab userId={user?.id} visivel={activeTab === 'bids'} />}
            {btn.id === 'profile'   && <ProfileTab user={user} />}
            {btn.id === 'billing'   && <BillingTab user={user} planMeta={planMeta} onTrocarCartao={() => setTrocandoCartao(true)} onPlanoEncerrado={() => router.refresh()} />}
          </div>
        ))}
      </div>
    </>
  );
}
