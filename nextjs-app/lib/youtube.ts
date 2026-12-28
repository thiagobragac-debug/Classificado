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

const MAX_VIDEOS = 20;

/** Um ou mais vídeos separados por vírgula, espaço ou linha. Um inválido invalida todos. */
export function idsDoYoutube(valor: string | null | undefined): string[] {
  const partes = (valor ?? '').split(/[\s,]+/).filter(Boolean);
  const ids = partes.map(idDoYoutube);
  if (!ids.length || ids.length > MAX_VIDEOS || ids.includes(null)) return [];
  return [...new Set(ids as string[])];
}

/**
 * Endereço do player. Com vários vídeos (gravações), toca em sequência e
 * recomeça; o primeiro também precisa estar na lista, senão é pulado. Um só
 * fica sem repetir, porque costuma ser a transmissão ao vivo.
 */
export function playerDoYoutube(ids: string[]): string {
  const base = `https://www.youtube.com/embed/${ids[0]}?autoplay=1&mute=1`;
  return ids.length > 1 ? `${base}&loop=1&playlist=${ids.join(',')}` : base;
}
