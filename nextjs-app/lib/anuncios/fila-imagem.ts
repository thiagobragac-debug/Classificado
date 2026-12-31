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

/** Soma dos arquivos lidos ao mesmo tempo. Cada um ocupa quase o dobro disso até a conversão. */
export const MAX_BYTES_EM_ENVIO = 40 * 1024 * 1024
/** Por conta: uma pessoa não ocupa todas as vagas. A tela envia uma foto por vez. */
export const MAX_ENVIOS_POR_CONTA = 2

const enviando = new Map<string, number>()
let bytesEmEnvio = 0

/** Reserva a vaga ANTES de ler o arquivo. Sem vaga, lança FilaCheia na hora (a tela tenta de novo). */
export async function comVagaDeEnvio<T>(conta: string, bytes: number, tarefa: () => Promise<T>): Promise<T> {
  const daConta = enviando.get(conta) ?? 0
  if (bytesEmEnvio + bytes > MAX_BYTES_EM_ENVIO || daConta >= MAX_ENVIOS_POR_CONTA) throw new FilaCheia()
  bytesEmEnvio += bytes
  enviando.set(conta, daConta + 1)
  try {
    return await tarefa()
  } finally {
    bytesEmEnvio -= bytes
    const resta = enviando.get(conta)! - 1
    if (resta) enviando.set(conta, resta)
    else enviando.delete(conta)
  }
}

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

/**
 * JPEG, PNG, WebP ou GIF pelos primeiros bytes, sem abrir. O tipo que o navegador declara não vale:
 * um SVG com filtros, chamado de PNG, ocupava o servidor por segundos com poucas centenas de bytes.
 */
export function ehFotoDeVerdade(b: Buffer): boolean {
  const inicio = b.toString('latin1', 0, 12)
  return inicio.startsWith('\xff\xd8\xff') || inicio.startsWith('\x89PNG\r\n\x1a\n') || /^GIF8[79]a/.test(inicio)
    || (inicio.startsWith('RIFF') && inicio.endsWith('WEBP'))
}

/** Lê só o cabeçalho. */
export async function cabeNaMemoria(bytes: Buffer): Promise<boolean> {
  const { width = 0, height = 0, channels = 4, depth } = await sharp(bytes).metadata()
  const porCanal = depth === 'uchar' ? 1 : 2
  return width > 0 && height > 0 && width * height * channels * porCanal <= MAX_BYTES_ABERTA
}
