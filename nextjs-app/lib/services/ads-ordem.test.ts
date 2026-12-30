import { describe, expect, it, vi } from 'vitest';

const ordens: string[] = [];
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ from: () => {
  const q: any = new Proxy({}, { get: (_a, p: string) => {
    if (p === 'then') return (ok: any) => ok({ data: [], count: 0, error: null });
    return (c: string, o?: { ascending?: boolean }) => { if (p === 'order') ordens.push(c + (o?.ascending === false ? ' desc' : '')); return q; };
  } });
  return q;
} }) }));

import { adsSearchParamsSchema, getAdsListagem } from './ads.service';

const ordem = async (url: Record<string, string>) => { ordens.length = 0; await getAdsListagem(adsSearchParamsSchema.parse(url), {}); return [...ordens]; };

// Os planos pagos prometem "aparecer na frente nas buscas".
describe('ordem da listagem', () => {
  it('sem escolha da pessoa, o destaque pago vem primeiro', async () => {
    expect(await ordem({})).toEqual(['featured desc', 'created_at desc', 'id']);
    expect(await ordem({ busca: 'nelore', ordem: 'qualquer' })).toEqual(['featured desc', 'created_at desc', 'id']);
  });
  it('"Mais recentes" e preço respeitam a escolha', async () => {
    expect(await ordem({ ordem: 'recent' })).toEqual(['created_at desc', 'id']);
    expect(await ordem({ ordem: 'price_asc' })).toEqual(['price', 'id']);
  });
});
