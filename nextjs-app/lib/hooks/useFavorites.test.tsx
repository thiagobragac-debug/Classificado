// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => ({ dono: null as string | null, conta: new Set<string>(), chamadas: [] as string[], falhar: false }));
vi.mock('../supabase', () => ({
  getSession: async () => (h.dono ? { user: { id: h.dono } } : null),
  getMyFavoriteIds: async () => [...h.conta],
  rpcToggleFav: async (id: string) => { h.chamadas.push(id); if (h.falhar) throw new Error('rede'); if (h.conta.delete(id)) return false; h.conta.add(id); return true; },
}));
vi.mock('../toast', () => ({ showToast: vi.fn() }));
vi.mock('../idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }));

let raiz: Root, api: any;
async function montar() {
  vi.resetModules();
  const { useFavorites } = await import('./useFavorites');
  const C = () => { api = useFavorites(); return null; };
  raiz = createRoot(document.createElement('div'));
  await act(async () => { raiz.render(<C />); });
}
const alternar = (...ids: string[]) => act(async () => { await Promise.all(ids.map(id => api.toggleFav(id))); });

beforeEach(() => { localStorage.clear(); Object.assign(h, { dono: null, conta: new Set(), chamadas: [], falhar: false }); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => act(() => raiz.unmount()));

describe('favoritos', () => {
  it('em outro aparelho o coração vem da conta, e o clique desmarca', async () => {
    h.dono = 'u'; h.conta = new Set(['a']);
    await montar();
    expect(!!api.favs['a']).toBe(true);
    await alternar('a');
    expect([!!api.favs['a'], h.conta.size]).toEqual([false, 0]);
  });
  it('clique duplo não desfaz o próprio clique', async () => {
    h.dono = 'u'; await montar(); await alternar('a', 'a');
    expect([!!api.favs['a'], h.chamadas]).toEqual([true, ['a']]);
  });
  it('favoritos de visitante sobem no login sem desmarcar os que já estavam lá', async () => {
    await montar(); await alternar('a'); await alternar('b');
    act(() => raiz.unmount());
    h.dono = 'u'; h.conta = new Set(['a']);
    await montar();
    expect([[...h.conta].sort(), h.chamadas]).toEqual([['a', 'b'], ['b']]);
  });
  it('quem lista os favoritos pode esperar o envio do que foi marcado antes de entrar', async () => {
    await montar(); await alternar('a', 'b');
    const { showToast } = await import('../toast');
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Entre na sua conta'), 'success', 8000, { texto: 'Entrar', href: expect.stringMatching(/^\/login\?redirectTo=%2F/) });
    act(() => raiz.unmount());
    h.dono = 'u'; vi.resetModules();
    const { garantirCarga } = await import('./useFavorites');
    await garantirCarga();
    expect([...h.conta].sort()).toEqual(['a', 'b']);
    await montar();
  });
  it('falha da rede devolve o coração ao estado anterior', async () => {
    h.dono = 'u'; await montar(); h.falhar = true; await alternar('a');
    expect(!!api.favs['a']).toBe(false);
  });
});
