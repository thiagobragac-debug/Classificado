'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { verificacaoPendente } from '@/components/TurnstileWidget'

// Depois disso o botão é liberado e a pessoa vê o que falta fazer.
const LIMITE_MS = 30_000

/**
 * Quem clica antes de a verificação de segurança terminar não precisa clicar de novo:
 * a ação fica guardada e roda sozinha quando o desafio é concluído.
 */
export function useVerificacao(lang: 'pt' | 'es', onSetAlert: (msg: string, type: 'success' | 'error') => void) {
  const [chave, setChave] = useState(0)
  const [verificando, setVerificando] = useState(false)
  const token = useRef<string | undefined>(undefined)
  const travou = useRef(false)
  const acaoGuardada = useRef<(() => void) | null>(null)
  const limite = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const cancelar = useCallback(() => {
    clearTimeout(limite.current)
    acaoGuardada.current = null
    setVerificando(false)
  }, [])

  // Trocar de aba (Entrar/Criar conta) desiste do envio que estava esperando.
  useEffect(() => () => { clearTimeout(limite.current); acaoGuardada.current = null }, [])

  const desistir = () => {
    if (!acaoGuardada.current) return
    cancelar()
    onSetAlert(verificacaoPendente(undefined, lang) ?? '', 'error')
  }

  return {
    verificando,
    token: () => token.current,
    /** true = pode enviar agora; false = `acao` roda sozinha quando a verificação terminar. */
    pronta(acao: () => void): boolean {
      if (!verificacaoPendente(token.current, lang)) return true
      onSetAlert('', 'success')
      if (travou.current) { travou.current = false; setChave(k => k + 1) }
      clearTimeout(limite.current)
      acaoGuardada.current = acao
      setVerificando(true)
      limite.current = setTimeout(desistir, LIMITE_MS)
      return false
    },
    cancelar,
    /** O token vale uma vez só: remonta a caixinha para gerar outro. */
    renovar() {
      token.current = undefined
      setChave(k => k + 1)
    },
    chave,
    widget: {
      onVerify(novo: string) {
        token.current = novo
        travou.current = false
        const acao = acaoGuardada.current
        if (!acao) return
        cancelar()
        acao()
      },
      onExpire() { token.current = undefined },
      onFalha: desistir,
      onTravou() { travou.current = true },
    },
  }
}

/** Reenvia o formulário com o que estiver escrito nele agora, passando de novo pela validação. */
export function reenviarFormulario(form: HTMLFormElement | null | undefined) {
  if (!form?.isConnected) return
  // Safari anterior ao 16 não tem requestSubmit.
  if (form.requestSubmit) form.requestSubmit()
  else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}
