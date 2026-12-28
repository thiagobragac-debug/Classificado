'use client'

import { useRef, useState } from 'react'

/** Ignora novos toques enquanto a gravação não termina: clique duplo criava registro repetido. */
export function useUmaVez(gravar: () => Promise<unknown>): [() => Promise<void>, boolean] {
  const gravando = useRef(false)
  const [ocupado, setOcupado] = useState(false)
  const executar = async () => {
    if (gravando.current) return
    gravando.current = true
    setOcupado(true)
    try {
      await gravar()
    } finally {
      gravando.current = false
      setOcupado(false)
    }
  }
  return [executar, ocupado]
}
