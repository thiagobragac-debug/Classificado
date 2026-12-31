// Quase todos os anúncios estão só em português. Sem isto, quem busca em
// espanhol ("yegua", "tractor", "ganado") não encontra nada. Chaves no singular
// e sem acento; o plural é resolvido em traduzir().
const ES_PT: Record<string, string[]> = {
  // animais
  yegua: ['egua'], caballo: ['cavalo'], padrillo: ['garanhao'], potrillo: ['potro'], potranca: ['potra'],
  ganado: ['gado'], toro: ['touro'], ternero: ['bezerro'], ternera: ['bezerra'], novillo: ['novilho', 'garrote'],
  vaquillona: ['novilha'], vaquilla: ['novilha'], buey: ['boi'], lechera: ['leiteira'], lechero: ['leiteiro'],
  oveja: ['ovelha'], cordero: ['cordeiro'], carnero: ['carneiro'], chivo: ['bode'], cerdo: ['porco', 'suino'], chancho: ['porco', 'suino'], puerco: ['porco', 'suino'], porcino: ['suino'],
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
  porco: ['suino'], porca: ['suino'], suino: ['porco', 'porca', 'leitao'], suina: ['porca', 'suino'], ovino: ['ovelha', 'carneiro'], caprino: ['cabra', 'bode'], equino: ['cavalo', 'egua'],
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

export const semAcento = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function palavras(termo: string): string[] {
  const todas = semAcento(termo)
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

// Palavras certas do ramo, além das que já estão nas tabelas acima.
const CONHECIDAS = `trator egua cavalo gado touro bezerro bezerra novilho novilha garrote vaca leiteira ovelha cordeiro carneiro
cabra bode porco suino leitao galinha frango peixe tilapia abelha potro potra garanhao reprodutor matriz semen embriao
nelore angus brangus braford hereford girolando holandes jersey senepol tabapua brahman guzera simental charoles limousin sindi canchim
quarto milha crioulo mangalarga marchador campolina percheron appaloosa lusitano dorper texel suffolk boer saanen
colheitadeira plantadeira semeadeira pulverizador caminhao caminhonete carreta reboque grade arado balanca maquina implemento rocadeira
ensiladeira enfardadeira retroescavadeira carregadeira escavadeira guincho tanque ordenha ordenhadeira
fazenda chacara sitio haras terreno hectare arrendamento aluguel irrigacao pivo galpao curral cerca arame
soja milho algodao sorgo cevada aveia feno silagem trigo arroz feijao cafe cana semente adubo fertilizante calcario defensivo herbicida
racao sal mineral proteinado vacina vermifugo medicamento pasto pastagem capim braquiaria mombaca leite madeira eucalipto
massey ferguson valtra holland deere john case agrale yanmar ford mercedes volvo scania iveco volkswagen toyota chevrolet stara jacto
amarelo vermelho verde azul branco preto novo usado grande pequeno registro premiado agricola pecuaria animal`.split(/\s+/);
const VOCABULARIO = [...new Set([...CONHECIDAS, ...Object.keys(ES_PT), ...Object.keys(PT_PT), ...Object.values(ES_PT).flat(), ...Object.values(PT_PT).flat()])];
const CONHECIDA = new Set(VOCABULARIO);

/** Trocas de letra entre duas palavras; duas vizinhas invertidas contam como uma só. */
export function distancia(a: string, b: string): number {
  const m = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const custo = a[i - 1] === b[j - 1] ? 0 : 1;
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + custo);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) m[i][j] = Math.min(m[i][j], m[i - 2][j - 2] + 1);
  }
  return m[a.length][b.length];
}

function corrigirPalavra(p: string): string {
  if (p.length < 4 || /\d/.test(p) || [p, p.replace(/s$/, ''), p.replace(/es$/, '')].some(f => CONHECIDA.has(f))) return p;
  const limite = p.length >= 8 ? 2 : 1;
  let melhor = p, menor = limite + 1;
  for (const v of VOCABULARIO) {
    if (v.length < 4 || Math.abs(v.length - p.length) > limite) continue;
    // Palavra curta ("vaka"): só troca uma letra do meio ou do fim, sem mudar o tamanho.
    if (p.length === 4 && (v.length !== 4 || v[0] !== p[0])) continue;
    // Quem erra raramente erra a primeira letra: vale meio ponto a menos para desempatar.
    const d = distancia(p, v) + (v[0] === p[0] ? 0 : 0.5);
    if (d < menor && d <= limite + 0.5) { menor = d; melhor = v; }
  }
  if (melhor === p && p.endsWith('s')) {
    const singular = corrigirPalavra(p.slice(0, -1));
    if (singular !== p.slice(0, -1)) return singular;
  }
  return melhor;
}

/** "tratro massey" vira "trator massey"; null quando não há o que corrigir. */
export function corrigirBusca(termo: string): string | null {
  const antes = palavras(termo);
  const depois = antes.map(corrigirPalavra);
  return depois.some((p, i) => p !== antes[i]) ? depois.join(' ') : null;
}
