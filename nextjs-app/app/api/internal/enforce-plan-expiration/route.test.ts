import { describe, it, expect, vi, beforeEach } from 'vitest';

let vencidos: { id: string }[] = [];
let chamados: string[] = [];
let emVoo = 0;
let maxEmVoo = 0;
let resultado: (id: string) => { error: { message: string } | null } = () => ({ error: null });
let poupar = new Set<string>();
let resgateFalha = false;

vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({}),
  createAdminClient: () => {
    const q: any = {};
    for (const m of ['select', 'not', 'lt', 'neq', 'order']) q[m] = () => q;
    q.limit = async () => ({ data: vencidos, error: null });
    return {
      from: () => q,
      rpc: async (_nome: string, { p_user_id }: { p_user_id: string }) => {
        chamados.push(p_user_id); emVoo++; maxEmVoo = Math.max(maxEmVoo, emVoo);
        await new Promise((r) => setTimeout(r, 2)); emVoo--;
        return resultado(p_user_id);
      },
    };
  },
}));
vi.mock('@/lib/gateways/resgate-renovacao', () => ({
  resgatarRenovacoes: async () => { if (resgateFalha) throw new Error('gateway fora'); return { resgatadas: 0, emDuvida: poupar.size, poupar }; },
}));
vi.mock('@/lib/gateways/reconciliar-plano', () => ({ reconciliarPlanos: async () => ({ corrigidos: 0, falhas: 0 }) }));
vi.mock('@/lib/gateways/encerrar-substituidas', () => ({ encerrarDuplicadas: async () => ({ clientes: 0, falhas: 0 }) }));
vi.mock('@/lib/anuncios/destaques', () => ({ recolherDestaques: async () => 0 }));

import { GET } from './route';
const rodar = (url = 'http://x/', auth = 'Bearer s') => GET(new Request(url, { headers: { authorization: auth } }));

describe('rotina de planos vencidos', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 's';
    vencidos = Array.from({ length: 12 }, (_, i) => ({ id: `u${i}` }));
    chamados = []; emVoo = 0; maxEmVoo = 0; poupar = new Set(); resgateFalha = false; resultado = () => ({ error: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('processa cada usuário uma única vez, no máximo 5 ao mesmo tempo', async () => {
    const r = await (await rodar()).json();
    expect([...chamados].sort()).toEqual(vencidos.map((v) => v.id).sort());
    expect(maxEmVoo).toBe(5);
    expect(r).toMatchObject({ candidatos: 12, processados: 12, falhas: 0 });
  });
  it('não rebaixa quem a conferência no gateway mandou poupar', async () => {
    poupar = new Set(['u3', 'u7']);
    const r = await (await rodar()).json();
    expect(chamados).not.toContain('u3');
    expect(chamados).not.toContain('u7');
    expect(r.processados).toBe(10);
  });
  it('falha de um usuário não interrompe os demais', async () => {
    resultado = (id) => ({ error: id === 'u2' ? { message: 'x' } : null });
    const res = await rodar();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ processados: 11, falhas: 1 });
  });
  it('todas falhando devolve 500', async () => {
    resultado = () => ({ error: { message: 'x' } });
    expect((await rodar()).status).toBe(500);
  });
  it('conferência no gateway falhou: ninguém é rebaixado', async () => {
    resgateFalha = true;
    expect((await rodar()).status).toBe(500);
    expect(chamados).toEqual([]);
  });
  it('modo de simulação só lista; segredo errado é recusado', async () => {
    expect(await (await rodar('http://x/?dry=1')).json()).toMatchObject({ dryRun: true, candidatos: 12 });
    expect((await rodar('http://x/', 'Bearer errado')).status).toBe(401);
    expect(chamados).toEqual([]);
  });
});
