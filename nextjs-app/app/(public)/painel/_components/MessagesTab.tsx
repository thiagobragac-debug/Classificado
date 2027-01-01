'use client';

import { useVoltarFecha } from '@/lib/telas/voltar-fecha';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import useSWR, { useSWRConfig } from 'swr';
import { getMyMessages, sendMessage, getSupabase, SendMessageError, marcarConversaLida, situacaoDaMensagem, CHAVE_NAO_LIDAS } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import { useLang } from '@/lib/idioma/lang-context';
import styles from '../painel.module.css';

const TRANSLATIONS = {
  pt: {
    title: 'Mensagens', subtitle: 'Conversas sobre seus anúncios',
    search: 'Buscar conversas...',
    user: 'Usuário', ad: 'Anúncio',
    typeMessage: 'Digite sua mensagem…', send: 'Enviar',
    unavailable: 'Esta conta não está mais disponível e não recebe mensagens.',
    sendError: 'Erro ao enviar mensagem.',
    semConexao: 'Sem conexão com a internet. A mensagem continua aqui: tente de novo quando o sinal voltar.',
    longa: (n: number) => `${n} de 1.000 letras. Encurte a mensagem para enviar.`,
    rateLimited: 'Você chegou ao limite de mensagens por hora (20 no total, 8 para a mesma pessoa). Seu texto continua aqui: envie de novo em até 1 hora.',
    noMessages: 'Nenhuma mensagem', noConversations: 'Você ainda não tem conversas.',
    back: 'Voltar',
    loadError: 'Erro ao carregar suas mensagens.',
    noResultsTitle: 'Nenhum resultado para "{search}"',
    older: 'Carregar mensagens mais antigas', clearSearch: 'Limpar busca', unread: '{n} não lidas',
    enviada: 'Enviada', entregue: 'Entregue', lida: 'Lida',
  },
  es: {
    title: 'Mensajes', subtitle: 'Conversaciones sobre tus anuncios',
    search: 'Buscar conversaciones...',
    user: 'Usuario', ad: 'Anuncio',
    typeMessage: 'Escribe tu mensaje…', send: 'Enviar',
    unavailable: 'Esta cuenta ya no está disponible y no recibe mensajes.',
    sendError: 'Error al enviar el mensaje.',
    semConexao: 'Sin conexión a internet. El mensaje sigue aquí: inténtalo de nuevo cuando vuelva la señal.',
    longa: (n: number) => `${n} de 1.000 letras. Acorta el mensaje para enviarlo.`,
    rateLimited: 'Llegaste al límite de mensajes por hora (20 en total, 8 para la misma persona). Tu texto sigue aquí: envíalo de nuevo en hasta 1 hora.',
    noMessages: 'Ningún mensaje', noConversations: 'Todavía no tienes conversaciones.',
    back: 'Volver',
    loadError: 'Error al cargar tus mensajes.',
    noResultsTitle: 'Ningún resultado para "{search}"',
    older: 'Cargar mensajes más antiguos', clearSearch: 'Limpiar búsqueda', unread: '{n} sin leer',
    enviada: 'Enviado', entregue: 'Entregado', lida: 'Leído',
  },
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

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

interface Mensagem {
  id: string;
  ad_id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
  delivered_at?: string | null;
  sender?: { name?: string | null } | null;
  receiver?: { name?: string | null } | null;
  ads?: { title_pt?: string | null; title_es?: string | null; slug?: string | null; status?: string | null } | null;
}

/** Um risco = enviada; dois = entregue; dois azuis = lida (no balão verde, sobre fundo branco para o azul aparecer).
    A palavra vem junto: só os riscos não dizem nada a quem não conhece. */
function Situacao({ m, t, soIcone = false }: { m: Mensagem; t: Record<'enviada' | 'entregue' | 'lida', string>; soIcone?: boolean }) {
  const s = situacaoDaMensagem(m);
  return (
    <span data-situacao={s} style={{ display: 'inline-flex', alignItems: 'center', gap: '.25rem', verticalAlign: 'middle', ...(s === 'lida' ? { color: '#0369a1', fontWeight: 700 } : {}), ...(s === 'lida' && !soIcone ? { background: '#fff', borderRadius: 999, padding: '0 .45rem' } : {}) }}>
      <svg width={s === 'enviada' ? 12 : 16} height="11" viewBox={s === 'enviada' ? '0 0 12 11' : '0 0 16 11'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" role={soIcone ? 'img' : undefined} aria-label={soIcone ? t[s] : undefined} aria-hidden={soIcone ? undefined : true}>
        <path d="M1 6l3.2 3.5L10.5 1.5" />
        {s !== 'enviada' && <path d="M7.5 8.8l.7.7L14.8 1.5" />}
      </svg>
      {!soIcone && t[s]}
    </span>
  );
}

interface Conversa {
  key: string;
  adId: string;
  otherId: string;
  otherName: string;
  adTitle: string;
  adSlug: string | null; // só do anúncio no ar
  messages: Mensagem[];
  naoLidas: number;
  lastDate: string;
}

export function MessagesTab({ userId, visivel = true }: { userId: string; visivel?: boolean }) {
  const { lang } = useLang();
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Um rascunho por conversa: antes o texto digitado para uma pessoa aparecia
  // (e podia ser enviado) na conversa de outra.
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const inputMsg = activeKey ? rascunhos[activeKey] ?? '' : '';
  const setInputMsg = (v: string) => { if (activeKey) setRascunhos(r => ({ ...r, [activeKey]: v })); };
  const [sending, setSending] = useState(false);
  const enviandoRef = useRef(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const { mutate: mutarGlobal } = useSWRConfig();

  // `error` do useSWR não era lido — uma falha real de fetch (rede, RLS) renderizava a MESMA UI de
  // "você ainda não tem conversas", indistinguível de um usuário sem mensagens de verdade.
  // MyAdsTab.tsx já tinha esse tratamento correto.
  const [limite, setLimite] = useState(200);
  const { data: messages = [], error, isLoading, isValidating, mutate } = useSWR(
    userId ? ['myMessages', userId, limite] : null,
    () => getMyMessages(limite),
    { keepPreviousData: true }
  );
  const haMais = messages.length >= limite;
  const botaoAntigas = haMais || (isValidating && limite > 200 && messages.length === limite - 500) ? (
    <button type="button" disabled={isValidating} onClick={() => setLimite(l => l + 500)}
      className={styles.secondaryButton} style={{ alignSelf: 'center' }}>{t.older}</button>
  ) : null;

  // Supabase Realtime subscription — replaces 10s polling
  useEffect(() => {
    if (!userId) return;

    const channel = getSupabase()
      .channel(`messages_user_${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${userId}`,
        },
        ({ eventType }: { eventType: string }) => {
          mutate();
          // Mensagem nova com o painel aberto: recontar também registra a entrega.
          if (eventType === 'INSERT') mutarGlobal([CHAVE_NAO_LIDAS, userId]);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*', // UPDATE: a outra pessoa recebeu ou leu
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${userId}`,
        },
        () => {
          mutate();
        }
      )
      .subscribe();

    return () => {
      getSupabase().removeChannel(channel);
    };
  }, [userId, mutate, mutarGlobal]);

  const conversations = useMemo(() => {
    const convs: Record<string, Conversa> = {};
    messages.forEach((msg: Mensagem) => {
      const otherId = msg.sender_id === userId ? msg.receiver_id : msg.sender_id;
      const key = `${msg.ad_id}__${otherId}`;
      const otherProfile = msg.sender_id === userId ? msg.receiver : msg.sender;
      if (!convs[key]) {
        convs[key] = {
          key,
          adId: msg.ad_id,
          otherId,
          otherName: otherProfile?.name || t.user,
          // Checava title_pt primeiro sem olhar o idioma ativo — com ES selecionado, um anúncio com
          // title_es preenchido continuava mostrando o título em português na lista de conversas.
          // Mesmo padrão de fallback já usado em AdCard.tsx (title_es só se existir, senão title_pt).
          adTitle: (lang === 'es' && msg.ads?.title_es ? msg.ads.title_es : msg.ads?.title_pt) || t.ad,
          adSlug: (msg.ads?.status === 'active' && msg.ads.slug) || null,
          messages: [],
          naoLidas: 0,
          lastDate: msg.created_at
        };
      }
      convs[key].messages.push(msg);
      if (msg.receiver_id === userId && msg.read_at === null) convs[key].naoLidas++;
      if (msg.created_at > convs[key].lastDate) convs[key].lastDate = msg.created_at;
    });
    return convs;
  }, [messages, userId, lang, t.user, t.ad]);

  const sendMsg = async () => {
    const txt = inputMsg.trim();
    // O ref trava na hora; o estado só valeria no próximo desenho e o Enter
    // duplo mandava duas vezes.
    if (!txt || txt.length > 1000 || !activeKey || enviandoRef.current) return;
    enviandoRef.current = true;
    const chave = activeKey;
    const conv = conversations[chave];
    setSending(true);
    
    try {
      await sendMessage(conv.adId, conv.otherId, txt);
      mutate(); // Trigger a refetch
      // Só limpa se a pessoa não começou outra mensagem enquanto esta saía.
      setRascunhos(r => (r[chave]?.trim() === txt ? { ...r, [chave]: '' } : r));
    } catch (err) {
      const motivo = err instanceof SendMessageError ? err.reason : '';
      showToast(motivo === 'rate_limited' ? t.rateLimited : motivo === 'receiver_unavailable' ? t.unavailable : !navigator.onLine || /failed to fetch|networkerror|load failed/i.test((err as Error)?.message || '') ? t.semConexao : t.sendError, 'error');
    } finally {
      enviandoRef.current = false;
      setSending(false);
    }
  };

  const convList = Object.values(conversations)
    .filter(c => !search || semAcento(c.otherName).includes(semAcento(search.trim())) || semAcento(c.adTitle).includes(semAcento(search.trim())))
    .sort((a, b) => b.lastDate.localeCompare(a.lastDate));

  useVoltarFecha(!!activeKey && visivel, () => setActiveKey(null));
  const activeConv = activeKey ? conversations[activeKey] : null;

  // Conversa longa abria no começo; o que interessa é a última mensagem.
  const ultimaAberta = activeConv?.messages[0]?.id;
  useEffect(() => {
    if (activeKey && ultimaAberta) fimRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeKey, ultimaAberta]);

  // Abrir a conversa (ou receber mensagem com ela aberta) marca como lida e
  // atualiza o contador do cabeçalho. A aba do painel fica sempre montada, por
  // isso só conta se ela estiver visível de verdade.
  const naoLidasAbertas = visivel && activeConv ? activeConv.naoLidas : 0;
  const adAberto = activeConv?.adId;
  const outroAberto = activeConv?.otherId;
  useEffect(() => {
    if (!naoLidasAbertas || !adAberto || !outroAberto) return;
    marcarConversaLida(adAberto, outroAberto)
      .then(() => Promise.all([mutate(), mutarGlobal([CHAVE_NAO_LIDAS, userId])]))
      .catch(err => console.warn('[Mensagens] não foi possível marcar como lida:', err?.message));
  }, [naoLidasAbertas, adAberto, outroAberto, userId, mutate, mutarGlobal]);

  return (
    <div className={styles.fadeIn}>
      <div className={styles.flexBetween}>
        <div>
          <h1 className={styles.headerTitle}>{t.title}</h1>
          <p className={styles.headerSubtitle}>{t.subtitle}</p>
        </div>
        {!activeConv && (
          <div style={{ position: 'relative', width: '100%', maxWidth: 320 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--clr-text-light)" strokeWidth="2.5" style={{ position: 'absolute', left: '1.2rem', top: '50%', transform: 'translateY(-50%)' }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t.search}
              aria-label={t.search}
              className={styles.formInput}
              style={{ paddingLeft: '2.8rem', borderRadius: '2rem' }}
            />
          </div>
        )}
      </div>

      {activeConv ? (
        <div className={styles.card} style={{ display: 'flex', flexDirection: 'column', height: 520, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '.75rem', padding: '1rem 1.25rem', borderBottom: '1px solid var(--clr-border-light)' }}>
            <button onClick={() => setActiveKey(null)} aria-label={t.back} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--clr-text-muted)', padding: '.3rem', borderRadius: '.4rem' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <div>
              <div style={{ fontWeight: 700, fontSize: '.95rem', color: 'var(--clr-text)' }}>{activeConv.otherName}</div>
              {activeConv.adSlug
                ? <Link href={`/anuncio/${activeConv.adSlug}`} style={{ fontSize: '.8rem', color: 'var(--clr-primary-mid)', textDecoration: 'underline' }}>{activeConv.adTitle}</Link>
                : <div style={{ fontSize: '.75rem', color: 'var(--clr-text-muted)' }}>{activeConv.adTitle}</div>}
            </div>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem', background: 'var(--clr-bg-alt)' }}>
            {botaoAntigas}
            {[...activeConv.messages].reverse().map((m: Mensagem) => {
              const isMine = m.sender_id === userId;
              return (
                <div key={m.id} style={{ display: 'flex', justifyContent: isMine ? 'flex-end' : 'flex-start' }}>
                  <div style={{ 
                    maxWidth: '70%', 
                    padding: '.65rem 1rem', 
                    borderRadius: isMine ? '1rem 1rem 0 1rem' : '1rem 1rem 1rem 0', 
                    background: isMine ? 'var(--clr-primary-mid)' : 'var(--clr-bg)', 
                    color: isMine ? '#fff' : 'var(--clr-text)', 
                    fontSize: '.9rem', 
                    boxShadow: 'var(--shadow-xs)' 
                  }}>
                    <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.content}</div>
                    <div style={{ fontSize: '.75rem', opacity: isMine ? .95 : .7, marginTop: '.3rem', textAlign: isMine ? 'right' : 'left' }}>
                      {fDate(m.created_at, lang)}{isMine && <> · <Situacao m={m} t={t} /></>}
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={fimRef} />
          </div>
          {inputMsg.trim().length > 1000 && <p role="alert" style={{ margin: 0, padding: '.5rem 1.25rem 0', fontSize: '.85rem', color: 'var(--clr-error)' }}>{t.longa(inputMsg.trim().length)}</p>}
          <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', padding: '.75rem 1.25rem', borderTop: '1px solid var(--clr-border-light)', background: 'var(--clr-bg)' }}>
            <textarea
              value={inputMsg}
              onChange={e => setInputMsg(e.target.value)}
              placeholder={t.typeMessage}
              rows={1}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); } }}
              className={styles.formInput}
              style={{ flex: 1, resize: 'none' }}
            />
            <button 
              onClick={sendMsg}
              aria-label={t.send}
              disabled={sending || !inputMsg.trim() || inputMsg.trim().length > 1000}
              style={{ 
                width: 42, height: 42, borderRadius: '50%', background: 'var(--clr-primary-mid)', color: '#fff', 
                border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', 
                cursor: 'pointer', flexShrink: 0, opacity: (sending || !inputMsg.trim() || inputMsg.trim().length > 1000) ? 0.6 : 1 
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
          </div>
        </div>
      ) : isLoading ? (
        <div className={styles.spinner} />
      ) : error ? (
        <div className={styles.emptyState}>{t.loadError}</div>
      ) : convList.length === 0 ? (
        // Quando havia conversas mas a busca não encontrava nenhuma, aparecia o mesmo onboarding de
        // "você ainda não tem conversas" — confuso pra quem sabe que já tem conversas, só o termo
        // buscado não bateu com nenhuma.
        search.trim() && Object.keys(conversations).length > 0 ? (
          <div className={styles.emptyState}>
            <h3 className={styles.emptyStateTitle}>{t.noResultsTitle.replace('{search}', search)}</h3>
            <button onClick={() => setSearch('')} className={styles.secondaryButton} style={{ marginTop: '1rem' }}>
              {t.clearSearch}
            </button>
          </div>
        ) : (
          <div className={styles.emptyState}>
            <div className={styles.emptyStateIcon}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" color="var(--clr-text-light)"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            </div>
            <h3 className={styles.emptyStateTitle}>{t.noMessages}</h3>
            <p className={styles.emptyStateDesc}>{t.noConversations}</p>
          </div>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem' }}>
          {convList.map(conv => {
            const lastMsg = conv.messages[0];
            const initials = conv.otherName.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase();
            return (
              <div 
                key={conv.key} 
                role="button"
                tabIndex={0}
                onClick={() => setActiveKey(conv.key)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveKey(conv.key); } }}
                className={styles.card}
                style={{ display: 'grid', gridTemplateColumns: '48px 1fr auto', gap: '1rem', alignItems: 'center', padding: '1rem 1.25rem', cursor: 'pointer' }}
              >
                <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'linear-gradient(135deg,var(--clr-primary-mid),var(--clr-primary))', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1rem', flexShrink: 0 }}>
                  {initials}
                </div>
                <div style={{ overflow: 'hidden' }}>
                  <div style={{ fontWeight: 700, fontSize: '.9rem', color: 'var(--clr-text)', marginBottom: '.15rem' }}>{conv.otherName}</div>
                  <div style={{ fontSize: '.78rem', color: 'var(--clr-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{conv.adTitle}</div>
                  <div style={{ fontSize: '.78rem', color: 'var(--clr-text-light)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '.1rem' }}>{lastMsg?.sender_id === userId && <><Situacao m={lastMsg} t={t} soIcone />{' '}</>}{lastMsg?.content}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '.35rem', flexShrink: 0 }}>
                  <span style={{ fontSize: '.75rem', color: 'var(--clr-text-light)' }}>{fDate(conv.lastDate, lang)}</span>
                  {conv.naoLidas > 0 && (
                    <span aria-label={t.unread.replace('{n}', String(conv.naoLidas))} style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: '#dc2626', color: '#fff', fontSize: '.7rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {conv.naoLidas}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {botaoAntigas}
        </div>
      )}
    </div>
  );
}
