import { getSession, getSupabase } from '@/lib/supabase'

export type SituacaoLance = 'vencendo' | 'superado' | 'maior' | 'nao_foi_o_maior' | 'cancelado' | 'pausado'

export interface MeuLance {
  loteId: string
  numero: string
  titulo: string
  tituloEs: string | null
  imagem: string | null
  meuMaior: number
  atual: number
  quando: string
  situacao: SituacaoLance
  leilao: { slug: string; titulo: string; tituloEs: string | null; organizador: string | null; contato: string | null }
}

export interface LinhaLance {
  lot_id: string
  amount: number | string
  created_at: string
  auction_lots: {
    lot_number: string; title: string; title_es: string | null; image: string | null; current_bid: number | string | null
    auction_events: { slug: string; title: string; title_es: string | null; status: string; organizer: string | null; organizer_contact: string | null; organizer_site?: string | null } | null
  } | null
}

/** Um item por lote, com o maior lance da pessoa. Disputa em aberto vem primeiro. */
export function agruparLances(linhas: LinhaLance[]): MeuLance[] {
  const porLote = new Map<string, MeuLance>()
  for (const l of linhas) {
    const lote = l.auction_lots, ev = lote?.auction_events
    if (!lote || !ev) continue
    const valor = Number(l.amount)
    const visto = porLote.get(l.lot_id)
    if (visto && visto.meuMaior >= valor) continue
    const atual = Number(lote.current_bid) || 0
    // Todo lance supera o anterior: quem tem o valor atual tem o maior lance.
    const lidera = valor === atual
    const situacao: SituacaoLance = ev.status === 'cancelled' ? 'cancelado'
      : ev.status === 'closed' ? (lidera ? 'maior' : 'nao_foi_o_maior')
      : ev.status === 'live' ? (lidera ? 'vencendo' : 'superado')
      : 'pausado'
    porLote.set(l.lot_id, {
      loteId: l.lot_id, numero: lote.lot_number, titulo: lote.title, tituloEs: lote.title_es, imagem: lote.image,
      meuMaior: valor, atual, quando: l.created_at, situacao,
      leilao: { slug: ev.slug, titulo: ev.title, tituloEs: ev.title_es, organizador: ev.organizer, contato: ev.organizer_contact || ev.organizer_site || null },
    })
  }
  const aberto = (m: MeuLance) => (m.situacao === 'superado' ? 0 : m.situacao === 'vencendo' ? 1 : 2)
  return [...porLote.values()].sort((a, b) => aberto(a) - aberto(b) || b.quando.localeCompare(a.quando))
}

export async function getMeusLances(): Promise<MeuLance[]> {
  const session = await getSession()
  if (!session) return []
  const { data, error } = await getSupabase()
    .from('auction_lot_bids')
    .select('lot_id, amount, created_at, auction_lots(lot_number, title, title_es, image, current_bid, auction_events(slug, title, title_es, status, organizer, organizer_contact, organizer_site))')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) throw error
  return agruparLances((data ?? []) as unknown as LinhaLance[])
}
