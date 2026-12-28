import { describe, it, expect } from 'vitest';
import { carregarVencedores, estaVencendo } from './vencedores-leilao';

function banco(lances: unknown[], perfis: unknown[]) {
  const ors: string[] = [];
  const sb = { from: (t: string) => ({ select: () => ({
    or: async (f: string) => { ors.push(f); return { data: ors.length === 1 ? lances : [], error: null }; },
    in: async () => ({ data: t === 'profiles' ? perfis : [], error: null }),
  }) }) };
  return { sb: sb as never, ors };
}

describe('carregarVencedores', () => {
  it('liga cada lote ao perfil de quem deu o lance atual', async () => {
    const { sb, ors } = banco([{ lot_id: 'a', user_id: 'u1' }], [{ id: 'u1', name: 'Ana', display_name: null }]);
    const r = await carregarVencedores(sb, [{ id: 'a', current_bid: 500.5 }, { id: 'b', current_bid: null }]);
    expect(ors).toEqual(['and(lot_id.eq.a,amount.eq.500.5)']);
    expect(r.a.name).toBe('Ana');
    expect(r.b).toBeUndefined();
  });
  it('sem lances não consulta nada; muitos lotes vão em blocos de 50', async () => {
    const vazio = banco([], []);
    expect(await carregarVencedores(vazio.sb, [{ id: 'a' }])).toEqual({});
    expect(vazio.ors).toHaveLength(0);
    const cheio = banco([], []);
    await carregarVencedores(cheio.sb, Array.from({ length: 120 }, (_, i) => ({ id: `l${i}`, current_bid: 1 })));
    expect(cheio.ors).toHaveLength(3);
  });
});

describe('estaVencendo', () => {
  const lote = { id: 'l1', current_bid: '500.00' };
  it.each([
    ['meu maior lance é o atual', { l1: 500 }, 'eu', true],
    ['alguém superou', { l1: 300 }, 'eu', false],
    ['não dei lance', {}, 'eu', false],
    ['visitante', { l1: 500 }, undefined, false],
  ])('%s', (_n, meus, uid, esperado) => expect(estaVencendo(lote, meus, uid)).toBe(esperado));
  it('lote sem lance não tem vencedor', () => expect(estaVencendo({ id: 'l1', current_bid: null }, { l1: 0 }, 'eu')).toBe(false));
});
