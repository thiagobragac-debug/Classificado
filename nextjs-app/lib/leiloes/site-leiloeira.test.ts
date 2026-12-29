import { describe, expect, it } from 'vitest';
import { nomeDoSite, siteDigitado } from './site-leiloeira';

describe('siteDigitado', () => {
  it('completa o protocolo e mantém o que já veio completo', () => {
    expect(siteDigitado(' www.leiloeira.com.br ')).toBe('https://www.leiloeira.com.br');
    expect(siteDigitado('http://leiloeira.com.br/agenda')).toBe('http://leiloeira.com.br/agenda');
  });
  it('recusa o que não é site', () => {
    for (const t of ['', '(34) 99999-0000', 'leiloeira', 'contato@leiloeira.com.br', 'mailto:a@b.com', 'javascript:alert(1)', 'site com.br', `a.com/${'x'.repeat(200)}`]) {
      expect(siteDigitado(t), t).toBeNull();
    }
  });
});

it('nomeDoSite tira protocolo e www', () => {
  expect(nomeDoSite('https://www.leiloeira.com.br/agenda')).toBe('leiloeira.com.br');
});
