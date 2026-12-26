/** Números de "Mostrando de X até Y"; zerados quando não há resultado. */
export function intervaloPagina(pagina: number, porPagina: number, total: number) {
  if (total <= 0) return { de: 0, ate: 0 }
  return { de: Math.min((pagina - 1) * porPagina + 1, total), ate: Math.min(pagina * porPagina, total) }
}

/**
 * Padrão "contém" para usar dentro de .or() do PostgREST. Entre aspas, vírgula e
 * parênteses digitados na busca deixam de ser lidos como sintaxe do filtro.
 */
export function contemParaOr(busca: string): string {
  return `"%${busca.replace(/[\\"]/g, '\\$&')}%"`
}

const TAMANHO_LOTE = 1000 // teto de linhas por resposta do PostgREST

/** Lê todas as linhas em lotes. A consulta precisa ter ordem estável (desempate por id). */
export async function buscarTudo<T>(
  buscarLote: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const tudo: T[] = []
  for (let de = 0; ; de += TAMANHO_LOTE) {
    const { data, error } = await buscarLote(de, de + TAMANHO_LOTE - 1)
    if (error) throw new Error(error.message)
    tudo.push(...(data ?? []))
    if (!data || data.length < TAMANHO_LOTE) return tudo
  }
}

export function emLotes<T>(itens: T[], tamanho: number): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho))
  return lotes
}
