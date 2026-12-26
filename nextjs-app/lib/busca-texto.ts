/**
 * Monta a consulta de texto (formato `to_tsquery`) usada contra ads.search_vector.
 *
 * search_vector é gravado sem acentos (gatilho ads_search_vector_update), então o
 * termo digitado também perde os acentos: "egua" e "égua" acham os mesmos anúncios.
 * O radicalizador do Postgres não liga "ração" a "rações", por isso cada palavra
 * terminada em -ão/-ões busca as duas formas. Só letras e números passam: nada
 * digitado chega como operador do tsquery.
 */
export function consultaDeBusca(termo: string): string {
  const palavras = termo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];

  return palavras
    .slice(0, 20)
    .map(p => {
      if (p.length > 4 && p.endsWith('oes')) return `(${p} | ${p.slice(0, -3)}ao)`;
      if (p.length > 3 && p.endsWith('ao')) return `(${p} | ${p.slice(0, -2)}oes)`;
      return p;
    })
    .join(' & ');
}
