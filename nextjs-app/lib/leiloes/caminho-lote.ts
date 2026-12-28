// Endereço da página de um lote: /leiloes/{leilao}/lote-01. Sem número, ou com
// dois lotes de mesmo número, usa o id, que a página também aceita.
interface Lote { id: string; lot_number: string }

export const slugDoLote = (numero: string): string =>
  'lote-' + String(numero ?? '').replace(/^\s*lote\s*/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function caminhoDoLote(leilao: string, lote: Lote, lotes: Lote[]): string {
  const slug = slugDoLote(lote.lot_number)
  const serve = slug !== 'lote-' && !lotes.some(l => l.id !== lote.id && slugDoLote(l.lot_number) === slug)
  return `/leiloes/${leilao}/${serve ? slug : lote.id}`
}

export const acharLote = <T extends Lote>(lotes: T[], param: string): T | undefined =>
  lotes.find(l => l.id === param) ?? lotes.find(l => slugDoLote(l.lot_number) === param.toLowerCase())
