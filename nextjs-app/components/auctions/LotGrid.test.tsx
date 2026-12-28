// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/leiloes/x', useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/AppImage', () => ({ AppImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));

import LotGrid from './LotGrid';
import type { LotData } from './LotBiddingModal';

const lotes = ['02', '01'].map(n => ({ id: `id-${n}`, lot_number: n, title: `Touro ${n}`, min_bid: 1000, image: null, video: null, sire: null, dam: null, description: null })) as unknown as LotData[];
afterEach(cleanup);

it('cada cartão leva à página do lote, e sem lances abertos não há botão', () => {
  render(<LotGrid lots={lotes} isLive={false} leilaoSlug="x" />);
  expect(screen.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/leiloes/x/lote-01', '/leiloes/x/lote-02']);
  expect(screen.queryByRole('button')).toBeNull();
});

it('ao vivo, "Dar Lance" abre a janela sem sair do leilão, e o login volta para o lote', () => {
  render(<LotGrid lots={lotes} isLive leilaoSlug="x" />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Dar Lance' })[1]);
  expect(screen.getByRole('dialog').textContent).toContain('Touro 02');
  expect(screen.getByText('Entrar para dar lances').closest('a')!.getAttribute('href')).toBe('/login?redirectTo=%2Fleiloes%2Fx%2Flote-02');
});
