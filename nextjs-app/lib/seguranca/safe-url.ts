// Separado de lib/seguranca/sanitize.ts de propósito: aquele módulo importa
// sanitize-html (htmlparser2 + postcss), e um componente de cliente que só
// precisava desta checagem arrastava a biblioteca inteira para o navegador.

/**
 * Valida se uma URL externa é segura para uso em href/src (apenas http/https).
 * Bloqueia javascript:, data:, vbscript: e outros protocolos perigosos.
 */
export function isSafeExternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
