'use client';

import { depoisDeFechar, useVoltarFecha } from '@/lib/telas/voltar-fecha'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { FotoDoLote } from './FotoDoLote'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { CampoValor } from '@/components/CampoValor'
import { placeLotBid } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import { useLang } from '@/lib/idioma/lang-context'
import { formatPrice, getCurrencySymbol } from '@/lib/currency'
import { stripLabelPrefix } from '@/lib/leiloes/rotulo-lote'
import { idDoYoutube } from '@/lib/leiloes/youtube'
import { FichaAnimal } from '@/components/animal/FichaAnimal'
import { lanceMaximo, lanceMinimo, lanceMuitoAlto, lancesRapidos } from '@/lib/leiloes/lance-minimo'
import { useSemTelefone } from '@/components/auctions/useSemTelefone'
import { TEXTO_LANCE, translateBidError } from '@/components/auctions/lance-textos'

export { TEXTO_LANCE } from '@/components/auctions/lance-textos'


export interface LotData {
  id: string;
  auction_id: string;
  lot_number: string;
  title: string;
  // Colunas novas (auditoria de i18n, 2026-08-26/27) — fallback pra
  // coluna _pt quando vazia/nula, igual ao padrão já usado em ads.
  title_es?: string | null;
  min_bid: number;
  image: string | null;
  video: string | null;
  sire: string | null;
  sire_es?: string | null;
  dam: string | null;
  dam_es?: string | null;
  description: string | null;
  description_es?: string | null;
  ficha_animal?: Record<string, string> | null;
  // Fotos além da principal.
  images?: string[] | null;
  // Computed fields (if we have bid tracking later)
  current_bid?: number;
}

interface LotBiddingModalProps {
  lot: LotData | null;
  onClose: () => void;
  userId?: string; // from session
  isWinning?: boolean;
  onBidPlaced?: (lotId: string, amount: number) => void;
  isLive?: boolean;
  aceitaLances?: boolean;
  isCancelled?: boolean;
  isClosed?: boolean;
  // Incremento mínimo entre lances (auction_events.step).
  step?: number;
  organizador?: string;
  // Na página do lote, foto e ficha já estão atrás da janela: só o lance.
  compacto?: boolean;
  // Aonde voltar depois de entrar na conta. Sem isto, a página atual.
  voltarPara?: string;
}

