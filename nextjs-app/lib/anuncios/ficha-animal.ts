// Ficha do animal (registro, genealogia, avaliação genética, exames).
// Guardada em ads.ficha_animal e auction_lots.ficha_animal (jsonb) — migration
// 20261228100000_ficha_animal.sql. Só vai ao banco o que foi preenchido, com
// número em formato canônico ("1050", "42.5") e data ISO.
import type { Lang } from '@/lib/constants';

export type Especie = 'bovino' | 'equino' | 'ovino' | 'caprino' | 'suino';
export type Ficha = { especie: Especie } & Record<string, string>;
export type FichaForm = { ativa: boolean; especie: Especie | '' } & Record<string, string | boolean>;

type Texto = Record<Lang, string>;
type Opcao = { value: string } & Texto;
export interface CampoFicha {
  id: string;
  rotulo: Texto;
  tipo: 'texto' | 'numero' | 'data' | 'opcao';
  especies?: Especie[];
  // Só faz sentido para um dos sexos: some quando o outro foi escolhido.
  sexo?: 'macho' | 'femea';
  opcoes?: (e: Especie) => Opcao[];
  sugestoes?: (e: Especie) => string[];
  unidade?: string;
  min?: number;
  max?: number;
  maxTexto?: number;
  largo?: boolean;
  exemplo?: Texto;
}
export interface GrupoFicha { id: string; titulo: Texto; campos: CampoFicha[] }

const igual = (s: string): Texto => ({ pt: s, es: s });
const op = (value: string, pt: string, es = pt): Opcao => ({ value, pt, es });
const PECUARIA: Especie[] = ['bovino', 'ovino', 'caprino', 'suino'];
const EXAME = [op('negativo', 'Negativo'), op('a_realizar', 'A realizar', 'Por realizar')];

const CATEGORIAS: Record<Especie, Opcao[]> = {
  bovino: [...['PO', 'POI', 'PC', 'LA', 'CCG'].map(c => op(c, c)), op('outra', 'Outra', 'Otra')],
  ovino: [...['PO', 'POI', 'PCOC', 'RGB'].map(c => op(c, c)), op('outra', 'Outra', 'Otra')],
  caprino: [...['PO', 'POI', 'PCOC', 'RGB'].map(c => op(c, c)), op('outra', 'Outra', 'Otra')],
  suino: [op('PO', 'PO'), op('outra', 'Outra', 'Otra')],
  equino: [op('definitivo', 'Definitivo'), op('provisorio', 'Provisório', 'Provisorio')],
};
const ASSOCIACOES: Record<Especie, string[]> = {
  bovino: ['ABCZ', 'ANC', 'ABCBRH', 'Girolando'],
  equino: ['ABQM', 'ABCCMM', 'ABCCC', 'ABCCH'],
  ovino: ['ARCO'], caprino: ['ABCC'], suino: ['ABCS'],
};

