import { idDoYoutube } from '@/lib/leiloes/youtube'
import { isSafeExternalUrl } from '@/lib/seguranca/safe-url'

/** Vídeo de lote: YouTube (vira ID) ou arquivo de vídeo direto. null = o site não consegue tocar. */
export function normalizarVideoDoLote(valor: string): string | null {
  const v = valor.trim()
  const id = idDoYoutube(v)
  if (id) return id
  return isSafeExternalUrl(v) && /\.(mp4|webm|mov|m4v|ogg)$/i.test(new URL(v).pathname) ? v : null
}
