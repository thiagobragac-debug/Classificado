// Mesma conta de place_lot_bid_atomic (migration 20261226180000): o primeiro
// lance pode ser igual ao lance inicial; os seguintes somam o incremento.
export function lanceMinimo(atual: number | null | undefined, inicial: number | null | undefined, incremento: number): number {
  const v = Number(atual) > 0
    ? Number(atual) + Math.max(incremento || 0, 0.01)
    : Math.max(Number(inicial) || 0, 0.01);
  return Math.round(v * 100) / 100;
}

/**
 * Teto do lance: até metade a mais que o valor do lote, ou 10 incrementos, ou R$ 1.000 (o que
 * for maior). Assim poucos lances não disparam o preço. Lote sem lance nem valor inicial: até
 * R$ 10.000. Mesma conta do banco (migration 20261231100000).
 */
export function lanceMaximo(atual: number | null | undefined, inicial: number | null | undefined, incremento: number): number {
  const base = Math.max(Number(atual) || 0, Number(inicial) || 0);
  const teto = base > 0 ? base + Math.max(base / 2, 10 * (incremento || 0), 1_000) : Math.max(10_000, 10 * (incremento || 0));
  return Math.round(Math.max(teto, lanceMinimo(atual, inicial, incremento)) * 100) / 100;
}

/** Quatro valores prontos, todos aceitos pelo servidor; o primeiro é o mínimo. */
export function lancesRapidos(atual: number | null | undefined, inicial: number | null | undefined, incremento: number): number[] {
  const minimo = lanceMinimo(atual, inicial, incremento);
  const base = Number(atual) > 0 ? Number(atual) : Number(inicial) || 0;
  if (incremento > 0) {
    return [0, 1, 4, 9].map(n => Math.round((minimo + n * incremento) * 100) / 100);
  }
  const saltos = base < 2_000 ? [100, 200, 500, 1_000]
    : base < 10_000 ? [100, 250, 500, 1_000]
    : base < 50_000 ? [500, 1_000, 2_500, 5_000]
    : [1_000, 5_000, 10_000, 25_000];
  const valores = saltos.map(s => Math.round((base + s) * 100) / 100);
  // Lote ainda sem lance: o próprio lance inicial é o primeiro botão.
  return !(Number(atual) > 0) && base > 0 ? [minimo, ...valores.slice(0, 3)] : valores;
}

/** Valor muito acima do mínimo costuma ser zero a mais: a tela pede atenção. */
export const lanceMuitoAlto = (valor: number, minimo: number): boolean => minimo >= 1 && valor >= minimo * 3;

/** "2" antes de "10"; "01A" depois de "01". */
export const compararLotes = (a: { lot_number: string }, b: { lot_number: string }): number =>
  String(a.lot_number).localeCompare(String(b.lot_number), 'pt-BR', { numeric: true, sensitivity: 'base' });
