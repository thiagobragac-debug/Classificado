'use client'

import { useEffect, useRef } from 'react'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { prenderTab } from '@/lib/telas/prender-tab'

const escUsado = new WeakSet<Event>()

/**
 * Comportamento comum das janelas do painel: se identifica para leitor de tela, recebe o foco, prende o
 * Tab, fecha com Esc e devolve o foco ao fechar. Sem `fechar`, o Esc não faz nada (ex.: chave que só
 * aparece uma vez). Se algo foi digitado, o Esc pergunta antes.
 * Cada Esc fecha uma coisa só, a de cima. Por isso a escuta é na captura: o React ouve no mesmo
 * `document`, e a pergunta já teria sumido da tela quando a janela de baixo fosse conferir.
 */
export function useJanela(aberta: boolean, fechar?: () => void) {
  const janela = useRef<HTMLDivElement>(null)
  const { confirm } = useConfirm()
  const atual = useRef({ fechar, confirm })
  useEffect(() => { atual.current = { fechar, confirm } })

  useEffect(() => {
    const caixa = janela.current
    if (!aberta || !caixa) return
    const anterior = document.activeElement as HTMLElement | null
    caixa.setAttribute('role', 'dialog')
    caixa.setAttribute('aria-modal', 'true')
    const titulo = caixa.querySelector<HTMLElement>('h2, h3')
    if (titulo && !caixa.hasAttribute('aria-label')) {
      titulo.id ||= 'janela-titulo'
      caixa.setAttribute('aria-labelledby', titulo.id)
    }
    caixa.tabIndex = -1
    caixa.style.outline = 'none'
    if (!caixa.contains(document.activeElement)) caixa.focus()

    let digitou = false
    const aoDigitar = () => { digitou = true }
    const aoTeclar = async (e: KeyboardEvent) => {
      // A pergunta de confirmação, ou outra janela por cima, cuida do próprio teclado.
      const abertas = document.querySelectorAll('[role="alertdialog"], [role="dialog"][aria-modal="true"]')
      if (abertas[abertas.length - 1] !== caixa) return
      prenderTab(e, caixa)
      if (e.key !== 'Escape' || !atual.current.fechar || escUsado.has(e)) return
      escUsado.add(e)
      if (digitou && !(await atual.current.confirm('O que você digitou nesta janela não foi salvo.', 'Fechar sem salvar?'))) return
      atual.current.fechar?.()
    }
    caixa.addEventListener('input', aoDigitar)
    document.addEventListener('keydown', aoTeclar, true)
    return () => {
      caixa.removeEventListener('input', aoDigitar)
      document.removeEventListener('keydown', aoTeclar, true)
      anterior?.focus?.()
    }
  }, [aberta])

  return janela
}
