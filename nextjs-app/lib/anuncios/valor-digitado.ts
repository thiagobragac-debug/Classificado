/**
 * Lê um valor em dinheiro do jeito que a pessoa digita e devolve no formato
 * numérico ("85000", "1500.5"); '' quando não há número.
 * O ponto é milhar em "85.000" e "1.500.000,00", e decimal em "12.50" e "0.55".
 */
export function lerValorDigitado(texto: string): string {
  let t = texto.replace(/[^\d.,]/g, '')
  if (!/\d/.test(t)) return ''
  const virgula = t.lastIndexOf(',')
  const ponto = t.lastIndexOf('.')
  if (virgula >= 0 && ponto >= 0) {
    // Com os dois, o último separa os centavos: 1.500,50 ou 1,500.50.
    t = virgula > ponto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  } else if (virgula >= 0) {
    t = t.indexOf(',') === virgula ? t.replace(',', '.') : t.replace(/,/g, '')
  } else if (ponto >= 0) {
    const casas = t.length - ponto - 1
    const milhar = /^[1-9]\d{0,2}(\.\d{3})+$/.test(t)
    if (milhar || t.indexOf('.') !== ponto || (casas > 2 && !t.startsWith('0'))) t = t.replace(/\./g, '')
  }
  // Sobrou mais de um ponto (digitação incompleta): só o último conta.
  const partes = t.split('.')
  const inteiro = partes.length > 1 ? partes.slice(0, -1).join('') : partes[0]
  const centavos = partes.length > 1 ? partes[partes.length - 1].slice(0, 2) : ''
  const numero = Number(`${inteiro || '0'}.${centavos || '0'}`)
  return Number.isFinite(numero) ? String(numero) : ''
}
