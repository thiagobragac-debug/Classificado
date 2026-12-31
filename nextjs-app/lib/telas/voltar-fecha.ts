'use client'

import { useEffect, useRef } from 'react'

// Diferente a cada carregamento: depois de um F5 a marca antiga não vale mais.
const MARCA = Math.random()
/** Há uma janela aberta segurando o "voltar". */
export const janelaNoHistorico = () => noTopo()
const marcar = () => window.history.pushState({ ...window.history.state, janelaAberta: MARCA }, '')
const noTopo = () => (window.history.state as { janelaAberta?: number } | null)?.janelaAberta === MARCA
let voltaPendente: ReturnType<typeof setTimeout> | undefined

/**
 * O "voltar" do celular fecha a janela aberta em vez de sair da página. Ao abrir, entra uma
 * parada a mais no histórico; ao fechar pelo X ela é retirada, para o voltar seguinte funcionar.
 * `travada` (pagamento em andamento): o voltar não fecha. Se `fechar` devolver false, fechou só uma
 * parte de cima e a janela continua: o próximo voltar ainda é dela. `endereco`: muda quando a própria
 * janela troca o endereço da página (filtros), e a parada precisa ser refeita.
 */
export function useVoltarFecha(aberta: boolean, fechar: () => void | boolean, travada = false, endereco = '') {
  const atual = useRef({ fechar, travada })
  useEffect(() => { atual.current = { fechar, travada } })

  useEffect(() => {
    if (!aberta) return
    clearTimeout(voltaPendente)
    if (!noTopo()) marcar()
    const aoVoltar = () => {
      if (noTopo()) return
      if (atual.current.travada || atual.current.fechar() === false) marcar()
    }
    window.addEventListener('popstate', aoVoltar)
    return () => {
      window.removeEventListener('popstate', aoVoltar)
      // Quem saiu por um link já está em outra parada do histórico: não mexer nela.
      voltaPendente = setTimeout(() => { if (noTopo()) window.history.back() }, 0)
    }
  }, [aberta])

  const enderecoAnterior = useRef(endereco)
  useEffect(() => {
    const mudou = enderecoAnterior.current !== endereco
    enderecoAnterior.current = endereco
    if (mudou && aberta && !noTopo()) marcar()
  }, [aberta, endereco])
}

/**
 * Para atualizar a tela logo depois de fechar a janela: a volta no histórico cancela um
 * router.refresh() que esteja em andamento, então ele só começa depois dela.
 */
export function depoisDeFechar(acao: () => void): void {
  let feito = false
  const rodar = () => {
    if (feito) return
    feito = true
    window.removeEventListener('popstate', rodar)
    setTimeout(acao, 0)
  }
  window.addEventListener('popstate', rodar)
  setTimeout(rodar, 400)
}
