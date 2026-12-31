import { getCurrencySymbol } from '@/lib/currency'

/** Sem preço, o painel mostrava "R$ 0,00", como se o item fosse de graça. */
export function precoDoAnuncio(preco: number | string | null | undefined, moeda: string | null | undefined): string {
  return Number(preco) > 0
    ? `${getCurrencySymbol(moeda)} ${Number(preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
    : 'Sem preço informado'
}
