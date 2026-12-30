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
  it('card com foto antiga também carrega a miniatura pronta', () => {
    const h = html(`${BASE}.jpg`, true);
    expect(h).toContain(`${BASE}.jpg.thumb.webp`);
    expect(h).not.toContain('_next/image');
  });
  it('sem a opção (galeria), usa a foto principal, sem o otimizador', () => {
    const h = html(`${BASE}.v2.webp`);
    expect(h).toContain(`${BASE}.v2.webp`);
    expect(h).not.toContain('_next/image');
    expect(h).not.toContain('thumb');
  });
  it('foto do Unsplash é redimensionada pelo próprio Unsplash', () => {
    const h = html('https://images.unsplash.com/photo-1?w=800&fit=crop');
    expect(h).toContain('https://images.unsplash.com/photo-1?');
    expect(h).toContain('w=640');
    expect(h).not.toContain('_next/image');
  });
  it('imagem de outro lugar do Storage não passa pelo otimizador', () => {
    expect(html(BASE.replace('ad-images', 'avatars') + '.webp')).not.toContain('_next/image');
  });
  it('imagem do próprio site segue pelo otimizador', () => {
    expect(html('/assets/x.webp')).toContain('_next/image');
  });
});
