// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('@/components/AppImage', () => ({ AppImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));

import { AdGallery } from './AdGallery';

afterEach(cleanup);

it('os botões da galeria não ficam dentro de outro botão e ampliar abre uma vez', () => {
  const { container } = render(<AdGallery {...({ images: ['a.webp', 'b.webp'], title: 'Touro' } as unknown as React.ComponentProps<typeof AdGallery>)} />);
  expect(container.querySelector('[role="button"] button, button button')).toBeNull();
  const antes = container.querySelectorAll('img').length;
  fireEvent.click(screen.getAllByRole('button', { name: /ampliar/i })[0]);
  expect(document.querySelectorAll('img').length).toBeGreaterThan(antes);
});
