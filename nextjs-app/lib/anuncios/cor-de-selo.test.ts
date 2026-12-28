import { expect, it } from 'vitest';
import { corDeSelo } from './cor-de-selo';

it('escurece cor clara e mantém a que já é legível', () => {
  expect(corDeSelo('#15803D')).toBe('#15803d');
  expect(corDeSelo('#D97706')).not.toBe('#d97706');
  expect(corDeSelo('#FFFFFF')).toMatch(/^#[0-9a-f]{6}$/);
});
it('não quebra com valor vazio ou variável CSS', () => {
  expect(corDeSelo(null)).toBeUndefined();
  expect(corDeSelo('var(--clr-primary)')).toBe('var(--clr-primary)');
});
