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

// Nomes diferentes da mesma coisa em português e grafias erradas comuns de marca.
// Os modelos de picape entram porque o vendedor costuma escrever só o modelo.
const PICAPE = ['caminhonete', 'camionete', 'camioneta', 'picape', 'pickup', 'hilux', 'ranger', 'amarok', 'saveiro', 'frontier'];
const PT_PT: Record<string, string[]> = {
  ...Object.fromEntries(['caminhonete', 'camionete', 'camioneta', 'caminhoneta', 'picape', 'picap', 'pickup'].map(p => [p, PICAPE])),
  jon: ['john'], jhon: ['john'], jonh: ['john'], johm: ['john'], dere: ['deere'], deer: ['deere'], deree: ['deere'], dirre: ['deere'],
  massei: ['massey'], masey: ['massey'], fergunson: ['ferguson'], fergusson: ['ferguson'], ferguso: ['ferguson'],
  waltra: ['valtra'], valmet: ['valtra', 'valmet'], holand: ['holland'],
  nelori: ['nelore'], nelor: ['nelore'], angos: ['angus'], girolanda: ['girolando'],
  colhedeira: ['colheitadeira'], colhedora: ['colheitadeira'], colheitadera: ['colheitadeira'], semeadora: ['semeadeira', 'plantadeira'],
};

// Palavras de ligação que o dicionário português do Postgres não descarta.
const LIGACAO = new Set(['el', 'la', 'los', 'las', 'del', 'con', 'y', 'en', 'un', 'una', 'por']);

function traduzir(p: string): string[] {
  const singulares = [p, p.replace(/s$/, ''), p.replace(/es$/, ''), p.replace(/ces$/, 'z')];
  return [ES_PT, PT_PT].flatMap(tabela => {
    const chave = singulares.find(s => Object.hasOwn(tabela, s));
    return chave ? tabela[chave] : [];
  });
}

// O radicalizador não liga "ração" a "rações": busca as duas formas.
function comPluralAo(p: string): string[] {
  if (p.length > 4 && p.endsWith('oes')) return [p, `${p.slice(0, -3)}ao`];
  if (p.length > 3 && p.endsWith('ao')) return [p, `${p.slice(0, -2)}oes`];
  return [p];
}

function palavras(termo: string): string[] {
  const todas = termo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bpick[\s-]up/g, 'pickup')
    .match(/[a-z0-9]+/g) ?? [];
  const uteis = todas.filter(p => !LIGACAO.has(p));
  return (uteis.length > 0 ? uteis : todas).slice(0, 20);
}

/**
 * Segunda tentativa, quando a busca exata não acha nada: basta uma das palavras, e o
 * final de cada uma pode estar errado ("colheitadera"). Vazio se não há o que ampliar.
 */
export function consultaAmpla(termo: string): string {
  return palavras(termo)
    .filter(p => p.length >= 4 && !/^\d+$/.test(p))
    .map(p => {
      const inicio = p.length >= 6 ? `${p.slice(0, Math.max(5, p.length - 3))}:*` : p;
      return [...new Set([inicio, ...traduzir(p)])].join(' | ');
    })
    .join(' | ');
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
  return palavras(termo)
    .map(p => {
      const formas = [...new Set([p, ...traduzir(p)].flatMap(comPluralAo))];
      return formas.length > 1 ? `(${formas.join(' | ')})` : p;
    })
    .join(' & ');
}
