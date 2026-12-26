'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { NumericFormat } from 'react-number-format';
import { placeLotBid } from '@/lib/supabase';
import { showToast } from '@/lib/toast';
import { useLang } from '@/lib/lang-context';
import { formatPrice, getCurrencySymbol } from '@/lib/currency';
import { rotuloLote } from '@/lib/rotulo-lote';
import { idDoYoutube } from '@/lib/youtube';
import { lanceMinimo, lanceMuitoAlto, lancesRapidos } from '@/lib/lance-minimo';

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
}

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): componente inteiro
// (toasts, avisos, labels, aria-labels) ficava fixo em português mesmo com
// ES selecionado — nunca importava useLang(). Strings novas que não existem
// no dicionário global (lib/constants.ts) seguem o mesmo padrão local já
// usado em components/ads/AdsSidebar.tsx.
const TRANSLATIONS = {
  pt: {
    closeModal: 'Fechar modal',
    noMedia: 'Sem mídia',
    currentBid: 'LANCE ATUAL',
    lastBid: 'ÚLTIMO LANCE',
    initialBid: 'LANCE INICIAL',
    winning: 'Você está vencendo!',
    won: 'Seu lance foi o maior',
    winningNotice: 'O maior lance é seu. Se alguém superar, avisamos aqui.',
    wonNotice: (org: string) => `O maior lance registrado foi o seu. O resultado depende de confirmação ${org ? `de ${org}` : 'da leiloeira'}, que combina pagamento e entrega com você.`,
    raised: (amount: string) => `O lance subiu. Agora o mínimo é ${amount}.`,
    highBid: (amount: string) => `Confira o valor: o lance mínimo agora é ${amount}.`,
    responsibility: (org: string) => `O Tauze Class divulga o leilão e registra os lances. O leilão, os lotes, o pagamento e a entrega são de responsabilidade ${org ? `de ${org}` : 'da leiloeira e do vendedor'}.`,
    commitment: 'Ao confirmar, você se compromete com este valor e concorda com os',
    terms: 'Termos de Uso',
    loginLink: 'Entrar para dar lances',
    notInformed: 'Não informado',
    confirmBidQuestion: (amount: string) => `Confirmar lance de ${amount}?`,
    sending: 'Enviando…',
    confirm: 'Confirmar',
    cancel: 'Cancelar',
    cancelledNotice: 'Este leilão foi cancelado. Não é possível dar lances.',
    noBidsNotice: 'Este leilão não recebe lances pelo site.',
    notLiveNotice: 'Este leilão ainda não está ao vivo. Lances abrem quando a transmissão iniciar.',
    closedNotice: 'Este leilão já foi encerrado. Não é mais possível dar lances.',
    quickBids: 'Lances Rápidos',
    orManualBid: 'Ou dê um lance manual',
    manualBidLabel: 'Valor do lance manual',
    minLabel: (amount: string) => `Mínimo: ${amount}`,
    placeBid: 'Dar Lance',
    minValidBid: (amount: string) => `Lance mínimo válido: ${amount}`,
    lotTitle: (num: string, title: string) => `${rotuloLote(num)} — ${title}`,
    lotVideoTitle: (num: string) => `Vídeo do lote ${num}`,
    lotPhotoAlt: (num: string, title: string) => `Foto do lote ${num}: ${title}`,
    sire: 'Pai',
    dam: 'Mãe',
    // Avisos antecipados de UI (o RPC continua sendo a validação real)
    cancelledToast: 'Este leilão foi cancelado — não é possível dar lances.',
    notLiveToast: 'Este leilão ainda não está ao vivo — lances abrem quando a transmissão iniciar.',
    loginRequired: 'Você precisa estar logado para dar lances.',
    minBidToast: (amount: string) => `O lance deve ser de pelo menos ${amount}.`,
    emptyBid: 'Informe um valor de lance.',
    bidSuccess: (amount: string) => `Lance de ${amount} registrado com sucesso!`,
    bidGenericError: 'Erro ao registrar lance.',
  },
  es: {
    closeModal: 'Cerrar modal',
    noMedia: 'Sin contenido multimedia',
    currentBid: 'PUJA ACTUAL',
    lastBid: 'ÚLTIMA PUJA',
    initialBid: 'PUJA INICIAL',
    winning: '¡Estás ganando!',
    won: 'Tu puja fue la más alta',
    winningNotice: 'La puja más alta es tuya. Si alguien la supera, te avisamos aquí.',
    wonNotice: (org: string) => `La puja más alta registrada fue la tuya. El resultado depende de la confirmación ${org ? `de ${org}` : 'de la casa de remates'}, que coordina el pago y la entrega contigo.`,
    raised: (amount: string) => `La puja subió. Ahora el mínimo es ${amount}.`,
    highBid: (amount: string) => `Revisá el valor: la puja mínima ahora es ${amount}.`,
    responsibility: (org: string) => `Tauze Class publica el remate y registra las pujas. El remate, los lotes, el pago y la entrega son responsabilidad ${org ? `de ${org}` : 'de la casa de remates y del vendedor'}.`,
    commitment: 'Al confirmar, te comprometés con este valor y aceptás los',
    terms: 'Términos de Uso',
    loginLink: 'Ingresar para pujar',
    notInformed: 'No informado',
    confirmBidQuestion: (amount: string) => `¿Confirmar puja de ${amount}?`,
    sending: 'Enviando…',
    confirm: 'Confirmar',
    cancel: 'Cancelar',
    cancelledNotice: 'Este remate fue cancelado. No es posible pujar.',
    noBidsNotice: 'Este remate no recibe pujas por el sitio.',
    notLiveNotice: 'Este remate todavía no está en vivo. Las pujas abren cuando comience la transmisión.',
    closedNotice: 'Este remate ya fue finalizado. Ya no es posible pujar.',
    quickBids: 'Pujas Rápidas',
    orManualBid: 'O hacé una puja manual',
    manualBidLabel: 'Valor de la puja manual',
    minLabel: (amount: string) => `Mínimo: ${amount}`,
    placeBid: 'Pujar',
    minValidBid: (amount: string) => `Puja mínima válida: ${amount}`,
    lotTitle: (num: string, title: string) => `${rotuloLote(num)} — ${title}`,
    lotVideoTitle: (num: string) => `Video del lote ${num}`,
    lotPhotoAlt: (num: string, title: string) => `Foto del lote ${num}: ${title}`,
    sire: 'Padre',
    dam: 'Madre',
    cancelledToast: 'Este remate fue cancelado — no es posible pujar.',
    notLiveToast: 'Este remate todavía no está en vivo — las pujas abren cuando comience la transmisión.',
    loginRequired: 'Necesitás iniciar sesión para pujar.',
    minBidToast: (amount: string) => `La puja debe ser de al menos ${amount}.`,
    emptyBid: 'Ingresá un valor de puja.',
    bidSuccess: (amount: string) => `¡Puja de ${amount} registrada con éxito!`,
    bidGenericError: 'Error al registrar la puja.',
  },
} as const;

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): as mensagens de erro do
// RPC place_lot_bid_atomic (e do guard-clause equivalente em
// lib/supabase.ts:placeLotBid) vêm cruas em português direto do Postgres —
// não dá pra mudar a migration/RPC de leilão fora de coordenação com outras
// frentes, então mapeamos as strings conhecidas pra uma versão em espanhol
// aqui na UI antes de exibir no toast. Fallback: mostra a string crua se
// não reconhecer (nunca esconde o erro real do usuário).
const KNOWN_BID_ERRORS_ES: Record<string, string> = {
  'Não autenticado': 'No autenticado',
  'Lote não encontrado': 'Lote no encontrado',
  'Este leilão não está ao vivo': 'Este remate no está en vivo',
  'Este leilão não está aceitando lances no momento': 'Este remate no está aceptando pujas en este momento',
  'Erro ao processar o lance. Tente novamente.': 'Error al procesar la puja. Intentá de nuevo.',
  'Erro ao processar lance.': 'Error al procesar la puja.',
  'Valor do lance inválido.': 'Valor de la puja inválido.',
  'Confirme seu e-mail antes de dar lances.': 'Confirmá tu correo antes de pujar.',
  'Sua conta está bloqueada e não pode dar lances.': 'Tu cuenta está bloqueada y no puede pujar.',
  'Você já tem o maior lance neste lote.': 'Ya tenés la puja más alta en este lote.',
};

