export type CelulaCsv = string | number | null | undefined

/** Célula entre aspas (RFC 4180). Texto que o Excel leria como fórmula ganha um apóstrofo na frente. */
export function escaparCsv(valor: CelulaCsv): string {
  let texto = String(valor ?? '')
  if (typeof valor !== 'number' && /^\s*[=+\-@]/.test(texto)) texto = `'${texto}`
  return `"${texto.replace(/"/g, '""')}"`
}

export function montarCsv(cabecalho: string[], linhas: CelulaCsv[][]): string {
  return [cabecalho, ...linhas].map(linha => linha.map(escaparCsv).join(',')).join('\r\n')
}

export function baixarCsv(nomeArquivo: string, conteudo: string) {
  // BOM: sem ele o Excel mostra os acentos trocados.
  const url = URL.createObjectURL(new Blob(['\uFEFF' + conteudo], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = nomeArquivo
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
