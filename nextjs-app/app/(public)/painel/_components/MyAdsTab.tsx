'use client';

import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao';
import React, { useRef, useState } from 'react';
import Link from 'next/link';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import useSWR, { mutate as mutateGlobal } from 'swr';
import { alterarDestaque, contarDestaques, getMyAds, renovarAnuncio, toggleAdStatus } from '@/lib/supabase';
import type { MeuAnuncio } from '@/lib/dados/painel';
import { deleteAd } from '@/lib/supabase-panel';
import { showToast } from '@/lib/toast';
import { AdQuotaGraceBanner } from './AdQuotaGraceBanner';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { imageUrl } from '@/lib/anuncios/storage';
import { useLang } from '@/lib/idioma/lang-context';
import { formatPrice } from '@/lib/currency';
import styles from '../painel.module.css';

const TRANSLATIONS = {
  pt: {
    title: 'Meus Anúncios', rejected: 'Recusados', reason: 'Motivo da recusa: ', fixAd: 'Corrija e envie de novo pelo lápis.',
    pausedByTeam: 'Pausado pela nossa equipe. Para voltar ao ar, edite pelo lápis e envie para nova análise.',
    loading: 'Carregando...', noAds: 'Nenhum anúncio encontrado',
    ad: 'anúncio', ads: 'anúncios',
    allStatus: 'Todos os Status', active: 'Ativos', pending: 'Pendentes', paused: 'Pausados', expired: 'Expirados', draft: 'Rascunhos',
    loadError: 'Erro ao carregar anúncios.',
    emptyTitle: 'Crie seu primeiro anúncio',
    emptyDesc: 'Anuncie para compradores do Mercosul: bovinos, máquinas, propriedades rurais e mais.',
    publishNow: 'Publicar Anúncio Agora',
    featured: '⭐ Destaque',
    highlight: 'Destacar', unhighlight: 'Tirar destaque',
    highlightOn: 'Anúncio destacado. Em até 1 minuto ele aparece na frente nas buscas.', highlightOff: 'Destaque retirado.',
    highlightError: 'Não foi possível alterar o destaque. Tente de novo.',
    highlightUse: (n: number, max: number) => `Destaques: ${n} de ${max} em uso`,
    highlightHelp: 'Anúncios destacados aparecem na frente nas buscas e podem aparecer na página inicial. Toque em “Destacar” no anúncio que quiser.',
    highlightFull: 'Você já usa todos. Para destacar outro anúncio, tire o destaque de um deles.',
    highlightNone: 'Quer aparecer na frente nas buscas? Os destaques fazem parte dos planos pagos.', seePlans: 'Ver planos',
    waitingSlot: 'Aguardando vaga — você atingiu o limite de anúncios ativos do seu plano',
    views: 'visualizações',
    renew: 'Renovar', renewed: 'Anúncio enviado para análise. Ele volta ao ar em até 24h.', renewError: 'Não foi possível renovar. Recarregue a página e tente de novo.',
    pendingLimit: 'Você já tem muitos anúncios aguardando análise. Espere a revisão deles para renovar outro.',
    ver: 'Ver anúncio', edit: 'Editar', reactivate: 'Reativar', pause: 'Pausar', delete: 'Excluir',
    confirmDelete: 'Tem certeza que deseja excluir este anúncio?',
    confirmTitle: 'Confirmação',
    deleteError: 'Erro ao excluir.',
    toggleError: 'Erro ao alterar status.', toggleStale: 'A situação deste anúncio já tinha mudado. A lista foi atualizada.',
    quotaError: 'Você atingiu o limite de anúncios ativos do seu plano. Pause outro anúncio ou faça upgrade.',
    prev: '← Anterior', next: 'Próxima →',
    statusActive: 'Ativo', statusPending: 'Pendente', statusPaused: 'Pausado', statusExpired: 'Expirado', statusDraft: 'Rascunho', statusRejected: 'Recusado',
    noAdsStatus: 'Nenhum anúncio {status} no momento',
  },
  es: {
    title: 'Mis Anuncios', rejected: 'Rechazados', reason: 'Motivo del rechazo: ', fixAd: 'Corrígelo y envíalo de nuevo con el lápiz.',
    pausedByTeam: 'Pausado por nuestro equipo. Para volver a publicarlo, edítalo con el lápiz y envíalo a revisión.',
    loading: 'Cargando...', noAds: 'Ningún anuncio encontrado',
    ad: 'anuncio', ads: 'anuncios',
    allStatus: 'Todos los Estados', active: 'Activos', pending: 'Pendientes', paused: 'Pausados', expired: 'Expirados', draft: 'Borradores',
    loadError: 'Error al cargar los anuncios.',
    emptyTitle: 'Crea tu primer anuncio',
    emptyDesc: 'Publica para compradores del Mercosur: bovinos, máquinas, propiedades rurales y más.',
    publishNow: 'Publicar Anuncio Ahora',
    featured: '⭐ Destacado',
    highlight: 'Destacar', unhighlight: 'Quitar destacado',
    highlightOn: 'Anuncio destacado. En hasta 1 minuto aparece primero en las búsquedas.', highlightOff: 'Destacado retirado.',
    highlightError: 'No se pudo cambiar el destacado. Inténtalo de nuevo.',
    highlightUse: (n: number, max: number) => `Destacados: ${n} de ${max} en uso`,
    highlightHelp: 'Los anuncios destacados aparecen primero en las búsquedas y pueden aparecer en la página de inicio. Toca “Destacar” en el anuncio que quieras.',
    highlightFull: 'Ya usas todos. Para destacar otro anuncio, quita el destacado de uno de ellos.',
    highlightNone: '¿Quieres aparecer primero en las búsquedas? Los destacados son parte de los planes de pago.', seePlans: 'Ver planes',
    waitingSlot: 'Esperando lugar — alcanzaste el límite de anuncios activos de tu plan',
    views: 'visualizaciones',
    renew: 'Renovar', renewed: 'Anuncio enviado a revisión. Vuelve a publicarse en hasta 24h.', renewError: 'No se pudo renovar. Recarga la página e inténtalo de nuevo.',
    pendingLimit: 'Ya tienes muchos anuncios en revisión. Espera a que se revisen para renovar otro.',
    ver: 'Ver anuncio', edit: 'Editar', reactivate: 'Reactivar', pause: 'Pausar', delete: 'Eliminar',
    confirmDelete: '¿Estás seguro de que deseas eliminar este anuncio?',
    confirmTitle: 'Confirmación',
    deleteError: 'Error al eliminar.',
    toggleError: 'Error al cambiar el estado.', toggleStale: 'El estado de este anuncio ya había cambiado. La lista se actualizó.',
    quotaError: 'Alcanzaste el límite de anuncios activos de tu plan. Pausa otro anuncio o mejora tu plan.',
    prev: '← Anterior', next: 'Siguiente →',
    statusActive: 'Activo', statusPending: 'Pendiente', statusPaused: 'Pausado', statusExpired: 'Expirado', statusDraft: 'Borrador', statusRejected: 'Rechazado',
    noAdsStatus: 'Ningún anuncio {status} en este momento',
  },
};

