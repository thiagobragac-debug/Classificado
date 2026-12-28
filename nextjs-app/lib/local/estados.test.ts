import { describe, it, expect } from 'vitest';
import { STATE_OPTIONS, acharEstado } from './estados';

describe('acharEstado', () => {
  it.each([
    ['Brasil', 'MG', 'Minas Gerais'], ['Brasil', 'sao paulo', 'São Paulo'], ['Brasil', 'Estado de Goiás', 'Goiás'],
    ['Argentina', 'Provincia de Córdoba', 'Córdoba'], ['Paraguai', 'Departamento Central', 'Central'],
  ])('%s: %s vira %s', (pais, entrada, saida) => expect(acharEstado(STATE_OPTIONS[pais], entrada)).toBe(saida));
  it('desconhecido ou vazio dá null', () => {
    expect(acharEstado(STATE_OPTIONS.Brasil, 'Texas')).toBeNull();
    expect(acharEstado(STATE_OPTIONS.Brasil, undefined)).toBeNull();
  });
});