export const GRUPOS_FICHA: GrupoFicha[] = [
  { id: 'identificacao', titulo: { pt: 'Identificação', es: 'Identificación' }, campos: [
    { id: 'nome', rotulo: { pt: 'Nome', es: 'Nombre' }, tipo: 'texto' },
    { id: 'sexo', rotulo: igual('Sexo'), tipo: 'opcao', opcoes: e => [op('macho', 'Macho'), op('femea', 'Fêmea', 'Hembra'), ...(e === 'equino' ? [op('castrado', 'Castrado')] : [])] },
    { id: 'nascimento', rotulo: { pt: 'Nascimento', es: 'Nacimiento' }, tipo: 'data' },
    { id: 'pelagem', rotulo: { pt: 'Pelagem', es: 'Pelaje' }, tipo: 'texto' },
    { id: 'altura', rotulo: { pt: 'Altura', es: 'Alzada' }, tipo: 'numero', unidade: 'm', min: 0.4, max: 2.3, especies: ['equino'] },
  ] },
  { id: 'registro', titulo: igual('Registro'), campos: [
    { id: 'categoria', rotulo: { pt: 'Categoria do registro', es: 'Categoría del registro' }, tipo: 'opcao', opcoes: e => CATEGORIAS[e] },
    { id: 'rgn', rotulo: igual('RGN'), tipo: 'texto', maxTexto: 40, especies: ['bovino'] },
    { id: 'rgd', rotulo: igual('RGD'), tipo: 'texto', maxTexto: 40, especies: ['bovino'] },
    { id: 'registro', rotulo: { pt: 'Número do registro', es: 'Número de registro' }, tipo: 'texto', maxTexto: 40, especies: ['equino', 'ovino', 'caprino', 'suino'] },
    { id: 'associacao', rotulo: { pt: 'Associação', es: 'Asociación' }, tipo: 'texto', sugestoes: e => ASSOCIACOES[e] },
  ] },
  { id: 'genealogia', titulo: { pt: 'Genealogia', es: 'Genealogía' }, campos: [
    { id: 'pai', rotulo: { pt: 'Pai', es: 'Padre' }, tipo: 'texto' },
    { id: 'mae', rotulo: { pt: 'Mãe', es: 'Madre' }, tipo: 'texto' },
    { id: 'avo_materno', rotulo: { pt: 'Avô materno', es: 'Abuelo materno' }, tipo: 'texto' },
  ] },
  { id: 'desempenho', titulo: { pt: 'Desempenho', es: 'Desempeño' }, campos: [
    { id: 'peso', rotulo: igual('Peso'), tipo: 'numero', unidade: 'kg', min: 0.5, max: 2500, especies: PECUARIA },
    { id: 'perimetro', rotulo: { pt: 'Perímetro escrotal', es: 'Circunferencia escrotal' }, tipo: 'numero', unidade: 'cm', min: 5, max: 70, especies: ['bovino', 'ovino', 'caprino'], sexo: 'macho' },
    { id: 'modalidade', rotulo: { pt: 'Modalidade', es: 'Disciplina' }, tipo: 'texto', especies: ['equino'], exemplo: { pt: 'Ex.: laço, marcha, tambor', es: 'Ej.: lazo, marcha, barriles' } },
    { id: 'premiacoes', rotulo: { pt: 'Premiações', es: 'Premios' }, tipo: 'texto', maxTexto: 200, largo: true, especies: ['equino'] },
  ] },
  { id: 'genetica', titulo: { pt: 'Avaliação genética', es: 'Evaluación genética' }, campos: [
    { id: 'iabcz', rotulo: igual('iABCZ'), tipo: 'numero', min: -100, max: 100, especies: ['bovino'] },
    { id: 'deca', rotulo: igual('DECA'), tipo: 'opcao', especies: ['bovino'], opcoes: () => Array.from({ length: 10 }, (_, i) => op(String(i + 1), String(i + 1))) },
    { id: 'deps', rotulo: { pt: 'DEPs', es: 'DEP' }, tipo: 'texto', maxTexto: 200, largo: true, especies: ['bovino', 'ovino'], exemplo: { pt: 'Ex.: desmama +8,2 kg', es: 'Ej.: destete +8,2 kg' } },
    { id: 'exames_geneticos', rotulo: { pt: 'Exames genéticos', es: 'Exámenes genéticos' }, tipo: 'texto', maxTexto: 200, largo: true, especies: ['equino'], exemplo: { pt: 'Ex.: HYPP negativo', es: 'Ej.: HYPP negativo' } },
  ] },
  { id: 'saude', titulo: { pt: 'Saúde e reprodução', es: 'Salud y reproducción' }, campos: [
    { id: 'andrologico', rotulo: { pt: 'Exame andrológico', es: 'Examen andrológico' }, tipo: 'opcao', sexo: 'macho', opcoes: () => [op('apto', 'Apto'), op('inapto', 'Inapto', 'No apto'), op('a_realizar', 'A realizar', 'Por realizar')] },
    { id: 'prenhez', rotulo: { pt: 'Prenhez', es: 'Preñez' }, tipo: 'opcao', sexo: 'femea', opcoes: () => [op('prenhe', 'Prenhe', 'Preñada'), op('vazia', 'Vazia', 'Vacía')] },
    { id: 'brucelose', rotulo: { pt: 'Brucelose', es: 'Brucelosis' }, tipo: 'opcao', especies: ['bovino', 'ovino', 'caprino', 'suino'], opcoes: e => e === 'bovino' ? [EXAME[0], op('vacinada', 'Vacinada', 'Vacunada'), EXAME[1]] : EXAME },
    { id: 'tuberculose', rotulo: igual('Tuberculose'), tipo: 'opcao', especies: ['bovino', 'caprino'], opcoes: () => EXAME },
    { id: 'aie', rotulo: { pt: 'Anemia infecciosa (AIE)', es: 'Anemia infecciosa (AIE)' }, tipo: 'opcao', especies: ['equino'], opcoes: () => EXAME },
    { id: 'mormo', rotulo: { pt: 'Mormo', es: 'Muermo' }, tipo: 'opcao', especies: ['equino'], opcoes: () => EXAME },
  ] },
];