function translateBidError(msg: string, lang: string): string {
  const minimo = msg.match(/^Lance deve ser de pelo menos ([\d.]+)$/);
  if (minimo) {
    const valor = formatPrice(Number(minimo[1]), 'BRL', lang as 'pt' | 'es');
    return lang === 'es' ? `La puja debe ser de al menos ${valor}.` : `O lance deve ser de pelo menos ${valor}.`;
  }
  if (lang !== 'es') return msg;
  if (KNOWN_BID_ERRORS_ES[msg]) return KNOWN_BID_ERRORS_ES[msg];
  return msg;
}

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): auction_lots.sire/dam
// (e sire_es/dam_es) já vêm do banco com o rótulo embutido no próprio texto
// (ex.: sire = "Pai: REM Armador", sire_es = "Padre: REM Armador" —
// confirmado contra produção) — o componente prefixava "Pai:"/"Mãe:" de
// novo por cima, duplicando ("Pai: Pai: REM Armador"). Em vez de confiar
// que o dado SEMPRE vem com o prefixo (frágil), removemos qualquer prefixo
// pt/es já embutido no valor e deixamos só o componente controlar o rótulo
// — funciona tanto com dado prefixado quanto sem prefixo.
function stripLabelPrefix(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/^\s*(pai|m[aã]e|padre|madre)\s*:\s*/i, '').trim();
}

