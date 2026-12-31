'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { imageUrl, SEM_FOTO } from '@/lib/anuncios/storage';
import { estaVencendo } from '@/lib/leiloes/vencedores-leilao';
import { useLang } from '@/lib/idioma/lang-context';
import { formatPrice } from '@/lib/currency';
import { rotuloLote } from '@/lib/leiloes/rotulo-lote';
import { caminhoDoLote } from '@/lib/leiloes/caminho-lote';
import { localizedPath } from '@/lib/idioma/locale';
import { useLotesAoVivo } from './useLotesAoVivo';
import { LotData } from './LotBiddingModal';
import LotBiddingModal from './LotBiddingModal';

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): componente inteiro
// (estado vazio, "LOTE N", indicador de vencedor, LANCE ATUAL/INICIAL,
// botão "Dar Lance"/"Ver Lote") ficava fixo em português mesmo com ES
// selecionado — nunca importava useLang(). Strings novas que não existem
// no dicionário global (lib/constants.ts) seguem o mesmo padrão local já
// usado em components/ads/AdsSidebar.tsx.
const TRANSLATIONS = {
  pt: {
    empty: 'Nenhum lote cadastrado para este leilão.',
    winning: 'Você está vencendo!',
    won: 'Seu lance foi o maior',
    currentBid: 'LANCE ATUAL',
    lastBid: 'ÚLTIMO LANCE',
    initialBid: 'LANCE INICIAL',
    placeBid: 'Dar Lance',
    viewLot: 'Ver Lote',
    lotPhotoAlt: (num: string, title: string) => `Foto do lote ${num}: ${title}`,
  },
  es: {
    empty: 'Ningún lote registrado para este remate.',
    winning: '¡Estás ganando!',
    won: 'Tu puja fue la más alta',
    currentBid: 'PUJA ACTUAL',
    lastBid: 'ÚLTIMA PUJA',
    initialBid: 'PUJA INICIAL',
    placeBid: 'Pujar',
    viewLot: 'Ver Lote',
    lotPhotoAlt: (num: string, title: string) => `Foto del lote ${num}: ${title}`,
  },
} as const;

interface LotGridProps {
  lots: LotData[];
  isLive: boolean;
  isCancelled?: boolean;
  // false = só vitrine: o banco recusa qualquer lance neste leilão.
  aceitaLances?: boolean;
  // BUG CORRIGIDO (varredura cruzada de cenários): sem isso, um leilão
  // encerrado (status='closed') caía no mesmo branch !isLive de um leilão
  // AGENDADO no modal de lance, mostrando "ainda não está ao vivo" pra um
  // leilão que já terminou.
  isClosed?: boolean;
  userId?: string;
  // BUG CORRIGIDO (3ª varredura): auction_events.step nunca chegava até o
  // modal de lances — necessário para calcular o mínimo real de lance.
  step?: number;
  // BUG CORRIGIDO (3ª varredura): usado para filtrar a subscription do
  // Supabase Realtime (postgres_changes) só nos lotes deste leilão.
  auctionId?: string;
  organizador?: string;
  // Para o endereço da página de cada lote.
  leilaoSlug: string;
}

