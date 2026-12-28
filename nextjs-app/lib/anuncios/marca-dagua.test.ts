// @vitest-environment node
import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { aplicarMarcaDagua } from './marca-dagua'

/** Média de brilho de uma região de uma foto cinza que recebeu a marca. */
async function claro(w: number, h: number) {
  const foto = await sharp({ create: { width: w, height: h, channels: 3, background: '#404040' } }).png().toBuffer()
  const { data, info } = await (await aplicarMarcaDagua(foto, w, h)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  let x0 = w, x1 = 0, y0 = h, y1 = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (data[(y * w + x) * info.channels] > 100) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  return { w: info.width, h: info.height, x0, x1, y0, y1 }
}

describe('aplicarMarcaDagua', () => {
  it.each([[1280, 960], [960, 1280], [1600, 400], [300, 1200], [80, 60]])('%i×%i: visível dentro do corte 4:3 da página', async (w, h) => {
    const r = await claro(w, h)
    expect([r.w, r.h]).toEqual([w, h])
    expect(r.x1).toBeGreaterThan(r.x0)
    const cw = Math.min(w, (h * 4) / 3), ch = Math.min(h, (w * 3) / 4)
    expect(r.x0).toBeGreaterThanOrEqual((w - cw) / 2)
    expect(r.x1).toBeLessThanOrEqual((w + cw) / 2)
    expect(r.y0).toBeGreaterThanOrEqual((h - ch) / 2)
    expect(r.y1).toBeLessThanOrEqual((h + ch) / 2)
    // Fica na metade de baixo, para não cobrir o animal.
    expect(r.y0).toBeGreaterThan(h / 2)
  })
})
