/**
 * Deixa uma tela segurar o "voltar" do navegador. O Next escuta o mesmo evento e, em `window`, vence
 * quem se registrou primeiro: por isso a escuta nasce em instrumentation-client.ts, antes dele.
 * A função fica em `window` porque aquele arquivo e a página podem vir em pacotes separados.
 */
type Guarda = (e: PopStateEvent) => void
type Janela = Window & { __tcGuardaVoltar?: Guarda | null }

export function instalarGuardaDoVoltar(): void {
  window.addEventListener('popstate', e => (window as Janela).__tcGuardaVoltar?.(e))
}

/** Uma tela por vez. Devolve a função que solta a guarda. */
export function segurarVoltar(guarda: Guarda): () => void {
  const janela = window as Janela
  janela.__tcGuardaVoltar = guarda
  return () => { if (janela.__tcGuardaVoltar === guarda) janela.__tcGuardaVoltar = null }
}