const ESPECIE_DA_CATEGORIA: Record<string, Especie> = {
  'cat-bovinos': 'bovino', 'cat-equinos': 'equino', 'cat-ovinos': 'ovino', caprinos: 'caprino', 'cat-suinos': 'suino',
};
export const ESPECIES: Opcao[] = [
  op('bovino', 'Bovino'), op('equino', 'Equino'), op('ovino', 'Ovino'), op('caprino', 'Caprino'), op('suino', 'Suíno', 'Porcino'),
];
export const especieDaCategoria = (categoria?: string | null): Especie | '' => ESPECIE_DA_CATEGORIA[categoria || ''] || '';
const ehEspecie = (v: unknown): v is Especie => ESPECIES.some(e => e.value === v);

/** Grupos com os campos que valem para a espécie e o sexo escolhidos. */
export function gruposDaFicha(especie: Especie, sexo?: unknown): GrupoFicha[] {
  const machoOuFemea = sexo === 'femea' ? 'femea' : sexo ? 'macho' : null;
  return GRUPOS_FICHA
    .map(g => ({ ...g, campos: g.campos.filter(c =>
      (!c.especies || c.especies.includes(especie)) && (!c.sexo || !machoOuFemea || c.sexo === machoOuFemea)
      && !(c.id === 'andrologico' && sexo === 'castrado')) }))
    .filter(g => g.campos.length > 0);
}