export default function LotBiddingModal({ lot, onClose, userId, isWinning = false, onBidPlaced, isLive = true, aceitaLances = true, isCancelled = false, isClosed = false, step = 0, organizador = '' }: LotBiddingModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { lang } = useLang();
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  // BUG CORRIGIDO (validação do zero, rodada 6): Intl.NumberFormat com
  // locale es-AR não tem símbolo de BRL no CLDR — mostrava "BRL 160,00" em
  // vez de "R$ 160,00" em espanhol (ver lib/currency.ts). BRL.format(x)
  // continua funcionando igual nos usos abaixo, só a implementação mudou.
  const BRL = { format: (amount: number) => formatPrice(amount, 'BRL', lang as 'pt' | 'es') };
  const [bidding, setBidding] = useState(false);
  const [pendingBid, setPendingBid] = useState<number | null>(null);
  const [manualBid, setManualBid] = useState<number | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = 'lot-modal-title';

  const currentBid = lot ? (lot.current_bid || lot.min_bid || 0) : 0;
  const minValidBid = lanceMinimo(lot?.current_bid, lot?.min_bid, step);

  // Alguém deu um lance maior enquanto a confirmação estava aberta: o valor
  // escolhido seria recusado, então volta para a escolha e avisa.
  useEffect(() => {
    if (pendingBid !== null && !bidding && pendingBid < minValidBid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reage a lance que chega de fora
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
    setPendingBid(amount);
  }, [userId, minValidBid, isLive, aceitaLances, isCancelled, T, BRL]);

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
      router.refresh();
    } catch (err: unknown) {
      // BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): a mensagem vem
      // crua em português direto do RPC (place_lot_bid_atomic) ou do
      // guard-clause de lib/supabase.ts:placeLotBid — mapeia pra espanhol
      // quando reconhecida, com fallback pra string crua.
      const msg = err instanceof Error ? err.message : T.bidGenericError;
      showToast(translateBidError(msg, lang), 'error');
    } finally {
      setBidding(false);
    }
  }, [pendingBid, userId, lot, onClose, onBidPlaced, T, BRL, lang]);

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
        style={{ background: '#0f172a', width: '100%', maxWidth: '900px', borderRadius: '12px', overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}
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
          <div style={{ flex: '1 1 500px', background: '#000', minHeight: '300px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {lot.video ? (
              ytId ? (
                // BUG CORRIGIDO (achado de usabilidade, leilões): faltava
                // &mute=1 — as políticas de autoplay do navegador bloqueiam
                // vídeo com áudio ligado (page.tsx:326 já usava mute=1 no
                // player principal do leilão).
                <iframe
                  width="100%"
                  height="100%"
                  style={{ minHeight: '400px', border: 'none' }}
                  src={`https://www.youtube.com/embed/${ytId}?autoplay=1&mute=1`}
                  allow="autoplay; encrypted-media"
                  allowFullScreen
                  title={T.lotVideoTitle(lot.lot_number)}
                ></iframe>
              ) : (
                <video src={lot.video} controls autoPlay style={{ width: '100%', maxHeight: '400px' }}></video>
              )
            ) : lot.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lot.image} alt={T.lotPhotoAlt(lot.lot_number, lotTitle)} style={{ width: '100%', maxHeight: '400px', objectFit: 'contain' }} />
            ) : (
              <span style={{ color: '#94a3b8' }}>{T.noMedia}</span>
            )}
          </div>

          {/* Details & Bidding Section */}
          <div style={{ flex: '1 1 350px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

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

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {/* BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): sire/dam já
                  vêm do banco com o rótulo embutido no texto ("Pai: REM
                  Armador") — remove qualquer prefixo pt/es pré-existente e
                  deixa só o componente controlar o rótulo, evitando
                  duplicação ("Pai: Pai: REM Armador"). */}
              {/* Máquina e imóvel não têm filiação: sem nenhum dos dois, some. */}
              {(stripLabelPrefix(lotSire) || stripLabelPrefix(lotDam)) && (
                <>
                  <div style={{ fontSize: '0.9rem', color: '#cbd5e1' }}><strong>{T.sire}:</strong> {stripLabelPrefix(lotSire) || T.notInformed}</div>
                  <div style={{ fontSize: '0.9rem', color: '#cbd5e1' }}><strong>{T.dam}:</strong> {stripLabelPrefix(lotDam) || T.notInformed}</div>
                </>
              )}
              {lotDescription && (
                <div style={{ fontSize: '0.9rem', color: '#94a3b8', marginTop: '0.5rem', lineHeight: 1.5 }}>
                  {lotDescription}
                </div>
              )}
            </div>

            <div style={{ marginTop: 'auto', paddingTop: '1.5rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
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
                    <Link href="/institucional?page=termos" target="_blank" style={{ color: '#86efac', textDecoration: 'underline' }}>{T.terms}</Link>.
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
                      style={{ flex: 1, justifyContent: 'center' }}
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
                <Link href={`/login?redirectTo=${encodeURIComponent(pathname || '/leiloes')}`} className="btn btn--accent" style={{ width: '100%', justifyContent: 'center' }}>
                  {T.loginLink}
                </Link>
              ) : (
                <>
                  <h4 style={{ marginBottom: '1rem', color: 'white', fontSize: '1rem' }}>{T.quickBids}</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    {rapidos.map((valor) => (
                      <button
                        key={valor}
                        onClick={() => requestBid(valor)}
                        disabled={bidding}
                        className="btn btn--outline"
                        style={{ padding: '0.6rem 0.75rem', fontSize: '0.9rem', lineHeight: 1.25, background: 'rgba(34,197,94,0.1)', borderColor: '#22c55e', color: '#22c55e', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}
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
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <NumericFormat
                      value={manualBid ?? ''}
                      onValueChange={(values) => setManualBid(values.floatValue)}
                      thousandSeparator="."
                      decimalSeparator=","
                      prefix={`${getCurrencySymbol('BRL')} `}
                      decimalScale={2}
                      allowNegative={false}
                      placeholder={T.minLabel(BRL.format(minValidBid))}
                      aria-label={T.manualBidLabel}
                      disabled={bidding}
                      style={{ flex: 1, padding: '0.75rem', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.05)', color: 'white', fontSize: '0.9rem' }}
                    />
                    <button
                      onClick={requestManualBid}
                      disabled={bidding}
                      className="btn btn--accent"
                      style={{ padding: '0.75rem 1rem', justifyContent: 'center', whiteSpace: 'nowrap' }}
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
        </div>

      </div>
    </div>
  );
}
