'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useLang } from '@/lib/idioma/lang-context';
import { formatPrice } from '@/lib/currency';
import { estaVencendo } from '@/lib/leiloes/vencedores-leilao';
import LotBiddingModal, { TEXTO_LANCE, type LotData } from './LotBiddingModal';
import { useLotesAoVivo } from './useLotesAoVivo';
import styles from './lote.module.css';

const TEXTO = {
  pt: { atual: 'Lance atual', ultimo: 'Último lance', inicial: 'Lance inicial', agendado: 'Os lances abrem quando o leilão começar.' },
  es: { atual: 'Puja actual', ultimo: 'Última puja', inicial: 'Puja inicial', agendado: 'Las pujas abren cuando empiece el remate.' },
} as const;

/** Valor do lote, atualizado na hora, e o caminho para dar lance. */
export function QuadroDoLote({ lotes, situacao, aceitaLances, step, auctionId, organizador, userId, caminho, children }: {
  lotes: [LotData]; situacao: string; aceitaLances: boolean; step: number; auctionId: string; organizador: string; userId?: string; caminho: string; children: ReactNode;
}) {
  const { lang } = useLang();
  const T = TEXTO[lang];
  const L = TEXTO_LANCE[lang];
  const aoVivo = situacao === 'live', encerrado = situacao === 'closed', cancelado = situacao === 'cancelled';
  const { lotsState, meusLances, registrarLance } = useLotesAoVivo({ lots: lotes, isLive: aoVivo, userId, auctionId });
  const [aberto, setAberto] = useState(false);
  const lote = lotsState[0];
  const vencendo = estaVencendo(lote, meusLances, userId);
  const aviso = cancelado ? L.cancelledNotice
    : encerrado ? (vencendo ? L.wonNotice(organizador) : L.closedNotice)
    : !aceitaLances ? L.noBidsNotice
    : !aoVivo ? T.agendado
    : vencendo ? L.winningNotice : null;

  return (
    <>
      <div aria-live="polite">
        <p className={styles.rotulo}>{lote.current_bid ? (encerrado || cancelado ? T.ultimo : T.atual) : T.inicial}</p>
        <p className={styles.valor}>{formatPrice(lote.current_bid || lote.min_bid || 0, 'BRL', lang)}</p>
      </div>
      {aviso ? <p className={vencendo && !cancelado ? `${styles.aviso} ${styles.avisoBom}` : styles.aviso}>{aviso}</p>
        : userId ? <button type="button" className="btn btn--accent" onClick={() => setAberto(true)}>{L.placeBid}</button>
        : <Link href={`/login?redirectTo=${encodeURIComponent(caminho)}`} className="btn btn--accent">{L.loginLink}</Link>}
      {children}
      {aberto && (
        <LotBiddingModal compacto lot={lote} userId={userId} isWinning={vencendo} onBidPlaced={registrarLance} isLive={aoVivo} aceitaLances={aceitaLances}
          isCancelled={cancelado} isClosed={encerrado} step={step} organizador={organizador} onClose={() => setAberto(false)} />
      )}
    </>
  );
}
