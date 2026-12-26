import { describe, it, expect } from 'vitest';
import { adThumbFor, adThumbUrl, comMiniaturas } from './ad-image-variants';

const BASE = 'https://x.supabase.co/storage/v1/object/public/ad-images/uid/draft/1_abc';

describe('miniatura de foto de anúncio', () => {
  it('foto v2 tem miniatura com o mesmo nome-base', () => {
    expect(adThumbUrl(`${BASE}.v2.webp`)).toBe(`${BASE}.v2.thumb.webp`);
  });
  it('preserva a query string', () => {
    expect(adThumbUrl(`${BASE}.v2.webp?t=1`)).toBe(`${BASE}.v2.thumb.webp?t=1`);
  });
  it('foto antiga (sem .v2) usa <arquivo>.thumb.webp, e a miniatura dela não gera outra', () => {
    expect(adThumbUrl(`${BASE}.jpg`)).toBe(`${BASE}.jpg.thumb.webp`);
    expect(adThumbUrl(`${BASE}.jpg.thumb.webp`)).toBeNull();
  });
  it('a própria miniatura não gera outra', () => {
    expect(adThumbUrl(`${BASE}.v2.thumb.webp`)).toBeNull();
  });
  it('URL de fora do bucket ad-images é ignorada', () => {
    expect(adThumbUrl('https://images.unsplash.com/foto.v2.webp')).toBeNull();
    expect(adThumbUrl('https://x.supabase.co/storage/v1/object/public/avatars/u/a.v2.webp')).toBeNull();
    expect(adThumbUrl(null)).toBeNull();
    expect(adThumbUrl('')).toBeNull();
  });
  it('funciona com caminho de Storage (para apagar)', () => {
    expect(adThumbFor('uid/draft/1_abc.v2.webp')).toBe('uid/draft/1_abc.v2.thumb.webp');
  });
  it('apagar inclui a miniatura de cada foto', () => {
    expect(comMiniaturas(['u/a.v2.webp', 'u/b.webp'])).toEqual(['u/a.v2.webp', 'u/a.v2.thumb.webp', 'u/b.webp', 'u/b.webp.thumb.webp']);
  });
});
