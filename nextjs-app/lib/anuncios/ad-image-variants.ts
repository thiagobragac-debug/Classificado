// Miniatura das fotos de anúncio, gerada no upload.
//
// Motivo: cada card de listagem pedia a foto ao otimizador do Next
// (/_next/image), que roda o sharp DENTRO do processo de 512 MB do site —
// uma página com 24 cards e cache frio eram 24 conversões simultâneas, a
// principal suspeita das quedas por falta de memória. Com a miniatura já
// pronta no Storage, o card carrega o arquivo direto de lá e o servidor do
// site não converte nada.
//
// Convenção de nome (é o que diz se a miniatura existe, sem consultar nada):
//   foto principal  <base>.v2.webp
//   miniatura       <base>.v2.thumb.webp
// Fotos antigas (sem ".v2"): a miniatura fica em <arquivo>.thumb.webp e foi
// gerada de uma vez por scripts/gerar-miniaturas-antigas.mjs (2026-12-26).
// Se faltar alguma, o AppImage cai na foto principal.
export const AD_IMAGE_V2_SUFFIX = '.v2.webp';
export const AD_IMAGE_THUMB_SUFFIX = '.v2.thumb.webp';
export const AD_IMAGE_THUMB_SUFFIX_ANTIGA = '.thumb.webp';
export const AD_THUMB_MAX_PX = 640;

/** Caminho/URL da miniatura de uma foto principal; null se já for uma miniatura. */
export function adThumbFor(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath) return null;
  const [semQuery, query] = urlOrPath.split('?');
  if (semQuery.endsWith(AD_IMAGE_THUMB_SUFFIX_ANTIGA)) return null;
  const thumb = semQuery.endsWith(AD_IMAGE_V2_SUFFIX)
    ? semQuery.slice(0, -AD_IMAGE_V2_SUFFIX.length) + AD_IMAGE_THUMB_SUFFIX
    : semQuery + AD_IMAGE_THUMB_SUFFIX_ANTIGA;
  return query ? `${thumb}?${query}` : thumb;
}

/** Só vale para arquivos do bucket ad-images do Storage. */
export function adThumbUrl(url: string | null | undefined): string | null {
  if (!url || !url.includes('/storage/v1/object/public/ad-images/')) return null;
  return adThumbFor(url);
}

/** Lista de caminhos a apagar: cada foto e, se existir pela convenção, a miniatura. */
export function comMiniaturas(paths: string[]): string[] {
  const todos: string[] = [];
  for (const p of paths) {
    todos.push(p);
    const thumb = adThumbFor(p);
    if (thumb) todos.push(thumb);
  }
  return todos;
}
