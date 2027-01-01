// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';

const CONSULTA_MENSAGENS = readFileSync('lib/dados/mensagens.ts', 'utf8').match(/select\('\*, ads.*'\)/)![0];
const e = vi.hoisted(() => ({ msgs: [] as any[], marcadas: [] as string[] }));
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }));
vi.mock('@/lib/toast', () => ({ showToast: vi.fn() }));
vi.mock('@/lib/supabase', async () => {
  const { situacaoDaMensagem } = await vi.importActual<typeof import('@/lib/dados/mensagens')>('@/lib/dados/mensagens');
  const canal: any = { on: () => canal, subscribe: () => canal };
  return {
    situacaoDaMensagem, CHAVE_NAO_LIDAS: 'k', SendMessageError: class extends Error {}, sendMessage: vi.fn(),
    getSupabase: () => ({ channel: () => canal, removeChannel: () => {} }),
    getMyMessages: async () => e.msgs.map(m => ({ ...m })),
    contarNaoLidas: async () => e.msgs.filter(m => m.receiver_id === 'eu' && m.read_at === null).length,
    marcarConversaLida: async (ad: string, outro: string) => {
      e.marcadas.push(`${ad}:${outro}`);
      e.msgs.forEach(m => { if (m.ad_id === ad && m.sender_id === outro) m.read_at = 'agora'; });
    },
  };
});
import { MessagesTab } from './MessagesTab';
import { situacaoDaMensagem } from '@/lib/dados/mensagens';
import { contarNaoLidas } from '@/lib/supabase';

function Tela({ visivel }: { visivel: boolean }) {
  const { data = 0 } = useSWR(['k', 'eu'], () => contarNaoLidas('eu'));
  return <><b data-testid="topo">{data}</b><MessagesTab userId="eu" visivel={visivel} /></>;
}
const tela = (visivel = true) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Tela visivel={visivel} /></SWRConfig>;
const msg = (id: string, de: string, read_at: string | null) => ({ id, ad_id: 'ad1', sender_id: de, receiver_id: 'eu', content: 'oi ' + id, created_at: '2026-12-25T10:00:00Z', read_at, sender: { name: 'Pessoa ' + de }, receiver: { name: 'Eu' }, ads: { title_pt: 'Trator' } });

beforeEach(() => { e.marcadas.length = 0; e.msgs = [msg('1', 'ana', null), msg('2', 'ana', null), msg('3', 'bia', null), msg('4', 'caio', '2026-01-01')]; });
afterEach(cleanup);

it('mostra o nome que vem do banco (nome_publico)', async () => {
  e.msgs = [{ ...msg('1', 'ana', null), sender: { name: 'Haras Ana' } }];
  render(tela());
  expect(await screen.findByText('Haras Ana')).toBeInTheDocument();
  expect(CONSULTA_MENSAGENS).not.toMatch(/[(,] ?(name|display_name)[,)]/); // o nome completo nem é pedido
});

describe('mensagens não lidas', () => {
  it('mostra por conversa; abrir uma zera só ela e atualiza o contador do topo', async () => {
    render(tela());
    expect(await screen.findByLabelText('2 não lidas')).toBeInTheDocument();
    expect(screen.getByLabelText('1 não lidas')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('topo')).toHaveTextContent('3'));
    expect(e.marcadas).toEqual([]); // ver a lista não marca nada
    fireEvent.click(screen.getByText('Pessoa ana'));
    await waitFor(() => expect(screen.getByTestId('topo')).toHaveTextContent('1'));
    expect(e.marcadas).toEqual(['ad1:ana']);
  });
  it('com o painel em outra aba, a conversa aberta não é dada como lida', async () => {
    render(tela(false));
    fireEvent.click(await screen.findByText('Pessoa ana'));
    await new Promise(r => setTimeout(r, 100));
    expect(e.marcadas).toEqual([]);
  });
});

describe('confirmação de entrega e leitura', () => {
  const C = '2026-12-31T10:00:00Z', D = '2026-12-31T11:00:00Z';
  it('separa enviada, entregue e lida, sem contar a marcação em massa como leitura', () => {
    expect(situacaoDaMensagem({ created_at: C, read_at: null })).toBe('enviada');
    expect(situacaoDaMensagem({ created_at: C, read_at: null, delivered_at: D })).toBe('entregue');
    expect(situacaoDaMensagem({ created_at: C, read_at: D, delivered_at: D })).toBe('lida');
    expect(situacaoDaMensagem({ created_at: C, read_at: C })).toBe('enviada');
  });
  it('mostra só nas mensagens que eu enviei', async () => {
    const minha = (id: string, extra: object) => ({ ...msg(id, 'eu', null), receiver_id: 'ana', receiver: { name: 'Pessoa ana' }, ...extra });
    e.msgs = [minha('3', {}), minha('2', { delivered_at: D }), minha('1', { delivered_at: D, read_at: D }), msg('0', 'ana', D)];
    const { container } = render(tela());
    expect(await screen.findByLabelText('Enviada')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pessoa ana'));
    await screen.findByText('oi 0');
    expect([...container.querySelectorAll('[data-situacao]')].map(x => x.textContent)).toEqual(['Lida', 'Entregue', 'Enviada']);
  });
});
