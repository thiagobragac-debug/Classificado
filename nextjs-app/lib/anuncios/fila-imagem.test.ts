// @vitest-environment node
import { expect, it } from 'vitest'
import sharp from 'sharp'
import { cabeNaMemoria, comVagaDeEnvio, FilaCheia, MAX_BYTES_EM_ENVIO, MAX_ESPERA, naFilaDeImagem } from './fila-imagem'

const pausa = () => new Promise(r => setTimeout(r, 5))
const png = (w: number, h: number, canais: 3 | 4 = 3) => sharp({ create: { width: w, height: h, channels: canais, background: '#3a7' } }).png()

it('uma por vez, na ordem, e quem falha não trava os outros', async () => {
  let juntas = 0, maximo = 0
  const ordem: number[] = []
  const r = await Promise.allSettled([0, 1, 2, 3].map(i => naFilaDeImagem(async () => {
    maximo = Math.max(maximo, ++juntas)
    await pausa()
    juntas--
    ordem.push(i)
    if (i === 1) throw new Error('ruim')
  })))
  expect(maximo).toBe(1)
  expect(ordem).toEqual([0, 1, 2, 3])
  expect(r.map(x => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
})

it('com a fila cheia recusa na hora, e volta a aceitar depois', async () => {
  const aceitas = Array.from({ length: MAX_ESPERA + 1 }, () => naFilaDeImagem(pausa))
  await expect(naFilaDeImagem(pausa)).rejects.toBeInstanceOf(FilaCheia)
  await Promise.all(aceitas)
  await expect(naFilaDeImagem(async () => 'ok')).resolves.toBe('ok')
})

it('aceita foto de câmera de 24 MP e recusa a que não cabe, contando canais e 16 bits', async () => {
  expect(await cabeNaMemoria(await png(6000, 4000).toBuffer())).toBe(true)
  expect(await cabeNaMemoria(await png(6000, 4000, 4).toBuffer())).toBe(false)
  expect(await cabeNaMemoria(await png(4000, 4000).toColourspace('rgb16').toBuffer())).toBe(false)
})

it('limita os envios pelo tamanho somado e por conta, e devolve a vaga mesmo com erro', async () => {
  const solto: (() => void)[] = []
  const segurar = (conta: string, bytes: number) => comVagaDeEnvio(conta, bytes, () => new Promise<void>(ok => solto.push(ok)))
  const presos = [segurar('ana', 1), segurar('ana', 1)]
  await expect(segurar('ana', 1)).rejects.toBeInstanceOf(FilaCheia)
  presos.push(segurar('bia', MAX_BYTES_EM_ENVIO - 2))
  await expect(segurar('caio', 1)).rejects.toBeInstanceOf(FilaCheia)
  solto.forEach(ok => ok()); await Promise.all(presos)
  await expect(comVagaDeEnvio('ana', MAX_BYTES_EM_ENVIO, async () => { throw new Error('ruim') })).rejects.toThrow('ruim')
  await Promise.all([1, 2].map(() => comVagaDeEnvio('ana', MAX_BYTES_EM_ENVIO / 2, pausa)))
})
