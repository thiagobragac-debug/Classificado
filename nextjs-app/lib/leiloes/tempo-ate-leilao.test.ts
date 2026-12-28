import { describe, expect, it } from 'vitest';
import { tempoAteLeilao } from './tempo-ate-leilao';

const H = 3_600_000;

describe('tempoAteLeilao', () => {
  it('mostra só os dias quando falta mais de um dia', () => {
    expect(tempoAteLeilao(1441 * 24 * H + 9 * H, 'pt')).toBe('Faltam 1.441 dias');
    expect(tempoAteLeilao(2 * 24 * H, 'es')).toBe('Faltan 2 días');
    expect(tempoAteLeilao(30 * H, 'pt')).toBe('Falta 1 dia');
  });
  it('conta horas, minutos e segundos nas últimas 24 horas', () => {
    expect(tempoAteLeilao(24 * H - 1000, 'pt')).toBe('Começa em 23h 59min 59s');
    expect(tempoAteLeilao(5 * 60_000 + 3000, 'es')).toBe('Comienza en 05min 03s');
  });
  it('avisa que está começando quando o tempo zera', () => {
    expect(tempoAteLeilao(0, 'pt')).toBe('Iniciando…');
    expect(tempoAteLeilao(-5, 'es')).toBe('Comenzando…');
  });
});
