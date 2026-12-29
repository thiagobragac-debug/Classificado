import { describe, expect, it } from 'vitest';
import { organizadorJsonLd } from './organizador-json-ld';

describe('organizadorJsonLd', () => {
  it('inclui o site do organizador', () => {
    expect(organizadorJsonLd('ABCZ', ' https://expozebu.com.br ')).toEqual({
      '@type': 'Organization', name: 'ABCZ', url: 'https://expozebu.com.br',
    });
  });
  it('não usa telefone, e-mail ou endereço inseguro como url', () => {
    for (const contato of ['(34) 99999-0000', 'contato@leiloeira.com.br', 'javascript:alert(1)', '', null]) {
      expect(organizadorJsonLd('Leiloeira', contato)).toEqual({ '@type': 'Organization', name: 'Leiloeira' });
    }
  });
  it('sem nome não declara organizador', () => {
    expect(organizadorJsonLd(' ', 'https://a.com')).toBeUndefined();
    expect(organizadorJsonLd(null)).toBeUndefined();
  });
});
