'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'

const CHAVE = 'tc_ultima_lista'

/** Guarda o endereço da lista que a pessoa está vendo (busca, filtros e página). */
export function lembrarLista() {
  try { sessionStorage.setItem(CHAVE, window.location.pathname + window.location.search) } catch { /* navegação privada */ }
}

/** Volta para a lista de onde a pessoa veio; quem chegou direto no anúncio vai para todos os anúncios. */
export function VoltarAosResultados({ lang, className, children }: { lang: string; className?: string; children: ReactNode }) {
  const [href, setHref] = useState('/listagem')
  useEffect(() => {
    try {
      const guardado = sessionStorage.getItem(CHAVE)
      // Só endereço deste site e no mesmo idioma da página.
      if (guardado && /^\/(?!\/)/.test(guardado) && /^\/es(\/|$)/.test(guardado) === (lang === 'es')) setHref(guardado)
    } catch { /* navegação privada */ }
  }, [lang])
  return <Link href={href} className={className}>{children}</Link>
}
