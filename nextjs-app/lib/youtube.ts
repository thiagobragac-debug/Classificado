/**
 * Identificador do vídeo a partir do que o admin costuma colar: só o ID, o
 * endereço da barra, o de compartilhar, o de incorporar ou o de transmissão.
 */
export function idDoYoutube(valor: string | null | undefined): string | null {
  const v = (valor ?? '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const id = host === 'youtu.be'
    ? url.pathname.split('/')[1]
    : host === 'youtube.com' || host === 'youtube-nocookie.com'
      ? url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|live|shorts|v)\/([^/]+)/)?.[1]
      : null;
  return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
}
