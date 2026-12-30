import { normalizeCountry } from '@/lib/local/geo-utils';

// BUG CORRIGIDO (validação do zero, rodada 6): a reescrita de i18n de
// 2026-08-26/27 trocou o mapa estático de símbolos (BRL→'R$', etc.) por
// Intl.NumberFormat(locale, {style:'currency'}).formatToParts()/.format(),
// variando o locale por idioma de exibição (es-AR para espanhol). O
// problema: símbolo de moeda não é uma tradução — é uma convenção
// internacional fixa. es-AR não tem símbolo de BRL nos dados CLDR (BRL não é
// a moeda local da Argentina), então o Intl cai pro próprio código ISO como
// "símbolo": um usuário vendo a página em espanhol via literalmente "BRL
// 160.000,00" em vez de "R$ 160.000,00" em TODA página que mostra preço —
// achado independentemente em /planos, /listagem e /leiloes. O símbolo agora
// vem de um mapa fixo (igual o que já existia certo em FavoritesTab.tsx/
// MyAdsTab.tsx antes da reescrita) — só a formatação do NÚMERO (separador
// decimal/milhar) continua variando por idioma via Intl, que é o único eixo
// em que isso realmente muda entre pt-BR e es.
const CURRENCY_SYMBOLS: Record<string, string> = {
  BRL: 'R$',
  USD: 'US$',
  ARS: 'AR$',
  PYG: '₲',
  UYU: '$U',
  BOB: 'Bs',
};

/** Moedas usadas nos anúncios, na ordem em que aparecem para escolher. */
export const MOEDAS_ANUNCIO = ['BRL', 'USD', 'ARS', 'UYU', 'PYG', 'BOB'] as const;
export type MoedaAnuncio = typeof MOEDAS_ANUNCIO[number];

const MOEDA_DO_PAIS: Record<string, MoedaAnuncio> = { Brasil: 'BRL', Argentina: 'ARS', Uruguai: 'UYU', Paraguai: 'PYG', 'Bolívia': 'BOB' };

/**
 * Moeda em que os preços da lista são comparados. Não há câmbio no site: juntar
 * reais e guaranis na mesma faixa de preço punha um trator ao lado de um saco de ração.
 */
export function moedaDeComparacao(escolhida?: string | null, pais?: string | null): MoedaAnuncio {
  return MOEDAS_ANUNCIO.find(m => m === escolhida) ?? MOEDA_DO_PAIS[normalizeCountry(pais) ?? ''] ?? 'BRL';
}

export function getCurrencySymbol(currency?: string | null): string {
  const code = (currency || 'BRL').toUpperCase();
  if (CURRENCY_SYMBOLS[code]) return CURRENCY_SYMBOLS[code];
  // Moeda fora do mapa conhecido: melhor um símbolo aproximado via Intl do
  // que nada, mas isso não deveria acontecer para as moedas hoje em uso
  // (BRL/ARS/UYU/USD).
  try {
    const parts = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code, maximumFractionDigits: 0 }).formatToParts(0);
    const symbol = parts.filter(p => p.type === 'currency').map(p => p.value).join('');
    return symbol && symbol !== code ? symbol : code;
  } catch {
    return code;
  }
}

export function formatCurrencyAmount(amount: number, lang: 'pt' | 'es' = 'pt', options?: Intl.NumberFormatOptions): string {
  const locale = lang === 'es' ? 'es-AR' : 'pt-BR';
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, ...options }).format(amount);
}

export function formatPrice(amount: number, currency?: string | null, lang: 'pt' | 'es' = 'pt'): string {
  return `${getCurrencySymbol(currency)} ${formatCurrencyAmount(amount, lang)}`;
}

/** Preço de anúncio: sem centavos quando é redondo, com centavos quando tem. */
export function formatPrecoAnuncio(amount: number, currency?: string | null, lang: 'pt' | 'es' = 'pt'): string {
  // Compara em centavos: 10.004 aparece como 10, não como 10,00.
  const casas = Math.round(amount * 100) % 100 === 0 ? 0 : 2;
  return `${getCurrencySymbol(currency)} ${formatCurrencyAmount(amount, lang, { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
}

// Unidades oferecidas no formulário (price_unit_es quase nunca é preenchido).
const UNIDADES_ES: Record<string, string> = {
  'por cabeça': 'por cabeza', 'por unidade': 'por unidad', 'por saca (60kg)': 'por bolsa (60kg)',
  'por hectare': 'por hectárea', 'por arroba': 'por arroba', 'por kg': 'por kg',
};

export function unidadeDePreco(pt: string | null | undefined, es: string | null | undefined, lang: string): string {
  if (lang !== 'es') return pt || '';
  return es || UNIDADES_ES[(pt || '').trim().toLowerCase()] || pt || '';
}
