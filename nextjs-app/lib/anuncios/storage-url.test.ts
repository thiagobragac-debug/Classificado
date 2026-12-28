import { describe, it, expect } from 'vitest';
import { urlDoStoragePublico } from './storage-url';

const BASE = 'https://abc.supabase.co';
const ok = `${BASE}/storage/v1/object/public/ad-images/uid/draft/1.webp`;

describe('urlDoStoragePublico', () => {
  it('aceita arquivo público do Storage do projeto', () => {
    expect(urlDoStoragePublico(ok, BASE)).toBe(ok);
  });
  it('recusa outro host, inclusive outro projeto Supabase e host parecido', () => {
    expect(urlDoStoragePublico(ok.replace('abc.', 'xyz.'), BASE)).toBeNull();
    expect(urlDoStoragePublico('https://abc.supabase.co.evil.example/storage/v1/object/public/a.webp', BASE)).toBeNull();
    expect(urlDoStoragePublico('https://evil.example/storage/v1/object/public/a.webp', BASE)).toBeNull();
  });
  it('recusa http, javascript: e data:', () => {
    expect(urlDoStoragePublico(ok.replace('https:', 'http:'), BASE)).toBeNull();
    expect(urlDoStoragePublico('javascript:alert(1)', BASE)).toBeNull();
    expect(urlDoStoragePublico('data:image/png;base64,AAAA', BASE)).toBeNull();
  });
  it('recusa usuário/senha na URL (truque do @)', () => {
    expect(urlDoStoragePublico('https://abc.supabase.co@evil.example/storage/v1/object/public/a.webp', BASE)).toBeNull();
    expect(urlDoStoragePublico('https://evil@abc.supabase.co/storage/v1/object/public/a.webp', BASE)).toBeNull();
  });
  it('recusa caminho fora da área pública do Storage', () => {
    expect(urlDoStoragePublico(`${BASE}/storage/v1/object/sign/kyc-docs/x.png`, BASE)).toBeNull();
    expect(urlDoStoragePublico(`${BASE}/rest/v1/profiles`, BASE)).toBeNull();
  });
  it('recusa o que não é texto, vazio, grande demais ou sem projeto configurado', () => {
    expect(urlDoStoragePublico({ toString: () => ok }, BASE)).toBeNull();
    expect(urlDoStoragePublico('', BASE)).toBeNull();
    expect(urlDoStoragePublico(`${ok}?${'a'.repeat(600)}`, BASE)).toBeNull();
    expect(urlDoStoragePublico(ok, undefined)).toBeNull();
  });
});
