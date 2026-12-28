// Escolha do visitante sobre cookies não essenciais (Google Analytics e AdSense).
export type Consentimento = 'todos' | 'essenciais';

export const COOKIE_CONSENTIMENTO = 'tc_cookies';
const EVENTO_MUDOU = 'tc:cookies-mudou';
const EVENTO_ABRIR = 'tc:cookies-abrir';

export function validarConsentimento(valor: string | undefined): Consentimento | null {
  return valor === 'todos' || valor === 'essenciais' ? valor : null;
}

export function lerConsentimento(): Consentimento | null {
  if (typeof document === 'undefined') return null;
  return validarConsentimento(document.cookie.match(/(?:^|;\s*)tc_cookies=([^;]*)/)?.[1]);
}

export function gravarConsentimento(valor: Consentimento) {
  const seguro = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE_CONSENTIMENTO}=${valor}; Path=/; Max-Age=${180 * 86400}; SameSite=Lax${seguro}`;
  window.dispatchEvent(new Event(EVENTO_MUDOU));
}

export function abrirPreferenciasDeCookies() {
  window.dispatchEvent(new Event(EVENTO_ABRIR));
}

export function aoMudarConsentimento(fn: () => void) {
  window.addEventListener(EVENTO_MUDOU, fn);
  return () => window.removeEventListener(EVENTO_MUDOU, fn);
}

export function aoAbrirPreferencias(fn: () => void) {
  window.addEventListener(EVENTO_ABRIR, fn);
  return () => window.removeEventListener(EVENTO_ABRIR, fn);
}
