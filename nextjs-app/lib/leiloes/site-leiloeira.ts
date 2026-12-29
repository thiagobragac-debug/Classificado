import { isSafeExternalUrl } from '@/lib/seguranca/safe-url';

/** Site digitado no painel: completa o https:// e devolve null se não for um endereço. */
export function siteDigitado(texto: string): string | null {
  const limpo = texto.trim();
  if (!limpo || /\s/.test(limpo)) return null;
  // Só completa quem não trouxe protocolo; "mailto:" e "javascript:" continuam inválidos.
  const url = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(limpo) ? limpo : `https://${limpo}`;
  if (url.length > 200 || !isSafeExternalUrl(url)) return null;
  const { hostname, username } = new URL(url);
  return !username && /^[^.]+(\.[^.]+)+$/.test(hostname) ? url : null;
}

/** Texto curto do link: só o endereço, sem protocolo nem www. */
export function nomeDoSite(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}
