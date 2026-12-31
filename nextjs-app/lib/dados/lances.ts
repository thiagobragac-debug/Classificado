import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

// Lance por LOTE do "Leilão Virtual" (auction_events/auction_lots/auction_lot_bids). O leilão
// antigo, de anúncio individual (auctions/auction_bids), saiu do site e não aceita mais lances.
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
