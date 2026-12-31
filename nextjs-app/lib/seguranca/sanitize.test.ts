import { describe, it, expect } from 'vitest';
import { sanitizeHtml, sanitizeInstitutionalHtml } from './sanitize';

describe('sanitizeHtml', () => {
  it('preserva formatação básica permitida', () => {
    expect(sanitizeHtml('<p>Olá <strong>mundo</strong></p>')).toBe('<p>Olá <strong>mundo</strong></p>');
  });

  it('remove <script>', () => {
    const out = sanitizeHtml('<p>oi</p><script>alert(1)</script>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert');
  });

  it('remove atributo onerror em <img> mesmo com a tag fora da allowlist', () => {
    const out = sanitizeHtml('<img src=x onerror="alert(1)">');
    expect(out).not.toContain('onerror');
    expect(out).not.toContain('<img');
  });

  it('remove onclick de um elemento permitido', () => {
    const out = sanitizeHtml('<p onclick="alert(1)">clique</p>');
    expect(out).not.toContain('onclick');
    expect(out).toContain('clique');
  });

  it('remove atributo style (pode conter url() executável)', () => {
    const out = sanitizeHtml('<p style="background:url(javascript:alert(1))">x</p>');
    expect(out).not.toContain('style');
  });

  it('mantém href em links mas neutraliza javascript:', () => {
    const limpo = sanitizeHtml('<a href="javascript:alert(1)">clique</a>');
    expect(limpo.toLowerCase()).not.toContain('javascript:');
  });

  it('remove tag não permitida (iframe) preservando o texto ao redor quando aplicável', () => {
    const out = sanitizeHtml('<p>antes</p><iframe src="//evil.com"></iframe><p>depois</p>');
    expect(out).not.toContain('<iframe');
    expect(out).toContain('antes');
    expect(out).toContain('depois');
  });

  it('null/undefined retornam string vazia', () => {
    expect(sanitizeHtml(null)).toBe('');
    expect(sanitizeHtml(undefined)).toBe('');
  });

  // A allowlist de leitura de anuncio/[id]/page.tsx divergia desta (sem 'a'/'u'/'s'), então um link,
  // sublinhado ou tachado formatado no editor sobrevivia à gravação e desaparecia só na página
  // pública. Trava aqui a allowlist que agora é compartilhada entre escrita e leitura.
  it('preserva sublinhado e tachado (toolbar do editor de descrição)', () => {
    expect(sanitizeHtml('<u>sublinhado</u> e <s>tachado</s>')).toBe('<u>sublinhado</u> e <s>tachado</s>');
  });

  it('preserva link com href/target/rel', () => {
    const out = sanitizeHtml('<a href="https://exemplo.com" target="_blank">site</a>');
    expect(out).toContain('href="https://exemplo.com"');
    expect(out).toContain('site');
  });

  // href/target passaram a sobreviver de verdade nesta rodada — sem isto, um link com target="_blank"
  // e sem rel="noopener" permite que a página de destino acesse window.opener e redirecione a aba
  // original (reverse tabnabbing).
  it('força rel="noopener noreferrer" quando target="_blank"', () => {
    const out = sanitizeHtml('<a href="https://exemplo.com" target="_blank">site</a>');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('não força rel quando não há target="_blank" (não muda comportamento de link interno)', () => {
    const out = sanitizeHtml('<a href="/interno">site</a>');
    expect(out).not.toContain('rel=');
  });
});

describe('sanitizeInstitutionalHtml', () => {
  it('mantém as cores e caixas das páginas e continua tirando o que é perigoso', () => {
    const caixa = '<div style="background:rgba(239,68,68,.07);color:var(--clr-text,#111)"><p>oi</p></div>'
    expect(sanitizeInstitutionalHtml(caixa)).toBe(caixa)
    const out = sanitizeInstitutionalHtml('<p style="color:red" onclick="x()">a</p><script>x()</script><a href="javascript:x()">b</a>')
    expect(out).toContain('style="color:red"')
    expect(out).not.toMatch(/onclick|script/)
  })
})
