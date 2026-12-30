import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

export async function placeBid(auctionId: string, amount: number | string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // Sanitização de entrada: aceita "1.500,00" (formato BR) ou "1500.00"
  const sanitized = typeof amount === 'string'
    ? amount.replace(/\./g, '').replace(',', '.')
    : amount;
  const numAmount = Number(sanitized);
  if (!isFinite(numAmount) || numAmount <= 0) throw new Error('Valor do lance inválido.');
  // A função deriva o usuário de auth.uid() internamente — nunca aceita
  // p_user_id do cliente. Ver supabase/migrations/20260823140000.
  const { data, error } = await getSupabase().rpc('place_bid_atomic', {
    p_auction_id: auctionId, p_amount: numAmount
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || 'Erro ao processar lance.');
  return data;
}

// FUNCIONALIDADE NOVA: lance por LOTE do "Leilão Virtual"
// (auction_events/auction_lots) — sistema separado do leilão de anúncio
// individual acima (auctions/auction_bids). Antes desta função existir,
// LotBiddingModal chamava placeBid() passando o id do EVENTO, que
// place_bid_atomic procurava na tabela errada (auctions) — todo lance
// falhava com "Leilão não encontrado". Ver
// supabase/migrations/20260824160000_add_lot_bidding_system.sql.
export async function placeLotBid(lotId: string, amount: number | string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  const sanitized = typeof amount === 'string'
    ? amount.replace(/\./g, '').replace(',', '.')
    : amount;
  const numAmount = Number(sanitized);
  if (!isFinite(numAmount) || numAmount <= 0) throw new Error('Valor do lance inválido.');
  const { data, error } = await getSupabase().rpc('place_lot_bid_atomic', {
    p_lot_id: lotId, p_amount: numAmount
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error || 'Erro ao processar lance.');
  // Avisa por e-mail quem foi superado. O lance já está gravado: falha aqui não importa a quem deu o lance.
  if (data.bid_id) {
    fetch('/api/auctions/bid-notice', {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bidId: data.bid_id }),
    }).catch(() => {});
  }
  return data;
}
