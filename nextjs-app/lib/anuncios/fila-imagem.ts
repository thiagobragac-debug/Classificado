import sharp from 'sharp'

// O servidor tem 512 MB para tudo. Medido em 30/12/2026: um PNG de 164 KB com 50
// megapixels gasta ~300 MB na conversão, e duas ao mesmo tempo derrubam o site.
// Por isso: uma conversão por vez, e a imagem é recusada pelo cabeçalho, antes de abrir.

/** Tamanho da imagem aberta na memória. 6000 x 4000 em 3 canais (câmera de 24 MP) = 72 MB. */
const MAX_BYTES_ABERTA = 75_000_000
/** Quantos esperam a vez. Cada um segura até 10 MB do arquivo enviado. */
export const MAX_ESPERA = 6

// O cache do sharp guardaria imagens já convertidas nessa mesma memória.
sharp.cache(false)

export class FilaCheia extends Error {}

let ultima: Promise<unknown> = Promise.resolve()
let naFila = 0

/** Roda uma tarefa por vez, na ordem de chegada. Com a fila cheia, lança FilaCheia na hora. */
export async function naFilaDeImagem<T>(tarefa: () => Promise<T>): Promise<T> {
  if (naFila > MAX_ESPERA) throw new FilaCheia()
  naFila++
  const minha = ultima.then(tarefa)
  ultima = minha.catch(() => {})
  try {
    return await minha
  } finally {
    naFila--
  }
}

/** Lê só o cabeçalho. */
export async function cabeNaMemoria(bytes: Buffer): Promise<boolean> {
  const { width = 0, height = 0, channels = 4, depth } = await sharp(bytes).metadata()
  const porCanal = depth === 'uchar' ? 1 : 2
  return width > 0 && height > 0 && width * height * channels * porCanal <= MAX_BYTES_ABERTA
}