export default function LotBiddingModal({ lot, onClose, userId, isWinning = false, onBidPlaced, isLive = true, aceitaLances = true, isCancelled = false, isClosed = false, step = 0, organizador = '', compacto = false, voltarPara }: LotBiddingModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { lang } = useLang();
  const T = TEXTO_LANCE[lang as keyof typeof TEXTO_LANCE] || TEXTO_LANCE.pt;
  // BUG CORRIGIDO (validação do zero, rodada 6): Intl.NumberFormat com
  // locale es-AR não tem símbolo de BRL no CLDR — mostrava "BRL 160,00" em
  // vez de "R$ 160,00" em espanhol (ver lib/currency.ts). BRL.format(x)
  // continua funcionando igual nos usos abaixo, só a implementação mudou.
  const BRL = useMemo(() => ({ format: (amount: number) => formatPrice(amount, 'BRL', lang as 'pt' | 'es') }), [lang]);
  const semTelefone = useSemTelefone(userId);
  const [bidding, setBidding] = useState(false);
  const [pendingBid, setPendingBid] = useState<number | null>(null);
  const [manualBid, setManualBid] = useState<number | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = 'lot-modal-title';

  const currentBid = lot ? (lot.current_bid || lot.min_bid || 0) : 0;
  const minValidBid = lanceMinimo(lot?.current_bid, lot?.min_bid, step);
  const maxValidBid = lanceMaximo(lot?.current_bid, lot?.min_bid, step);

  // Alguém deu um lance maior enquanto a confirmação estava aberta: o valor
  // escolhido seria recusado, então volta para a escolha e avisa.
  useEffect(() => {
    if (pendingBid !== null && !bidding && pendingBid < minValidBid) {
       
      setPendingBid(null);
      showToast(T.raised(BRL.format(minValidBid)), 'warning');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minValidBid]);

  // ─── Focus trap ────────────────────────────────────────────────
  // Depende só do lote aberto: com o objeto do lote e onClose na lista, cada
  // lance recebido em tempo real devolvia o foco ao botão de fechar no meio da
  // digitação do valor.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  const loteAberto = lot?.id;
  useVoltarFecha(!!loteAberto, onClose, bidding);
  useEffect(() => {
    if (!loteAberto) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusableSelectors =
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const focusableEls = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(focusableSelectors)
      );
      if (focusableEls.length === 0) return;
      const first = focusableEls[0];
      const last = focusableEls[focusableEls.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [loteAberto]);

  // ─── Bid confirmation step ─────────────────────────────────────
  const requestBid = useCallback((amount: number) => {
    // BUG CORRIGIDO (reteste do site, 2026-08-25): num evento AGENDADO
    // (isLive=false), o modal deixava o usuário escolher valor e chegar
    // até "Confirmar lance de R$X?" antes de descobrir, só depois de
    // clicar Confirmar, que o servidor rejeita ("Este leilão não está ao
    // vivo"). O RPC continua sendo a validação real — isto é só aviso
    // antecipado na UI, pra não fingir que o fluxo vai completar.
    if (isCancelled) {
      showToast(T.cancelledToast, 'error');
      return;
    }
    if (isLive && !aceitaLances) {
      showToast(T.noBidsNotice, 'warning');
      return;
    }
    if (!isLive) {
      showToast(T.notLiveToast, 'warning');
      return;
    }
    if (!userId) {
      showToast(T.loginRequired, 'error');
      return;
    }
    // BUG CORRIGIDO (3ª varredura): comparava só com currentBid, ignorando o
    // step do evento — permitia abrir a confirmação para um valor que o
    // servidor rejeitaria (lance >= currentBid + step). Agora usa o mesmo
    // mínimo (minValidBid) que o RPC calcula, tanto para os botões rápidos
    // (que já nascem válidos) quanto para o campo de valor manual.
    if (amount < minValidBid) {
      showToast(T.minBidToast(BRL.format(minValidBid)), 'warning');
      return;
    }
    if (amount > maxValidBid) {
      showToast(T.maxBidToast(BRL.format(maxValidBid)), 'warning');
      return;
    }
    setPendingBid(amount);
  }, [userId, minValidBid, maxValidBid, isLive, aceitaLances, isCancelled, T, BRL]);

  // BUG CORRIGIDO (3ª varredura): não existia nenhum campo de valor manual —
  // só os 4 botões de lance rápido. Um lote com step alto relativo ao
  // min_bid podia ficar sem NENHUMA forma válida de dar lance pela UI antes
  // desta correção (os tiers antigos ignoravam o step por completo).
  const requestManualBid = useCallback(() => {
    if (manualBid === undefined || !isFinite(manualBid) || manualBid <= 0) {
      showToast(T.emptyBid, 'warning');
      return;
    }
    requestBid(manualBid);
  }, [manualBid, requestBid, T]);

  const confirmBid = useCallback(async () => {
    if (pendingBid === null || !userId || !lot) return;
    setBidding(true);
    try {
      // BUG CORRIGIDO: chamava placeBid(lot.auction_id, ...), que envia o id
      // do EVENTO para uma função feita para outro sistema (leilão de
      // anúncio individual) — todo lance falhava com "Leilão não
      // encontrado". Ver lib/supabase.ts:placeLotBid.
      await placeLotBid(lot.id, pendingBid);
      onBidPlaced?.(lot.id, pendingBid);
      showToast(T.bidSuccess(BRL.format(pendingBid)), 'success');
      setPendingBid(null);
      setManualBid(undefined);
      onClose();
      // BUG CORRIGIDO (reteste do site, 2026-08-25): o card do lote na
      // página (Server Component) continuava com o "Lance Atual" antigo
      // até um F5 manual — lots vem do servidor, não há refetch automático
      // depois de um lance bem-sucedido.
      depoisDeFechar(() => router.refresh());
    } catch (err: unknown) {
      // BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): a mensagem vem
      // crua em português direto do RPC (place_lot_bid_atomic) ou do
      // guard-clause de lib/supabase.ts:placeLotBid — mapeia pra espanhol
      // quando reconhecida, com fallback pra string crua.
      const msg = err instanceof Error ? err.message : T.bidGenericError;
      showToast(semConexao(err) ? TEXTO_SEM_CONEXAO[lang === 'es' ? 'es' : 'pt'] : translateBidError(msg, lang), 'error');
      // O preço mudou e a tela não soube: volta para a escolha e busca o valor atual.
      if (/Lance deve ser de/.test(msg)) {
        setPendingBid(null);
        router.refresh();
      }
    } finally {
      setBidding(false);
    }
  }, [pendingBid, userId, lot, onClose, onBidPlaced, T, BRL, lang, router]);

  const cancelBid = useCallback(() => setPendingBid(null), []);

  if (!lot) return null;

  const ytId = idDoYoutube(lot.video);

  const rapidos = lancesRapidos(lot.current_bid, lot.min_bid, step);
  const podeLancar = isLive && aceitaLances && !isCancelled && !isClosed;

  const lotTitle = lang === 'es' && lot.title_es ? lot.title_es : lot.title;
  const lotSire = lang === 'es' && lot.sire_es ? lot.sire_es : lot.sire;
  const lotDam = lang === 'es' && lot.dam_es ? lot.dam_es : lot.dam;
  const lotDescription = lang === 'es' && lot.description_es ? lot.description_es : lot.description;

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.8)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ background: '#0f172a', width: '100%', maxWidth: compacto ? '480px' : '900px', borderRadius: '12px', overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
          <h2 id={titleId} style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, color: 'white' }}>
            {T.lotTitle(lot.lot_number, lotTitle)}
          </h2>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            aria-label={T.closeModal}
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" strokeWidth="2" fill="none"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <div tabIndex={0} style={{ display: 'flex', flexWrap: 'wrap', overflowY: 'auto' }}>
          {/* Media Section */}
          {!compacto && (lot.video || lot.image) && <div style={{ flex: '1 1 500px', minWidth: 0, background: '#000', minHeight: podeLancar ? 'clamp(140px, 42vw, 400px)' : 'clamp(260px, 60vw, 400px)', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {lot.video ? (
              ytId ? (
                // BUG CORRIGIDO (achado de usabilidade, leilões): faltava
                // &mute=1 — as políticas de autoplay do navegador bloqueiam
                // vídeo com áudio ligado (page.tsx:326 já usava mute=1 no
                // player principal do leilão).
                <iframe
                  width="100%"
                  height="100%"
                  style={{ position: 'absolute', inset: 0, border: 'none' }}
                  src={`https://www.youtube.com/embed/${ytId}?autoplay=1&mute=1`}
                  allow="autoplay; encrypted-media"
                  allowFullScreen
                  title={T.lotVideoTitle(lot.lot_number)}
                ></iframe>
              ) : (
                <video src={lot.video} controls autoPlay style={{ width: '100%', maxHeight: '400px' }}></video>
              )
            ) : (
              <FotoDoLote src={lot.image!} alt={T.lotPhotoAlt(lot.lot_number, lotTitle)} />
            )}
          </div>}

          {/* Details & Bidding Section */}
          <div style={{ flex: '1 1 350px', minWidth: 0, padding: 'clamp(1rem, 4.5vw, 1.5rem)', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

            <div style={{ background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                <div style={{ color: '#94a3b8', fontSize: '0.85rem' }}>{lot.current_bid ? (isClosed || isCancelled ? T.lastBid : T.currentBid) : T.initialBid}</div>
                {isWinning && !isCancelled && (
                  <span style={{ background: 'rgba(34,197,94,0.15)', color: '#22c55e', border: '1px solid rgba(34,197,94,0.4)', borderRadius: '20px', padding: '0.15rem 0.6rem', fontSize: '0.75rem', fontWeight: 700 }}>
                    {isClosed ? T.won : T.winning}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '2rem', fontWeight: 800, color: '#22c55e' }}>
                {BRL.format(currentBid)}
              </div>
            </div>

            {/* Com lance aberto a descrição vem depois dos botões: no celular eles ficavam fora da tela. */}
            {lotDescription && !compacto && (
              <div style={{ order: podeLancar ? 2 : 0, fontSize: '0.9rem', color: '#94a3b8', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
                {lotDescription}
              </div>
            )}

            <div style={{ order: 1, marginTop: podeLancar ? 0 : 'auto', paddingTop: podeLancar ? '1rem' : '1.5rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
              {/* Confirmation step */}
              {pendingBid !== null ? (
                <div style={{ background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: '8px', padding: '1rem', marginBottom: '1rem' }}>
                  <p style={{ color: 'white', marginBottom: '0.75rem', fontWeight: 600 }}>
                    {T.confirmBidQuestion(BRL.format(pendingBid))}
                  </p>
                  {lanceMuitoAlto(pendingBid, minValidBid) && (
                    <p role="alert" style={{ color: '#fbbf24', marginBottom: '0.75rem', fontSize: '0.9rem', fontWeight: 600 }}>
                      {T.highBid(BRL.format(minValidBid))}
                    </p>
                  )}
                  <p style={{ color: '#cbd5e1', marginBottom: '0.75rem', fontSize: '0.85rem', lineHeight: 1.5 }}>
                    {T.commitment}{' '}
                    <Link href="/institucional?page=termos" target="_blank" style={{ color: '#86efac', textDecoration: 'underline' }}>{T.terms}</Link>. {T.contactNotice(organizador)}
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      onClick={confirmBid}
                      disabled={bidding}
                      className="btn btn--accent"
                      style={{ flex: 1, justifyContent: 'center', background: '#22c55e', color: '#000', border: 'none' }}
                      aria-busy={bidding}
                    >
                      {bidding ? T.sending : T.confirm}
                    </button>
                    <button
                      onClick={cancelBid}
                      disabled={bidding}
                      className="btn btn--outline"
                      style={{ flex: 1, justifyContent: 'center', color: '#e2e8f0', borderColor: '#94a3b8' }}
                    >
                      {T.cancel}
                    </button>
                  </div>
                </div>
              ) : isCancelled ? (
                <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', padding: '1rem', color: '#f87171', fontSize: '0.9rem' }}>
                  {T.cancelledNotice}
                </div>
              ) : isClosed ? (
                <div style={{ background: 'rgba(107,114,128,0.1)', border: '1px solid rgba(107,114,128,0.3)', borderRadius: '8px', padding: '1rem', color: '#9ca3af', fontSize: '0.9rem' }}>
                  {isWinning ? T.wonNotice(organizador) : T.closedNotice}
                </div>
              ) : isLive && !aceitaLances ? (
                <div style={{ background: 'rgba(107,114,128,0.1)', border: '1px solid rgba(107,114,128,0.3)', borderRadius: '8px', padding: '1rem', color: '#9ca3af', fontSize: '0.9rem' }}>
                  {T.noBidsNotice}
                </div>
              ) : !isLive ? (
                <div style={{ background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.3)', borderRadius: '8px', padding: '1rem', color: '#fbbf24', fontSize: '0.9rem' }}>
                  {T.notLiveNotice}
                </div>
              ) : isWinning ? (
                <div style={{ background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: '8px', padding: '1rem', color: '#86efac', fontSize: '0.9rem' }}>
                  {T.winningNotice}
                </div>
              ) : !userId ? (
                <Link href={`/login?redirectTo=${encodeURIComponent(voltarPara || pathname || '/leiloes')}`} className="btn btn--accent" style={{ width: '100%', justifyContent: 'center' }}>
                  {T.loginLink}
                </Link>
              ) : semTelefone ? (
                <div role="status" style={{ background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.3)', borderRadius: '8px', padding: '1rem', color: '#fbbf24', fontSize: '0.9rem' }}>
                  <p style={{ margin: '0 0 0.75rem' }}>{T.semTelefone}</p>
                  <Link href="/painel#profile" className="btn btn--accent" style={{ width: '100%', justifyContent: 'center' }}>{T.cadastrarTelefone}</Link>
                </div>
              ) : (
                <>
                  <h4 style={{ marginBottom: '1rem', color: 'white', fontSize: '1rem' }}>{T.quickBids}</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem' }}>
                    {rapidos.map((valor) => (
                      <button
                        key={valor}
                        onClick={() => requestBid(valor)}
                        disabled={bidding}
                        className="btn btn--outline"
                        style={{ padding: '0.6rem 0.4rem', fontSize: '0.9rem', lineHeight: 1.25, minWidth: 0, whiteSpace: 'normal', background: 'rgba(34,197,94,0.1)', borderColor: '#22c55e', color: '#22c55e', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}
                      >
                        <span style={{ fontWeight: 700 }}>{BRL.format(valor)}</span>
                        {valor > currentBid && currentBid > 0 && <span style={{ fontSize: '0.75rem' }}>+ {BRL.format(valor - currentBid)}</span>}
                      </button>
                    ))}
                  </div>

                  {/* BUG CORRIGIDO (3ª varredura): não havia campo de valor
                      manual — a única forma de dar lance eram os 4 botões
                      rápidos. Mantido sempre disponível como alternativa,
                      com o mínimo real (currentBid + step) validado aqui
                      antes de enviar (o servidor valida de novo de qualquer
                      forma). */}
                  <h4 style={{ margin: '1.25rem 0 0.5rem', color: 'white', fontSize: '1rem' }}>{T.orManualBid}</h4>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <CampoValor
                      value={manualBid}
                      onValueChange={(v) => setManualBid(v === '' ? undefined : Number(v))}
                      prefix={`${getCurrencySymbol('BRL')} `}
                      placeholder={T.minLabel(BRL.format(minValidBid))}
                      aria-label={T.manualBidLabel}
                      disabled={bidding}
                      style={{ flex: '1 1 150px', minWidth: 0, padding: '0.75rem', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: '0.9rem' }}
                    />
                    <button
                      onClick={requestManualBid}
                      disabled={bidding}
                      className="btn btn--accent"
                      style={{ flex: '1 0 auto', padding: '0.75rem 1rem', justifyContent: 'center', whiteSpace: 'nowrap' }}
                    >
                      {T.placeBid}
                    </button>
                  </div>
                  <div style={{ color: '#94a3b8', fontSize: '0.8rem', marginTop: '0.35rem' }}>
                    {T.minValidBid(BRL.format(minValidBid))}
                  </div>
                </>
              )}
              {(podeLancar || isClosed) && (
                <p style={{ color: '#94a3b8', fontSize: '0.8rem', lineHeight: 1.5, marginTop: '1rem' }}>{T.responsibility(organizador)}</p>
              )}
            </div>

          </div>

          {!compacto && <FichaAnimal ficha={lot.ficha_animal} lang={lang} tema="escuro"
            extra={{ pai: stripLabelPrefix(lotSire), mae: stripLabelPrefix(lotDam) }} />}
        </div>

      </div>
    </div>
  );
}
