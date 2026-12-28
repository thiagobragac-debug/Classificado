'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabase } from '@/lib/supabase';
import { estaVencendo } from '@/lib/leiloes/vencedores-leilao';
import { useLang } from '@/lib/idioma/lang-context';
import { formatPrice } from '@/lib/currency';
import { rotuloLote } from '@/lib/leiloes/rotulo-lote';
import { compararLotes } from '@/lib/leiloes/lance-minimo';
import { showToast } from '@/lib/toast';
import type { LotData } from './LotBiddingModal';

const TRANSLATIONS = {
  pt: { outbid: (lote: string, valor: string) => `Seu lance foi superado no ${lote}: agora está em ${valor}.` },
  es: { outbid: (lote: string, valor: string) => `Superaron tu puja en el ${lote}: ahora está en ${valor}.` },
} as const;

/**
 * Lotes com o valor em tempo real e os lances da própria pessoa. Usado na
 * grade do leilão e na página de cada lote. `lots` precisa vir do servidor:
 * uma lista criada a cada desenho da tela reiniciaria o estado sem parar.
 */
export function useLotesAoVivo({ lots, isLive, userId, auctionId }: { lots: LotData[]; isLive: boolean; userId?: string; auctionId?: string }) {
  const router = useRouter();
  const { lang } = useLang();
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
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

  return { lotsState, meusLances, registrarLance };
}
