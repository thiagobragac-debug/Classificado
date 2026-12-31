import type { getSupabase } from '@/lib/supabase'

const n = (quantos: number, um: string, varios: string) => `${quantos.toLocaleString('pt-BR')} ${quantos === 1 ? um : varios}`

/** Frase da confirmação de cancelar: quantos lances existem e quem será avisado. Sem conseguir contar, avisa assim mesmo. */
export async function avisoDeLances(supabase: ReturnType<typeof getSupabase>, leilaoIds: string[]): Promise<string> {
  const { data, count, error } = await supabase
    .from('auction_lot_bids').select('user_id, auction_lots!inner(auction_id)', { count: 'exact' }).in('auction_lots.auction_id', leilaoIds)
  if (error || count === null) return 'Não foi possível contar os lances agora. Quem já deu lance será avisado por e-mail.'
  if (count === 0) return 'Ninguém deu lance ainda.'
  const pessoas = new Set((data || []).map((l: { user_id: string }) => l.user_id)).size
  // O banco devolve no máximo mil linhas: acima disso, o número de pessoas é o mínimo.
  const minimo = (data || []).length < count ? 'pelo menos ' : ''
  return `Já há ${n(count, 'lance', 'lances')} de ${minimo}${n(pessoas, 'pessoa', 'pessoas')}, que ${pessoas === 1 ? 'será avisada' : 'serão avisadas'} por e-mail do cancelamento.`
}
