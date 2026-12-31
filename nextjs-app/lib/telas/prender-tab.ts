/** Mantém o Tab dentro de uma janela aberta, sem passar para a página de trás. */
export function prenderTab(e: KeyboardEvent, caixa: HTMLElement | null): void {
  if (e.key !== 'Tab' || !caixa) return
  const itens = [...caixa.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null && el.tabIndex >= 0)
  if (!itens.length) return
  const atual = document.activeElement
  const alvo = e.shiftKey ? itens[0] : itens[itens.length - 1]
  if (atual === alvo || atual === caixa && e.shiftKey || !caixa.contains(atual)) {
    e.preventDefault()
    ;(e.shiftKey ? itens[itens.length - 1] : itens[0]).focus()
  }
}