export default function LotGrid({ lots, isLive, isCancelled = false, isClosed = false, aceitaLances = true, userId, step = 0, auctionId, organizador = '', leilaoSlug }: LotGridProps) {
  const { lang } = useLang();
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const [selectedLot, setSelectedLot] = useState<LotData | null>(null);
  const { lotsState, meusLances, registrarLance } = useLotesAoVivo({ lots, isLive, userId, auctionId });

  // Mantém o modal aberto (se houver) em sincronia com atualizações em
  // tempo real do lote que ele está exibindo.
  useEffect(() => {
    setSelectedLot(prev => {
      if (!prev) return prev;
      const fresh = lotsState.find(l => l.id === prev.id);
      if (fresh && fresh.current_bid !== prev.current_bid) {
        return fresh;
      }
      return prev;
    });
  }, [lotsState]);

  if (!lotsState || lotsState.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem 0', color: 'var(--clr-text-light)' }}>
        {T.empty}
      </div>
    );
  }

  return (
    <>
      <div className="ads-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', marginTop: '2rem' }}>
        {lotsState.map(lot => {
          const currentBid = lot.current_bid || lot.min_bid || 0;
          const imgFilter = isClosed || isCancelled ? 'grayscale(80%) opacity(0.85)' : 'none';
          const isWinning = estaVencendo(lot, meusLances, userId);
          // Coluna nova (auditoria de i18n, 2026-08-26/27) — fallback pra title.
          const lotTitle = lang === 'es' && lot.title_es ? lot.title_es : lot.title;

          return (
            // O link do título cobre o cartão inteiro e abre a página do lote. Ao
            // vivo, "Dar Lance" fica por cima dele e abre só a janela do lance,
            // para ninguém perder a transmissão desta página.
            <article key={lot.id} className="ad-card" style={{ position: 'relative', display: 'flex', flexDirection: 'column' }}>
              <div className="ad-card__image" style={{ position: 'relative', height: '200px' }}>
                <div style={{ position: 'absolute', top: '1rem', left: '1rem', background: '#020617', color: '#fff', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.85rem', fontWeight: 700, zIndex: 10 }}>
                  {rotuloLote(lot.lot_number)}
                </div>
                {isWinning && !isCancelled && (
                  <div style={{ position: 'absolute', top: '1rem', right: '1rem', background: '#22c55e', color: '#000', padding: '0.2rem 0.6rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 700, zIndex: 10 }}>
                    {isClosed ? T.won : T.winning}
                  </div>
                )}
                <Image
                  miniatura
                  src={imageUrl(lot.image, SEM_FOTO)}
                  alt={T.lotPhotoAlt(lot.lot_number, lotTitle)}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 280px"
                  style={{ objectFit: 'cover', filter: imgFilter }}
                />
              </div>

              <div className="ad-card__body" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '1.25rem' }}>
                <h3 className="ad-card__title" style={{ fontSize: '1.1rem', marginBottom: '1rem', lineHeight: 1.3 }}>
                  <Link href={localizedPath(caminhoDoLote(leilaoSlug, lot, lotsState), lang as 'pt' | 'es')}>
                    {lotTitle}
                    <span style={{ position: 'absolute', inset: 0, zIndex: 11 }} />
                  </Link>
                </h3>

                <div style={{ background: 'var(--clr-bg-alt)', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.75rem', color: '#475569', marginBottom: '0.2rem' }}>
                    {/* BUG CORRIGIDO (validação do zero, 3ª rodada): o rótulo
                        dependia só de isLive — um leilão cancelado (ou
                        encerrado) que já tinha recebido lance real mostrava
                        "LANCE INICIAL" sobre um valor que na verdade é o
                        último lance de verdade. Depende de existir lance
                        real, não do status do leilão. */}
                    {lot.current_bid ? (isClosed || isCancelled ? T.lastBid : T.currentBid) : T.initialBid}
                  </div>
                  <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#15803d' }}>
                    {formatPrice(currentBid, 'BRL', lang as 'pt' | 'es')}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto' }}>
                  {isLive && aceitaLances ? (
                    <button
                      type="button"
                      className="btn btn--accent"
                      style={{ flex: 1, justifyContent: 'center', position: 'relative', zIndex: 12 }}
                      onClick={() => setSelectedLot(lot)}
                    >
                      {T.placeBid}
                    </button>
                  ) : (
                    <span className="btn btn--accent" aria-hidden="true" style={{ flex: 1, justifyContent: 'center' }}>{T.viewLot}</span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {selectedLot && (
        <LotBiddingModal
          lot={selectedLot}
          userId={userId}
          isWinning={estaVencendo(selectedLot, meusLances, userId)}
          onBidPlaced={registrarLance}
          isLive={isLive}
          aceitaLances={aceitaLances}
          isCancelled={isCancelled}
          isClosed={isClosed}
          step={step}
          organizador={organizador}
          voltarPara={localizedPath(caminhoDoLote(leilaoSlug, selectedLot, lotsState), lang as 'pt' | 'es')}
          onClose={() => setSelectedLot(null)}
        />
      )}
    </>
  );
}
