import { describe, it, expect, vi, beforeEach } from 'vitest';

// Cliente Supabase falso: cada consulta anota os filtros de local recebidos e
// responde conforme `responder`. Cobre a ESCADA (ordem, paralelismo, erro),
// não o SQL.
let consultas: string[] = [];
let emVoo = 0;
let maxEmVoo = 0;
let responder: (chave: string) => { count: number } | { erro: string };

function novaConsulta() {
  const vistos: string[] = [];
  const proxy: any = new Proxy({}, {
    get(_alvo, prop: string) {
      if (prop === 'then') {
        return (ok: any, falha: any) => {
          const texto = vistos.join(' ');
          const chave = texto.includes('CidadeX') ? 'cidade' : texto.includes('EstadoX') ? 'estado' : texto.includes('PaisX') ? 'pais' : 'tudo';
          consultas.push(chave);
          emVoo++; maxEmVoo = Math.max(maxEmVoo, emVoo);
          return new Promise((r) => setTimeout(r, 5)).then(() => {
            emVoo--;
            const r = responder(chave);
            return 'erro' in r ? { data: null, count: null, error: { message: r.erro } } : { data: [], count: r.count, error: null };
          }).then(ok, falha);
        };
      }
      return (...args: unknown[]) => { vistos.push(JSON.stringify(args)); return proxy; };
    },
  });
  return proxy;
}

vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ from: () => novaConsulta(), rpc: async () => ({ data: [], error: null }) }) }));
vi.mock('@/lib/monitoring', () => ({ logError: vi.fn() }));

import { getAdsListagemComFallbackGeografico } from './ads.service';
import { buildGeoFallbackMessage } from '@/lib/local/geo-cascade';

const params: any = { pais: 'PaisX', estado: 'EstadoX', cidade: 'CidadeX' };

describe('escada geográfica da listagem', () => {
  beforeEach(() => { consultas = []; emVoo = 0; maxEmVoo = 0; });

  it('cidade com anúncios: uma consulta só, sem aviso', async () => {
    responder = () => ({ count: 3 });
    const r = await getAdsListagemComFallbackGeografico(params, {});
    expect(consultas).toEqual(['cidade']);
    expect(r.total).toBe(3);
    expect(r.geoFallback).toBeNull();
  });

  it('cidade vazia: consulta o resto em paralelo e fica com o nível mais próximo', async () => {
    responder = (c) => ({ count: c === 'cidade' ? 0 : c === 'estado' ? 5 : 90 });
    const r = await getAdsListagemComFallbackGeografico(params, {});
    expect(consultas[0]).toBe('cidade');
    expect(maxEmVoo).toBeGreaterThan(1);
    expect(r.total).toBe(5);
    expect(r.geoFallback).toEqual({ level: 'state', fromLabel: 'CidadeX', toLabel: 'EstadoX' });
  });

  it('erro num nível que não seria usado não derruba a página', async () => {
    responder = (c) => (c === 'tudo' ? { erro: 'timeout' } : { count: c === 'cidade' ? 0 : 5 });
    const r = await getAdsListagemComFallbackGeografico(params, {});
    expect(r.total).toBe(5);
  });

  it('erro no nível que seria usado continua aparecendo', async () => {
    responder = (c) => (c === 'estado' ? { erro: 'timeout' } : { count: c === 'cidade' ? 0 : 5 });
    await expect(getAdsListagemComFallbackGeografico(params, {})).rejects.toThrow();
  });

  it('local detectado sozinho com poucos anúncios: amplia e explica', async () => {
    responder = (c) => ({ count: c === 'cidade' ? 2 : c === 'estado' ? 3 : 110 });
    const r = await getAdsListagemComFallbackGeografico({} as any, params);
    expect(r.total).toBe(110);
    expect(r.geoFallback).toEqual({ level: 'country', fromLabel: 'CidadeX', toLabel: 'PaisX', poucos: 2 });
    expect(buildGeoFallbackMessage(r.geoFallback!, 'pt')).toBe('Só 2 anúncios perto de CidadeX — exibindo resultados de PaisX');
  });

  it('local detectado com poucos e nada a ganhar ampliando: fica no que é perto', async () => {
    responder = () => ({ count: 2 });
    const r = await getAdsListagemComFallbackGeografico({} as any, params);
    expect(r.total).toBe(2);
    expect(r.geoFallback).toBeNull();
  });

  it('cidade escolhida pela pessoa com poucos anúncios: respeita a escolha', async () => {
    responder = (c) => ({ count: c === 'cidade' ? 2 : 110 });
    const r = await getAdsListagemComFallbackGeografico(params, {});
    expect(consultas).toEqual(['cidade']);
    expect(r.total).toBe(2);
  });

  it('falha ao ampliar não apaga o que já havia perto', async () => {
    responder = (c) => (c === 'cidade' ? { count: 2 } : { erro: 'timeout' });
    expect((await getAdsListagemComFallbackGeografico({} as any, params)).total).toBe(2);
  });

  it('tudo vazio: total 0 e sem aviso', async () => {
    responder = () => ({ count: 0 });
    const r = await getAdsListagemComFallbackGeografico(params, {});
    expect(r.total).toBe(0);
    expect(r.geoFallback).toBeNull();
  });
});
