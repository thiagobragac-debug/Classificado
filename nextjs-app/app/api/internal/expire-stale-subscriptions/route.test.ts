import { describe, it, expect, vi, beforeEach } from 'vitest';

const e = vi.hoisted(() => ({
  linhas: [] as any[],
  consulta: null as any,
  cancelados: [] as string[],
  aplicados: [] as any[],
  filtros: [] as string[],
}));

vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({ stripe_secret_key: 'k' }),
  createAdminClient: () => ({
    from: () => {
      let upd: any = null; const f: any = {};
      const q: any = {
        select: () => q, lt: () => q, gt: () => q, not: () => q, is: () => q,
        eq: (c: string, v: any) => { f[c] = v; return q; },
        update: (d: any) => { upd = d; return q; },
        insert: async () => ({ error: null }),
        then: (ok: any) => {
          const achadas = e.linhas.filter(l => Object.entries(f).every(([c, v]) => l[c] === v));
          const copia = achadas.map(l => ({ ...l }));
          if (upd) achadas.forEach(l => Object.assign(l, upd));
          return Promise.resolve({ data: copia, error: null }).then(ok);
        },
      };
      return q;
    },
  }),
}));
vi.mock('@/lib/gateways', async (orig) => ({
  ...(await orig<typeof import('@/lib/gateways')>()),
  stripeAdapter: () => ({
    consultarPagamento: async () => { if (e.consulta instanceof Error) throw e.consulta; return e.consulta; },
    cancelSubscription: async (id: string) => { e.cancelados.push(id); },
  }),
}));
vi.mock('@/lib/gateways/webhook-handler', () => ({
  aplicarEventoPagamento: async (a: any) => { e.aplicados.push(a.event); return Response.json({ handled: true }); },
}));

import { GET } from './route';
const rodar = async () => (await GET(new Request('http://x', { headers: { authorization: 'Bearer s' } }))).json();

beforeEach(() => {
  process.env.CRON_SECRET = 's';
  e.cancelados.length = 0; e.aplicados.length = 0;
  e.linhas = [{ id: 'a', status: 'pending', gateway: 'stripe', gateway_subscription_id: 'sub_a' }];
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe('rotina diária: assinatura pendente', () => {
  it.each(['pending', 'expired'])('PAGA (%s) é ativada e nunca cancelada', async (status) => {
    e.linhas[0].status = status;
    e.consulta = { situacao: 'pago', paymentId: 'in_1' };
    expect((await rodar()).results).toEqual([{ id: 'a', gatewayCancelled: false, ativada: true }]);
    expect(e.aplicados[0]).toMatchObject({ type: 'subscription.activated', paymentId: 'in_1', gatewaySubscriptionId: 'sub_a' });
    expect(e.cancelados).toEqual([]);
  });
  it.each([['resposta incerta', { situacao: 'desconhecido', motivo: 'x' }], ['gateway fora do ar', new Error('HTTP 503')]])('%s: não cancela nem expira', async (_n, consulta) => {
    e.consulta = consulta;
    await rodar();
    expect(e.cancelados).toEqual([]);
    expect(e.linhas[0].status).toBe('pending');
  });
  it('NÃO paga continua sendo expirada e cancelada no gateway', async () => {
    e.consulta = { situacao: 'nao_pago' };
    await rodar();
    expect(e.linhas[0].status).toBe('expired');
    expect(e.cancelados).toEqual(['sub_a']);
  });
});
