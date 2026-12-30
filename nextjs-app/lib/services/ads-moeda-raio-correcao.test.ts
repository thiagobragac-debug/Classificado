import { beforeEach, describe, expect, it, vi } from 'vitest';

let eqs: string[] = [], rpcs: any[] = [], buscas: string[] = [];
let total: (busca: string) => number = () => 3;
const consulta = () => {
  let busca = '';
  const q: any = new Proxy({}, { get: (_a, p: string) => {
    if (p === 'then') return (ok: any) => ok({ data: [], count: total(busca), error: null });
    return (...a: any[]) => {
      if (p === 'eq') eqs.push(a.join('='));
      if (p === 'textSearch') { busca = a[1]; buscas.push(busca); }
      return q;
    };
  } });
  return q;
};
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ from: consulta, rpc: (...a: any[]) => { rpcs.push(a); return consulta(); } }) }));
import { adsSearchParamsSchema, getAdsListagemComFallbackGeografico } from './ads.service';

const buscar = (url: Record<string, string>, geo = {}) => getAdsListagemComFallbackGeografico(adsSearchParamsSchema.parse(url), geo);
const moeda = () => eqs.filter(e => e.startsWith('currency'));

describe('preço, distância e correção da busca', () => {
  beforeEach(() => { eqs = []; rpcs = []; buscas = []; total = () => 3; });

  it('preço só se compara na mesma moeda', async () => {
    await buscar({ preco_max: '5000' }); expect(moeda()).toEqual(['currency=BRL']);
    eqs = []; await buscar({ ordem: 'price_asc', pais: 'Paraguai' }); expect(moeda()).toEqual(['currency=PYG']);
    eqs = []; await buscar({ ordem: 'price_asc', pais: 'Paraguai', moeda: 'USD' }); expect(moeda()).toEqual(['currency=USD']);
    eqs = []; await buscar({ preco_min: '1', moeda: 'XXX' }); expect(moeda()).toEqual(['currency=BRL']);
  });
  it('sem preço na busca, todas as moedas aparecem', async () => {
    await buscar({ busca: 'trator', moeda: 'USD' });
    expect(moeda()).toEqual([]);
  });
  it('busca por distância não manda lista de ids nem corta em 300', async () => {
    await buscar({ lat: '-15', lng: '-47', raio: '100' });
    expect(rpcs[0]).toEqual(['ads_no_raio', { p_lat: -15, p_lng: -47, p_raio_km: 100 }, { count: 'exact' }]);
  });
  it('palavra errada: mostra o resultado da certa e diz qual foi', async () => {
    total = b => (b.includes('trator') ? 7 : 0);
    expect(await buscar({ busca: 'tratro' })).toMatchObject({ total: 7, buscaCorrigida: 'trator', buscaAmpliada: false });
  });
  it('palavra certa sem anúncio não é trocada por outra', async () => {
    total = () => 0;
    expect((await buscar({ busca: 'trator' })).buscaCorrigida).toBeUndefined();
  });
});
