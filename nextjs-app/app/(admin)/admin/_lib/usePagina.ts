import { useState } from 'react'

/**
 * Página atual de uma lista com filtros. Mudar o filtro volta à primeira página ANTES da busca: pela
 * segunda página de um resultado menor, o banco responde erro.
 */
export function usePagina(filtros: string) {
  const [pagina, setPagina] = useState(1)
  const [anteriores, setAnteriores] = useState(filtros)
  if (anteriores !== filtros) {
    setAnteriores(filtros)
    setPagina(1)
  }
  return [pagina, setPagina] as const
}

/** Decidir o último item da última página a deixa vazia, ou fora do alcance (PGRST103): é hora de voltar uma. */
export const paginaAcabou = (pagina: number, linhas: unknown[] | null | undefined, erro?: { code?: string } | null) =>
  pagina > 1 && (erro ? erro.code === 'PGRST103' : !linhas?.length)
