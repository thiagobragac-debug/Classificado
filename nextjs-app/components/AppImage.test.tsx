import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppImage } from './AppImage';

const BASE = 'https://rfzuzuobwuanmbrcthqe.supabase.co/storage/v1/object/public/ad-images/u/draft/1';
const html = (src: string, miniatura?: boolean) =>
  renderToStaticMarkup(<AppImage miniatura={miniatura} src={src} alt="x" width={300} height={200} />);

describe('AppImage com miniatura', () => {
  it('card com foto nova carrega a miniatura direto do Storage, sem o otimizador', () => {
    const h = html(`${BASE}.v2.webp`, true);
    expect(h).toContain(`${BASE}.v2.thumb.webp`);
    expect(h).not.toContain('_next/image');
  });
  it('card com foto antiga segue pelo otimizador', () => {
    expect(html(`${BASE}.webp`, true)).toContain('_next/image');
  });
  it('sem a opção (galeria), usa a foto principal', () => {
    const h = html(`${BASE}.v2.webp`);
    expect(h).toContain('_next/image');
    expect(h).not.toContain('thumb');
  });
});
