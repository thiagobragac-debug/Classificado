import type { SupabaseClient } from '@supabase/supabase-js';

export interface LoteComLance { id: string; current_bid?: number | string | null }
export interface Vencedor { name: string | null; display_name: string | null }

// Quem está vencendo cada lote. Só devolve algo para o admin: a leitura de
// auction_lot_bids é restrita ao próprio licitante e ao admin (migration
// 20261226110000). Como todo lance supera o anterior, o vencedor é o lance de
// valor igual ao current_bid do lote.
export async function carregarVencedores(
  supabase: SupabaseClient,
  lotes: LoteComLance[],
): Promise<Record<string, Vencedor>> {
  const comLance = lotes.filter(l => Number(l.current_bid) > 0);
  const lances: { lot_id: string; user_id: string }[] = [];
  // Em blocos, para a URL da consulta não estourar em leilões grandes.
  for (let i = 0; i < comLance.length; i += 50) {
    const filtro = comLance.slice(i, i + 50)
      .map(l => `and(lot_id.eq.${l.id},amount.eq.${Number(l.current_bid)})`).join(',');
    const { data, error } = await supabase.from('auction_lot_bids').select('lot_id, user_id').or(filtro);
    if (error) { console.error('[vencedores-leilao]', error.message); continue; }
    lances.push(...(data ?? []));
  }
  if (!lances.length) return {};

  const { data: perfis, error } = await supabase
    .from('profiles').select('id, name, display_name').in('id', [...new Set(lances.map(l => l.user_id))]);
  if (error) console.error('[vencedores-leilao]', error.message);
  const porId = new Map((perfis ?? []).map(p => [p.id, p as Vencedor]));
  return Object.fromEntries(lances.flatMap(l => {
    const perfil = porId.get(l.user_id);
    return perfil ? [[l.lot_id, perfil]] : [];
  }));
}

// A própria pessoa só enxerga os próprios lances: está vencendo quando o maior
// deles é igual ao lance atual do lote.
export function estaVencendo(lote: LoteComLance, meusLances: Record<string, number>, userId?: string): boolean {
  return !!userId && Number(lote.current_bid) > 0 && meusLances[lote.id] === Number(lote.current_bid);
}

export interface LanceDoLote { id: string; valor: number; nome: string; quando: string }

/** Histórico do lote, do maior para o menor (só o admin lê os de todos). null = falhou. */
export async function carregarLances(supabase: SupabaseClient, loteId: string): Promise<LanceDoLote[] | null> {
  const { data, error } = await supabase
    .from('auction_lot_bids').select('id, user_id, amount, created_at')
    .eq('lot_id', loteId).order('amount', { ascending: false }).limit(500);
  if (error) { console.error('[vencedores-leilao]', error.message); return null; }
  if (!data?.length) return [];
  const { data: perfis } = await supabase
    .from('profiles').select('id, name, display_name').in('id', [...new Set(data.map(l => l.user_id))]);
  const nomes = new Map((perfis ?? []).map(p => [p.id, p.display_name || p.name]));
  return data.map(l => ({ id: l.id, valor: Number(l.amount), nome: nomes.get(l.user_id) || 'Sem nome', quando: l.created_at }));
}