/** "1.050" (milhar), "1.050,5" e "42.5" viram número; texto inválido vira null. */
export function lerNumero(texto: string, max = Infinity): number | null {
  let t = texto.trim().replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  // Ponto seguido de três casas é milhar só onde o valor pode passar de mil.
  else if (max >= 1000 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^[-+]?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

const texto = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';

function dataValida(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  // Um dia de folga: o fuso do vendedor pode estar à frente do UTC.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
    && d.getUTCFullYear() >= 1980 && d.getTime() <= Date.now() + 864e5;
}

/** Valor pronto para o banco, '' quando vazio, null quando inválido. */
function normalizar(campo: CampoFicha, bruto: unknown, especie: Especie): string | null {
  const v = texto(bruto, campo.maxTexto ?? 80);
  if (!v) return '';
  if (campo.tipo === 'numero') {
    const n = lerNumero(v, campo.max);
    return n === null || n < (campo.min ?? -Infinity) || n > (campo.max ?? Infinity) ? null : String(Math.round(n * 100) / 100);
  }
  if (campo.tipo === 'data') return dataValida(v) ? v : null;
  if (campo.tipo === 'opcao') return campo.opcoes!(especie).some(o => o.value === v) ? v : null;
  return v;
}

const camposDe = (f: Record<string, unknown>, especie: Especie) => gruposDaFicha(especie, f.sexo).flatMap(g => g.campos);

/** Ids dos campos visíveis com valor inválido. */
export function errosDaFicha(f: Record<string, unknown> | null | undefined): CampoFicha[] {
  if (!f?.ativa || !ehEspecie(f.especie)) return [];
  const especie = f.especie;
  return camposDe(f, especie).filter(c => normalizar(c, f[c.id], especie) === null);
}

/** Muda a espécie e descarta o que não vale para a nova (ex.: "PO" em cavalo). */
export function trocarEspecie(f: Record<string, unknown>, especie: Especie | ''): FichaForm {
  const nova: Record<string, unknown> = { ...f, especie };
  for (const c of errosDaFicha({ ...nova, ativa: true })) if (c.tipo === 'opcao') delete nova[c.id];
  return nova as FichaForm;
}

/** O que vai para o banco: só campos conhecidos, válidos e preenchidos. */
export function limparFicha(f: unknown, especie?: Especie | ''): Ficha | null {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const bruto = f as Record<string, unknown>;
  const e = especie ?? bruto.especie;
  if (bruto.ativa === false || !ehEspecie(e)) return null;
  const saida: Record<string, string> = {};
  for (const c of camposDe(bruto, e)) {
    const v = normalizar(c, bruto[c.id], e);
    if (v) saida[c.id] = v;
  }
  return Object.keys(saida).length ? { ...saida, especie: e } as Ficha : null;
}

/** Do banco para o formulário (número com vírgula). */
export function fichaParaFormulario(salva: unknown, especie: Especie | ''): FichaForm {
  const f = limparFicha(salva);
  const campos: Record<string, string> = {};
  if (f) for (const c of camposDe(f, f.especie)) if (f[c.id]) campos[c.id] = c.tipo === 'numero' ? f[c.id].replace('.', ',') : f[c.id];
  return { ...campos, ativa: !!f, especie } as FichaForm;
}

function idade(iso: string, lang: Lang, hoje: Date): string {
  const [a, m, d] = iso.split('-').map(Number);
  let meses = (hoje.getFullYear() - a) * 12 + hoje.getMonth() + 1 - m;
  if (hoje.getDate() < d) meses--;
  if (meses < 1) return '';
  if (meses < 24) return ` (${meses} ${meses === 1 ? (lang === 'es' ? 'mes' : 'mês') : 'meses'})`;
  return ` (${Math.floor(meses / 12)} ${lang === 'es' ? 'años' : 'anos'})`;
}

export interface GrupoExibido { id: string; titulo: string; linhas: Array<{ id: string; rotulo: string; valor: string }> }

/** Grupos e linhas prontos para a tela; o que está vazio não aparece. */
export function fichaParaExibir(salva: unknown, lang: Lang, extra: Record<string, string> = {}, hoje = new Date()): GrupoExibido[] {
  const f = limparFicha(salva);
  const preenchidos = Object.fromEntries(Object.entries(extra).filter(([, v]) => v));
  if (!f && Object.keys(preenchidos).length === 0) return [];
  const e: Especie = f?.especie ?? 'bovino';
  const dados: Record<string, string> = { ...(f || {}), ...preenchidos };
  return gruposDaFicha(e, dados.sexo).map(g => ({
    id: g.id,
    titulo: g.titulo[lang],
    linhas: g.campos.filter(c => dados[c.id]).map(c => {
      const v = dados[c.id];
      const valor = c.tipo === 'numero'
        ? `${Number(v).toLocaleString(lang === 'es' ? 'es-AR' : 'pt-BR', { maximumFractionDigits: 2, minimumFractionDigits: c.id === 'altura' ? 2 : 0 })}${c.unidade ? ` ${c.unidade}` : ''}`
        : c.tipo === 'data' ? `${v.split('-').reverse().join('/')}${idade(v, lang, hoje)}`
        : c.tipo === 'opcao' ? c.opcoes!(e).find(o => o.value === v)?.[lang] ?? v
        : v;
      return { id: c.id, rotulo: c.rotulo[lang], valor };
    }),
  })).filter(g => g.linhas.length > 0);
}

/** Selo ao lado do título: só siglas de categoria (PO, LA...). */
export function seloDaFicha(salva: unknown): string {
  const c = limparFicha(salva)?.categoria || '';
  return /^[A-Z]{2,4}$/.test(c) ? c : '';
}
