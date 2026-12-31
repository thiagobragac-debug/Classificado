import type { MoedaAnuncio } from '@/lib/currency';
import { distancia, semAcento } from './busca-texto';
import { lerValorDigitado } from './valor-digitado';

const VALOR = /^(r\$|rs|us\$|u\$s|ar\$|\$u|\$b|\$|gs\.?|bs\.?)?\s*(\d[\d.,]*)\s*(mil|milh(?:ao|oes)|millon(?:es)?)?\s*(?:reais|real|pesos|dolares|guaranies|bolivianos)?$/;
const MOEDA_DO_SINAL: Record<string, MoedaAnuncio> = { 'r$': 'BRL', rs: 'BRL', 'us$': 'USD', 'u$s': 'USD', 'ar$': 'ARS', '$u': 'UYU', gs: 'PYG', '$b': 'BOB', bs: 'BOB' };

/** "R$ 5000", "5 mil reais" e "5.000" são um valor; null quando a busca não é um valor. */
export function valorNaBusca(texto: string): { valor: string; moeda: MoedaAnuncio | '' } | null {
  const achado = VALOR.exec(semAcento(texto).trim());
  if (!achado) return null;
  const [, sinal = '', digitos, escala] = achado;
  const numero = Number(lerValorDigitado(digitos)) * (!escala ? 1 : escala === 'mil' ? 1_000 : 1_000_000);
  if (!(numero > 0 && numero < 1e12)) return null;
  return { valor: String(numero), moeda: MOEDA_DO_SINAL[sinal.replace('.', '')] ?? '' };
}

const palavrasDoNome = (texto: string) => (semAcento(texto).match(/[a-z]{4,}/g) ?? []).map(p => p.replace(/s$/, ''));

/** Nomes de categoria escritos quase como o que foi digitado: "bovinu" sugere Bovinos. */
export function nomesParecidos<T>(texto: string, itens: T[], nomeDe: (item: T) => string, maximo = 3): T[] {
  const digitadas = palavrasDoNome(texto);
  const diferenca = (item: T) => Math.min(Infinity, ...digitadas.flatMap(p => palavrasDoNome(nomeDe(item)).map(n => {
    const d = distancia(p, n);
    return d <= (Math.min(p.length, n.length) >= 7 ? 2 : 1) ? d : Infinity;
  })));
  return itens
    .map(item => ({ item, d: diferenca(item) }))
    .filter(x => x.d < Infinity)
    .sort((a, b) => a.d - b.d)
    .slice(0, maximo)
    .map(x => x.item);
}
