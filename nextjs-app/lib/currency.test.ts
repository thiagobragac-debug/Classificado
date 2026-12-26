import { describe, expect, it } from 'vitest';
import { formatPrecoAnuncio, unidadeDePreco } from './currency';
describe('preço do anúncio', () => {
  it('mostra centavos só quando existem', () => {
    expect(formatPrecoAnuncio(0.35)).toBe('R$ 0,35');
    expect(formatPrecoAnuncio(0.9, 'BRL', 'es')).toBe('R$ 0,90');
    expect(formatPrecoAnuncio(160000)).toBe('R$ 160.000');
    expect(formatPrecoAnuncio(1234.5)).toBe('R$ 1.234,50');
  });
  it('traduz a unidade', () => {
    expect(unidadeDePreco('por cabeça', null, 'es')).toBe('por cabeza');
    expect(unidadeDePreco('por cabeça', null, 'pt')).toBe('por cabeça');
    expect(unidadeDePreco('por lote', null, 'es')).toBe('por lote');
    expect(unidadeDePreco(null, null, 'es')).toBe('');
  });
});
