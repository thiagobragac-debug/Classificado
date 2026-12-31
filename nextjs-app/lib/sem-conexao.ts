/** Sem rede o navegador falha antes de o servidor responder, com um texto próprio em inglês. */
export function semConexao(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String((err as { message?: unknown } | null)?.message ?? '')
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed|fetch failed/i.test(msg)
}
export const TEXTO_SEM_CONEXAO = {
  pt: 'Sem conexão com a internet. Verifique o sinal e tente de novo.',
  es: 'Sin conexión a internet. Verifica la señal e intenta de nuevo.',
} as const
