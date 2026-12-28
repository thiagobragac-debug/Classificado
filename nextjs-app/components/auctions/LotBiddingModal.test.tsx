// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const m = vi.hoisted(() => ({ lance: vi.fn(), toast: vi.fn(), lang: 'pt' }));
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: m.lang, t: (k: string) => k }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/leiloes/teste', useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/components/AppImage', () => ({ AppImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} /> }));
vi.mock('@/lib/toast', () => ({ showToast: m.toast }));
vi.mock('@/lib/supabase', async orig => ({ ...(await orig<object>()), placeLotBid: m.lance }));

import LotBiddingModal, { type LotData } from './LotBiddingModal';

const lote = (current_bid: number | null) => ({ id: 'l1', lot_number: '01', title: 'Trator', min_bid: 1000, current_bid, image: null, video: null, sire: null, dam: null, description: null }) as unknown as LotData;
const tela = (p: Partial<React.ComponentProps<typeof LotBiddingModal>> = {}) =>
  <LotBiddingModal lot={lote(1000)} onClose={() => {}} userId="u1" isLive aceitaLances step={50} organizador="Leiloeira X" {...p} />;
const texto = () => (document.body.textContent || '').replace(/\u00a0/g, ' ');

beforeEach(() => { m.lang = 'pt'; m.lance.mockReset(); m.toast.mockReset(); });
afterEach(cleanup);

it('sem login mostra o link que volta para o leilão, e não os botões de lance', () => {
  render(tela({ userId: null as never }));
  expect(screen.getByText('Entrar para dar lances').closest('a')!.getAttribute('href')).toBe('/login?redirectTo=%2Fleiloes%2Fteste');
  expect(texto()).not.toContain('R$ 1.050,00');
});

it('confirma o lance com o aviso de compromisso e envia o valor escolhido', async () => {
  m.lance.mockResolvedValue({ success: true });
  render(tela());
  fireEvent.click(screen.getByRole('button', { name: /1\.050,00/ }));
  expect(texto()).toContain('você se compromete com este valor');
  expect(texto()).toContain('são de responsabilidade de Leiloeira X');
  expect(m.lance).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button').find(b => /confirmar/i.test(b.textContent || ''))!);
  await waitFor(() => expect(m.lance).toHaveBeenCalledWith('l1', 1050));
});

it('se o lance sobe durante a confirmação, volta para a escolha e avisa', () => {
  const { rerender } = render(tela());
  fireEvent.click(screen.getByRole('button', { name: /1\.050,00/ }));
  rerender(tela({ lot: lote(2000) }));
  expect(texto()).not.toContain('você se compromete');
  expect(m.toast.mock.calls[0][0].replace(/\u00a0/g, ' ')).toContain('R$ 2.050,00');
});

it('quem está vencendo não vê botões de lance; encerrado explica o próximo passo', () => {
  const { rerender } = render(tela({ isWinning: true }));
  expect(texto()).toContain('O maior lance é seu');
  expect(texto()).not.toContain('R$ 1.050,00');
  rerender(tela({ isWinning: true, isLive: false, isClosed: true }));
  expect(texto()).toContain('depende de confirmação de Leiloeira X');
});

it('o foco não volta ao botão de fechar quando chega um lance novo', () => {
  const { rerender } = render(tela());
  const campo = document.querySelector('input')!;
  campo.focus();
  rerender(tela({ lot: lote(1500), onClose: () => {} }));
  expect(document.activeElement).toBe(campo);
});

it('em espanhol, aviso de responsabilidade traduzido', () => {
  m.lang = 'es';
  render(tela());
  expect(texto()).toContain('son responsabilidad de Leiloeira X');
  expect(texto()).not.toContain('são de responsabilidade');
});

it('ficha do animal: aparece com pai e mãe do lote, em português e espanhol, e some sem dados', () => {
  const { rerender } = render(tela());
  expect(texto()).not.toContain('Ficha do animal');
  const comFicha = { ...lote(1000), sire: 'Pai: REM Armador', sire_es: 'Padre: REM Armador ES', ficha_animal: { especie: 'bovino', categoria: 'PO', peso: '1050' } } as unknown as LotData;
  rerender(tela({ lot: comFicha }));
  expect(texto()).toContain('Ficha do animalPO');
  expect(texto()).toContain('PaiREM Armador');
  expect(texto()).toContain('Peso1.050 kg');
  m.lang = 'es';
  rerender(tela({ lot: { ...comFicha } }));
  expect(texto()).toContain('Ficha del animal');
  expect(texto()).toContain('PadreREM Armador ES');
});
