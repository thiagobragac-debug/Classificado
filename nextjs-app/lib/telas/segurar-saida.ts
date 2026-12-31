/**
 * Deixa uma tela segurar o "voltar" do navegador. O Next escuta o mesmo evento e, em `window`, vence
 * quem se registrou primeiro: por isso a escuta nasce em instrumentation-client.ts, antes dele.
 * A função fica em `window` porque aquele arquivo e a página podem vir em pacotes separados.
 */
type Guarda = (e: PopStateEvent) => void
type Entrada = { index: number }
type Navegacao = EventTarget & { currentEntry: Entrada | null }
type Janela = Window & { __tcGuardaVoltar?: Guarda | null; __tcPasso?: number; navigation?: Navegacao }

export function instalarGuardaDoVoltar(): void {
  const janela = window as Janela
  // Acontece antes do popstate e diz de onde se veio: é o que separa o voltar do avançar.
  janela.navigation?.addEventListener?.('currententrychange', e => {
    const { from, navigationType } = e as Event & { from?: Entrada; navigationType?: string | null }
    const agora = janela.navigation?.currentEntry
    if (navigationType === 'traverse' && from && agora) janela.__tcPasso = agora.index - from.index
  })
  window.addEventListener('popstate', e => (window as Janela).__tcGuardaVoltar?.(e))
}

/** Quanto se andou no histórico agora: -1 no voltar, 1 no avançar. Navegador que não informa: voltar. */
export const passoNoHistorico = (): number => (window as Janela).__tcPasso || -1

/** Uma tela por vez. Devolve a função que solta a guarda. */
export function segurarVoltar(guarda: Guarda): () => void {
  const janela = window as Janela
  janela.__tcGuardaVoltar = guarda
  return () => { if (janela.__tcGuardaVoltar === guarda) janela.__tcGuardaVoltar = null }
}
