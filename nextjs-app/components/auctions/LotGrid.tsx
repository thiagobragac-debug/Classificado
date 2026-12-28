'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { imageUrl } from '@/lib/storage';
import { getSupabase } from '@/lib/supabase';
import { estaVencendo } from '@/lib/vencedores-leilao';
import { useLang } from '@/lib/lang-context';
import { formatPrice } from '@/lib/currency';
import { rotuloLote } from '@/lib/rotulo-lote';
import { compararLotes } from '@/lib/lance-minimo';
import { showToast } from '@/lib/toast';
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
    outbid: (lote: string, valor: string) => `Seu lance foi superado no ${lote}: agora está em ${valor}.`,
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
    outbid: (lote: string, valor: string) => `Superaron tu puja en el ${lote}: ahora está en ${valor}.`,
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
}

export default function LotGrid({ lots, isLive, isCancelled = false, isClosed = false, aceitaLances = true, userId, step = 0, auctionId, organizador = '' }: LotGridProps) {
  const router = useRouter();
  const { lang } = useLang();
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const [selectedLot, setSelectedLot] = useState<LotData | null>(null);
  // BUG CORRIGIDO (3ª varredura): a página é Server Component (ISR de 30s) —
  // sem estado local aqui, current_bid só atualizavam com um F5
  // manual ou com o router.refresh() disparado por quem acabou de dar
  // lance. Um espectador com a aba aberta não via lances de OUTROS
  // usuários (confirmado ao vivo: aba travada no valor antigo enquanto
  // outro lance real avançava em outra sessão).
  const [lotsState, setLotsState] = useState<LotData[]>(() => [...lots].sort(compararLotes));

  // Quem deu cada lance não é público (2026-12-26): a pessoa só enxerga os
  // próprios lances. Todo lance precisa superar o anterior, então ela está
  // vencendo quando o maior lance dela é igual ao lance atual do lote.
  const [meusLances, setMeusLances] = useState<Record<string, number>>({});
  const registrarLance = useCallback((lotId: string, amount: number) => {
    setMeusLances(prev => ({ ...prev, [lotId]: Math.max(prev[lotId] ?? 0, amount) }));
  }, []);
  const idsDosLotes = lots.map(l => l.id).join(',');
  useEffect(() => {
    if (!userId || !idsDosLotes) return;
    let ativo = true;
    getSupabase()
      .from('auction_lot_bids')
      .select('lot_id, amount')
      .eq('user_id', userId)
      .in('lot_id', idsDosLotes.split(','))
      .order('amount', { ascending: false })
      .then(({ data, error }: { data: { lot_id: string; amount: number }[] | null; error: { message: string } | null }) => {
        if (error) console.error('[LotGrid] Falha ao carregar os próprios lances:', error.message);
        if (ativo) data?.forEach(b => registrarLance(b.lot_id, Number(b.amount)));
      });
    return () => { ativo = false; };
  }, [userId, idsDosLotes, registrarLance]);

  // Mantém lotsState em sincronia quando o Server Component reenvia props
  // novas (ex.: depois de um router.refresh() do próprio usuário).
  useEffect(() => {
    setLotsState([...lots].sort(compararLotes));
  }, [lots]);

  // Supabase Realtime: assina UPDATE em auction_lots filtrado pelo leilão
  // atual e atualiza current_bid na tela pra todos os
  // espectadores, sem precisar de F5.
  useEffect(() => {
    if (!auctionId) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`auction-lots-${auctionId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'auction_lots',
          filter: `auction_id=eq.${auctionId}`,
        },
        (payload: { new: { id: string; current_bid: number | null } }) => {
          const updated = payload.new;
          setLotsState(prev =>
            prev.map(l =>
              l.id === updated.id
                ? { ...l, current_bid: updated.current_bid ?? undefined }
                : l
            )
          );
        }
      )
      // O leilão entrou ao vivo, encerrou, foi cancelado ou teve os lances
      // desligados: busca o estado novo em vez de esperar um F5.
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'auction_events', filter: `id=eq.${auctionId}` },
        () => router.refresh()
      )
      .subscribe();

    // Celular que ficou com a tela apagada perde os avisos em tempo real.
    const aoVoltar = () => { if (document.visibilityState === 'visible') router.refresh(); };
    document.addEventListener('visibilitychange', aoVoltar);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [auctionId, router]);

  // Avisa quem estava vencendo e foi superado.
  const vencendoAntes = useRef<Set<string>>(new Set());
  useEffect(() => {
    const agora = new Set(lotsState.filter(l => estaVencendo(l, meusLances, userId)).map(l => l.id));
    for (const l of lotsState) {
      if (isLive && vencendoAntes.current.has(l.id) && !agora.has(l.id) && Number(l.current_bid) > (meusLances[l.id] ?? 0)) {
        showToast(T.outbid(rotuloLote(l.lot_number), formatPrice(Number(l.current_bid), 'BRL', lang as 'pt' | 'es')), 'warning');
      }
    }
    vencendoAntes.current = agora;
  }, [lotsState, meusLances, userId, isLive, T, lang]);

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
            // O cartão inteiro abre o lote. O botão continua sendo o caminho de quem
            // usa teclado ou leitor de tela: o clique dele sobe até aqui, e o foco
            // fica nele para voltar ao lugar certo quando a janela fechar.
            <article
              key={lot.id}
              className="ad-card"
              style={{ display: 'flex', flexDirection: 'column' }}
              onClick={e => {
                e.currentTarget.querySelector('button')?.focus({ preventScroll: true });
                setSelectedLot(lot);
              }}
            >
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
                  src={imageUrl(lot.image)}
                  alt={T.lotPhotoAlt(lot.lot_number, lotTitle)}
                  fill
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 280px"
                  style={{ objectFit: 'cover', filter: imgFilter }}
                />
              </div>

              <div className="ad-card__body" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '1.25rem' }}>
                <h3 className="ad-card__title" style={{ fontSize: '1.1rem', marginBottom: '1rem', lineHeight: 1.3 }}>
                  {lotTitle}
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
                  <button
                    type="button"
                    className="btn btn--accent"
                    style={{ flex: 1, justifyContent: 'center' }}
                  >
                    {isLive && aceitaLances ? T.placeBid : T.viewLot}
                  </button>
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
          onClose={() => setSelectedLot(null)}
        />
      )}
    </>
  );
}
