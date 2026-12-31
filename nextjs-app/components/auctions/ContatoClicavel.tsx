/** Contato da leiloeira digitado pelo admin: telefone e e-mail viram link; o resto fica como texto. */
export function ContatoClicavel({ texto }: { texto: string }) {
  const t = texto.trim()
  const numero = t.replace(/[^\d+]/g, '')
  const href = /^[+\d\s().-]+$/.test(t) && numero.replace('+', '').length >= 8 ? `tel:${numero}`
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? `mailto:${t}` : null
  return href ? <a href={href} style={{ color: 'inherit', textDecoration: 'underline' }}>{t}</a> : <>{texto}</>
}
