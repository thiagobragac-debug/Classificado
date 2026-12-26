// Quase todos os anúncios estão só em português. Sem isto, quem busca em
// espanhol ("yegua", "tractor", "ganado") não encontra nada. Chaves no singular
// e sem acento; o plural é resolvido em traduzir().
const ES_PT: Record<string, string[]> = {
  // animais
  yegua: ['egua'], caballo: ['cavalo'], padrillo: ['garanhao'], potrillo: ['potro'], potranca: ['potra'],
  ganado: ['gado'], toro: ['touro'], ternero: ['bezerro'], ternera: ['bezerra'], novillo: ['novilho', 'garrote'],
  vaquillona: ['novilha'], vaquilla: ['novilha'], buey: ['boi'], lechera: ['leiteira'], lechero: ['leiteiro'],
  oveja: ['ovelha'], cordero: ['cordeiro'], carnero: ['carneiro'], chivo: ['bode'], cerdo: ['porco', 'suino'], porcino: ['suino'],
  lechon: ['leitao'], gallina: ['galinha', 'poedeira'], pollo: ['frango'], pollito: ['pintinho'], huevo: ['ovo'],
  perro: ['cachorro', 'cao'], pez: ['peixe'], pescado: ['peixe'], camaron: ['camarao'], abeja: ['abelha'], miel: ['mel'],
  cuarto: ['quarto'], milla: ['milha'], reproductor: ['reprodutor'], embrion: ['embriao'], hembra: ['femea'], cabeza: ['cabeca'], engorde: ['engorda'],
  // máquinas
  tractor: ['trator'], cosechadora: ['colheitadeira'], sembradora: ['plantadeira', 'semeadeira'], pulverizadora: ['pulverizador'],
  camion: ['caminhao'], camioneta: ['caminhonete'], acoplado: ['carreta', 'reboque'], remolque: ['reboque', 'carreta'],
  rastra: ['grade'], balanza: ['balanca'], maquinaria: ['maquina'], repuesto: ['peca'],
  // imóveis e lavoura
  estancia: ['fazenda'], chacra: ['chacara', 'sitio'], finca: ['fazenda', 'sitio'], hectarea: ['hectare'], alquiler: ['aluguel', 'arrendamento'],
  semilla: ['semente'], maiz: ['milho'], algodon: ['algodao'], sorgo: ['sorgo'], cebada: ['cevada'], avena: ['aveia'], heno: ['feno'],
  leche: ['leite'], cafe: ['cafe'], madera: ['madeira'], riego: ['irrigacao'], abono: ['adubo'], cosecha: ['safra', 'colheita'],
  racion: ['racao'], vacuna: ['vacina'], alambrado: ['cerca'], alambre: ['arame'], pasto: ['pasto', 'capim'], pastura: ['pastagem'],
};

// Palavras de ligação que o dicionário português do Postgres não descarta.
const LIGACAO = new Set(['el', 'la', 'los', 'las', 'del', 'con', 'y', 'en', 'un', 'una', 'por']);

function traduzir(p: string): string[] {
  const singulares = [p, p.replace(/s$/, ''), p.replace(/es$/, ''), p.replace(/ces$/, 'z')];
  const chave = singulares.find(s => Object.hasOwn(ES_PT, s));
  return chave ? ES_PT[chave] : [];
}

// O radicalizador não liga "ração" a "rações": busca as duas formas.
function comPluralAo(p: string): string[] {
  if (p.length > 4 && p.endsWith('oes')) return [p, `${p.slice(0, -3)}ao`];
  if (p.length > 3 && p.endsWith('ao')) return [p, `${p.slice(0, -2)}oes`];
  return [p];
}

/**
 * Monta a consulta de texto (formato `to_tsquery`) usada contra ads.search_vector.
 *
 * search_vector é gravado sem acentos (gatilho ads_search_vector_update), então o
 * termo digitado também perde os acentos: "egua" e "égua" acham os mesmos anúncios.
 * Termos do campo em espanhol também buscam o equivalente em português. Só letras e
 * números passam: nada digitado chega como operador do tsquery.
 */
export function consultaDeBusca(termo: string): string {
  const todas = termo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];
  const uteis = todas.filter(p => !LIGACAO.has(p));

  return (uteis.length > 0 ? uteis : todas)
    .slice(0, 20)
    .map(p => {
      const formas = [...new Set([p, ...traduzir(p)].flatMap(comPluralAo))];
      return formas.length > 1 ? `(${formas.join(' | ')})` : p;
    })
    .join(' & ');
}