// BUG CORRIGIDO (aplicação de todos os achados de baixa prioridade
// pendentes): este componente mantinha seu próprio mapa de símbolos de
// moeda, duplicado do canônico em lib/currency.ts — sem bug ativo hoje
// (os valores coincidiam), mas qualquer mudança futura no mapa canônico
// não chegaria até aqui. Agora delega pra formatPrice/getCurrencySymbol.
function fMoney(price: number | null | undefined, currency = 'BRL', lang: 'pt' | 'es' = 'pt') {
  if (price == null) return '—';
  return formatPrice(price, currency, lang);
}

function fDate(iso: string, lang = 'pt') {
  const d = new Date(iso);
  const now = new Date();
  const diff = Math.floor((now.getTime() - d.getTime()) / 1000);
  if (diff < 60) return lang === 'es' ? 'ahora' : 'agora';
  if (diff < 3600) return Math.floor(diff / 60) + 'min';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h';
  if (diff < 2592000) return Math.floor(diff / 86400) + 'd';
  return d.toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { day: '2-digit', month: 'short' });
}


export function MyAdsTab({ userId, adStats, planMeta }: { userId: string, adStats?: { active: number }, planMeta?: { ads: number, unlimited: boolean, featured?: number } }) {
  const { confirm } = useConfirm();
  const { lang } = useLang();
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const STATUS_LABELS: Record<string, { label: string; className: string }> = {
    active:  { label: t.statusActive,  className: styles.statusActive },
    pending: { label: t.statusPending, className: styles.statusPending },
    paused:  { label: t.statusPaused,  className: styles.statusPaused },
    expired: { label: t.statusExpired, className: styles.statusExpired },
    // Rascunho e recusado caíam no rótulo 'Pendente' (fallback), e o vendedor
    // achava que o anúncio estava em moderação quando nunca tinha sido enviado.
    draft:    { label: t.statusDraft,    className: styles.statusPaused },
    rejected: { label: t.statusRejected, className: styles.statusExpired },
  };
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');

  // SWR for data fetching
  const { data, error, isLoading, mutate } = useSWR(
    ['myAds', statusFilter, page],
    () => getMyAds({ status: statusFilter, page, limit: 12 }),
    { keepPreviousData: true }
  );

  const ads = data?.data || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / 12);

  // GAP CORRIGIDO (teste do plano Grátis, 2026-08-25): um anúncio pendente
  // que não pode ser aprovado por causa da cota do plano (trigger
  // enforce_ad_quota) era visualmente idêntico a um pendente comum
  // aguardando moderação — nada na UI explicava o motivo real.
  const atQuota = !!planMeta && !planMeta.unlimited && !!adStats && adStats.active >= planMeta.ads;

  const maxDestaques = planMeta?.featured ?? 0;
  const { data: destaques, mutate: recontarDestaques } = useSWR(['destaques', userId], () => contarDestaques(userId));
  const semVagaDestaque = destaques !== undefined && destaques >= maxDestaques;
  const [destacando, setDestacando] = useState<string | null>(null);

  const handleDestaque = async (id: string, destacar: boolean) => {
    if (destacando) return;
    setDestacando(id);
    try {
      await alterarDestaque(id, destacar);
      showToast(destacar ? t.highlightOn : t.highlightOff, 'success');
    } catch (err) {
      // Sem rede o navegador traz um texto próprio, em inglês.
      const msg = err instanceof Error && !(err instanceof TypeError) ? err.message : '';
      showToast(msg || t.highlightError, 'error');
    } finally {
      await Promise.all([mutate(), recontarDestaques()]).catch(() => {});
      setDestacando(null);
    }
  };

  // Tirar o último anúncio de uma página deixava a tela vazia, com o convite
  // de "primeiro anúncio" para quem ainda tem outros.
  const recarregar = (saiDaLista: boolean) => {
    if (saiDaLista && ads.length === 1 && page > 1) setPage(page - 1);
    else mutate();
  };

  const handleDelete = async (id: string) => {
    // BUG CORRIGIDO (achado i18n): ConfirmProvider não é lang-aware, título default fixo em PT
    if (!(await confirm(t.confirmDelete, t.confirmTitle))) return;
    try {
      await deleteAd(id);
      recarregar(true);
      recontarDestaques();
      // BUG CORRIGIDO (achado de usabilidade): a cota da sidebar
      // (PainelClient) usa uma chave SWR própria ('adStats', userId) —
      // sem invalidar essa chave aqui, excluir um anúncio ativo não
      // atualizava o contador de cota até um F5.
      mutateGlobal(['adStats', userId]);
    } catch (err) {
      showToast(semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : t.deleteError, 'error');
    }
  };

  const [renovando, setRenovando] = useState<string | null>(null);
  const handleRenovar = async (id: string) => {
    if (renovando) return;
    setRenovando(id);
    try {
      await renovarAnuncio(id);
      showToast(t.renewed, 'success');
      recarregar(statusFilter !== 'all');
    } catch (err) {
      showToast(/anuncios em analise atingido/.test((err as Error)?.message || '') ? t.pendingLimit : semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : t.renewError, 'error');
    } finally {
      setRenovando(null);
    }
  };

  const alternando = useRef(false);
  const handleToggle = async (id: string, status: string) => {
    if (alternando.current) return; // o segundo toque acusava erro num anúncio já pausado
    alternando.current = true;
    try {
      await toggleAdStatus(id, status);
      if (statusFilter !== 'all') recarregar(true);
      else await mutate(); // só libera o botão com a situação nova na tela
      mutateGlobal(['adStats', userId]); // Mantém a cota da sidebar em sincronia (ver handleDelete)
    } catch (err) {
      // BUG CORRIGIDO (teste do plano Grátis, 2026-08-25): o catch descartava
      // err.message e sempre mostrava um erro genérico — quando a reativação
      // esbarra na cota de anúncios do plano (trigger enforce_ad_quota,
      // P0001), esse é o ÚNICO caminho self-service que alcança esse erro, e
      // o usuário nunca via a mensagem real explicando o motivo.
      // BUG CORRIGIDO (achado i18n): erro cru do trigger Postgres (enforce_ad_quota) vinha sempre em PT
      const isQuotaError = (err as Error)?.message?.includes('Limite de') && (err as Error)?.message?.includes('anuncios ativos');
      const mudouAntes = /status desatualizado/.test((err as Error)?.message || '');
      showToast(isQuotaError ? t.quotaError : semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : mudouAntes ? t.toggleStale : t.toggleError, 'error');
      if (mudouAntes) mutate();
    } finally {
      alternando.current = false;
    }
  };

  return (
    <div className={styles.fadeIn}>
      <AdQuotaGraceBanner userId={userId} />
      <div className={styles.flexBetween}>
        <div>
          <h1 className={styles.headerTitle}>{t.title}</h1>
          <p className={styles.headerSubtitle}>
            {isLoading ? t.loading : total === 0 ? t.noAds : `${total} ${total > 1 ? t.ads : t.ad}`}
          </p>
        </div>
        <select
          aria-label={t.allStatus}
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
          className={styles.inputSelect}
        >
          <option value="all">{t.allStatus}</option>
          <option value="active">{t.active}</option>
          <option value="pending">{t.pending}</option>
          <option value="paused">{t.paused}</option>
          <option value="expired">{t.expired}</option>
          <option value="draft">{t.draft}</option>
          <option value="rejected">{t.rejected}</option>
        </select>
      </div>

      {isLoading && ads.length === 0 ? (
        <div className={styles.spinner} />
      ) : error ? (
        <div className={styles.emptyState}>{t.loadError}</div>
      ) : ads.length === 0 ? (
        // BUG CORRIGIDO (achado de usabilidade): um filtro de status
        // específico (ex. "Pausados") sem resultados reaproveitava o mesmo
        // onboarding de "crie seu primeiro anúncio" — enganoso pra quem já
        // tem anúncios (só não tem nenhum NESSE status). O onboarding
        // completo fica reservado pra quando não há filtro nenhum.
        statusFilter !== 'all' ? (
          <div className={styles.emptyState} style={{ padding: '3rem 2rem', border: '1px dashed var(--clr-border)', borderRadius: '1rem', background: 'white' }}>
            <p className={styles.emptyStateDesc} style={{ fontSize: '1rem', color: 'var(--clr-text-muted)' }}>
              {t.noAdsStatus.replace('{status}', (STATUS_LABELS[statusFilter]?.label || statusFilter).toLowerCase())}
            </p>
            <button
              onClick={() => { setStatusFilter('all'); setPage(1); }}
              className={styles.secondaryButton}
              style={{ marginTop: '1rem' }}
            >
              {t.allStatus}
            </button>
          </div>
        ) : (
          <div className={styles.emptyState} style={{ padding: '4rem 2rem', border: '1px dashed var(--clr-border)', borderRadius: '1rem', background: 'white' }}>
            <div className={styles.emptyStateIcon} style={{ width: '80px', height: '80px', background: 'linear-gradient(135deg, var(--clr-primary), #0ea5e9)', color: 'white', border: 'none', boxShadow: '0 10px 25px rgba(22,163,74,0.2)' }}>
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 8v8"/><path d="M8 12h8"/>
              </svg>
            </div>
            <h3 className={styles.emptyStateTitle} style={{ fontSize: '1.5rem', marginTop: '1.5rem', fontWeight: 800 }}>{t.emptyTitle}</h3>
            <p className={styles.emptyStateDesc} style={{ fontSize: '1rem', maxWidth: '420px', lineHeight: 1.6, color: 'var(--clr-text-muted)' }}>
              {t.emptyDesc}
            </p>
            <Link href="/anunciar" className={styles.primaryButton} style={{ marginTop: '1.5rem', padding: '0.85rem 2.5rem', fontSize: '1.1rem', borderRadius: '2rem' }}>
              {t.publishNow}
            </Link>
          </div>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p className={styles.destaqueInfo}>
            {maxDestaques > 0 ? (
              <>{destaques !== undefined && <strong>⭐ {t.highlightUse(destaques, maxDestaques)}. </strong>}{semVagaDestaque ? t.highlightFull : t.highlightHelp}</>
            ) : (
              <>⭐ {t.highlightNone} <Link href="/planos">{t.seePlans}</Link></>
            )}
          </p>
          {ads.map((ad: MeuAnuncio) => {
            const img = ad.images?.[0] ? imageUrl(ad.images[0], '') : '';
            const status = STATUS_LABELS[ad.status] || STATUS_LABELS.pending;
            
            return (
              <div key={ad.id} className={`${styles.card} ${styles.adCard}`}>
                {/* Imagem */}
                <div className={styles.adCardImage}>
                  {img ? (
                    <Image miniatura src={img} alt="" fill style={{ objectFit: 'cover' }} sizes="120px" />
                  ) : (
                    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" color="var(--clr-text-light)">
                        <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
                      </svg>
                    </div>
                  )}
                </div>
                
                {/* Info */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '.6rem', marginBottom: '.35rem', flexWrap: 'wrap' }}>
                    <span className={`${styles.statusBadge} ${status.className}`}>{status.label}</span>
                    {ad.featured && <span className={`${styles.statusBadge} ${styles.statusFeatured}`}>{t.featured}</span>}
                    {ad.status === 'pending' && atQuota && (
                      <span style={{ fontSize: '.75rem', color: 'var(--clr-text-muted)' }}>
                        {t.waitingSlot}
                      </span>
                    )}
                  </div>
                  <div className={styles.adCardTitle}>
                    {ad.status === 'active' && ad.slug
                      ? <Link href={`/anuncio/${ad.slug}`} style={{ color: 'inherit' }}>{lang === 'es' && ad.title_es ? ad.title_es : ad.title_pt}</Link>
                      : lang === 'es' && ad.title_es ? ad.title_es : ad.title_pt}
                  </div>
                  {ad.status === 'rejected' && (
                    <p style={{ margin: '0 0 .35rem', fontSize: '.8rem', color: '#b91c1c' }}>
                      {ad.rejection_reason && <><strong>{t.reason}</strong>{ad.rejection_reason.replace(/([^.!?])$/, '$1.')} </>}{t.fixAd}
                    </p>
                  )}
                  {ad.status === 'paused' && ad.pausado_pela_equipe && (
                    <p style={{ margin: '0 0 .35rem', fontSize: '.8rem', color: '#b91c1c' }}>{t.pausedByTeam}</p>
                  )}
                  <div className={styles.adCardMeta}>
                    <span className={styles.adCardPrice}>{fMoney(ad.price, ad.currency, lang)}</span>
                    {ad.city && <span>{ad.city}{ad.state ? `, ${ad.state}` : ''}</span>}
                    <span>👁 {ad.views_count || 0} {t.views}</span>
                    <span>{fDate(ad.created_at, lang)}</span>
                  </div>
                </div>

                {/* Actions */}
                <div className={styles.adCardActions}>
                  {(ad.featured || (ad.status === 'active' && maxDestaques > 0)) && (
                    <button
                      type="button"
                      onClick={() => handleDestaque(ad.id, !ad.featured)}
                      disabled={destacando !== null || (!ad.featured && semVagaDestaque)}
                      title={!ad.featured && semVagaDestaque ? t.highlightFull : undefined}
                      className={styles.destaqueBtn}
                    >
                      {ad.featured ? t.unhighlight : `⭐ ${t.highlight}`}
                    </button>
                  )}
                  {ad.status === 'expired' && (
                    <button type="button" onClick={() => handleRenovar(ad.id)} disabled={renovando !== null} className={styles.destaqueBtn}>
                      {t.renew}
                    </button>
                  )}
                  {ad.status === 'active' && ad.slug && (
                    <Link href={`/anuncio/${ad.slug}`} title={t.ver} className={styles.actionBtn}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>
                      <span className={styles.actionRotulo}>{t.ver}</span>
                    </Link>
                  )}
                  <Link href={`/anunciar?id=${ad.id}`} title={t.edit} className={styles.actionBtn}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    <span className={styles.actionRotulo}>{t.edit}</span>
                  </Link>
                  {/* Só anúncio ativo pode ser pausado, e só pausado pode ser
                      reativado (regra do banco, trigger guard_ad_moderation).
                      O botão aparecia em qualquer status: num anúncio pendente
                      ele permitia publicar sem moderação (brecha fechada no
                      banco em 2026-12-24) e hoje só mostraria erro. */}
                  {(ad.status === 'active' || (ad.status === 'paused' && !ad.pausado_pela_equipe)) && <button
                    title={ad.status === 'paused' ? t.reactivate : t.pause}
                    onClick={() => handleToggle(ad.id, ad.status)}
                    className={styles.actionBtn}
                  >
                    {ad.status === 'paused'
                      ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                      : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                    }
                    <span className={styles.actionRotulo}>{ad.status === 'paused' ? t.reactivate : t.pause}</span>
                  </button>}
                  <button title={t.delete} onClick={() => handleDelete(ad.id)} className={`${styles.actionBtn} ${styles.actionBtnDanger}`}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                    <span className={styles.actionRotulo}>{t.delete}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginTop: '1.5rem' }}>
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className={styles.secondaryButton}>
            {t.prev}
          </button>
          <span style={{ fontSize: '.85rem', fontWeight: 700, color: 'var(--clr-text-muted)' }}>{page} / {totalPages}</span>
          <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className={styles.secondaryButton}>
            {t.next}
          </button>
        </div>
      )}
    </div>
  );
}
