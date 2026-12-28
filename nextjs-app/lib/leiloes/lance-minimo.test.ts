import { describe, expect, it } from 'vitest';
import { compararLotes, lanceMinimo, lanceMuitoAlto, lancesRapidos } from './lance-minimo';

describe('lance mínimo', () => {
  it('o primeiro lance pode ser igual ao inicial', () => expect(lanceMinimo(null, 1000, 50)).toBe(1000));
  it('os seguintes somam o incremento', () => expect(lanceMinimo(1000, 1000, 50)).toBe(1050));
  it('sem incremento, soma um centavo', () => expect(lanceMinimo(100.1, 0, 0)).toBe(100.11));
  it('sem lance inicial, aceita a partir de um centavo', () => expect(lanceMinimo(undefined, 0, 0)).toBe(0.01));
  it('todo lance rápido é aceito e cresce', () => {
    for (const [a, i, s] of [[null, 1000, 50], [1000, 500, 50], [null, 800, 0], [2500, 0, 0], [null, 0, 0], [90000, 1, 0]] as const) {
      const v = lancesRapidos(a, i, s);
      expect(v).toHaveLength(4);
      expect(v[0]).toBeGreaterThanOrEqual(lanceMinimo(a, i, s));
      expect([...v].sort((x, y) => x - y)).toEqual(v);
      expect(new Set(v).size).toBe(4);
    }
  });
  it('avisa sobre um zero a mais', () => {
    expect(lanceMuitoAlto(10500, 1050)).toBe(true);
    expect(lanceMuitoAlto(1500, 1050)).toBe(false);
  });
  it('ordena lotes por número', () =>
    expect(['10', '2', '01A', '01'].map(n => ({ lot_number: n })).sort(compararLotes).map(l => l.lot_number)).toEqual(['01', '01A', '2', '10']));
});
