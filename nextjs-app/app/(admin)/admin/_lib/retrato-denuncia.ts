/** Cópia do anúncio guardada na hora da denúncia (reports.ad_snapshot). Vazia nas denúncias antigas. */
export type RetratoDoAnuncio = {
  title_pt?: string | null
  description?: string | null
  price?: number | string | null
  currency?: string | null
  images?: string[] | null
  video_url?: string | null
  city?: string | null
  state?: string | null
  updated_at?: string | null
}

export type CampoMudado = 'título' | 'texto' | 'preço' | 'fotos' | 'vídeo'

const texto = (v?: string | null) => (v ?? '').replace(/\s+/g, ' ').trim()
const fotos = (v: unknown): string[] => Array.isArray(v) ? v.filter(f => typeof f === 'string') : []

/** O que o vendedor mudou depois da denúncia. Campo que não veio na cópia não conta como mudança. */
export function mudouDesdeADenuncia(antes: RetratoDoAnuncio | null | undefined, agora: RetratoDoAnuncio | null | undefined): CampoMudado[] {
  if (!antes || !agora) return []
  const mudou: CampoMudado[] = []
  if ('title_pt' in antes && texto(antes.title_pt) !== texto(agora.title_pt)) mudou.push('título')
  if ('description' in antes && texto(antes.description) !== texto(agora.description)) mudou.push('texto')
  if ('price' in antes && (Number(antes.price ?? 0) !== Number(agora.price ?? 0) || (antes.currency && antes.currency !== agora.currency))) mudou.push('preço')
  if ('images' in antes && JSON.stringify(fotos(antes.images)) !== JSON.stringify(fotos(agora.images))) mudou.push('fotos')
  if ('video_url' in antes && texto(antes.video_url) !== texto(agora.video_url)) mudou.push('vídeo')
  return mudou
}

/** 'título, texto e preço' */
export const emLista = (itens: string[]) => itens.length < 2 ? itens.join('') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`
