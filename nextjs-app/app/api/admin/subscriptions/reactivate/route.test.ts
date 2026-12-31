import { describe, it, expect, vi, beforeEach } from 'vitest';

const e = vi.hoisted(() => ({ sub: null as any, consulta: null as any, gravados: [] as any[], auditoria: 0, admin: true }));
// A trava tem teste próprio (lib/gateways/trava-de-cobranca.test.ts).
vi.mock('@/lib/gateways/trava-de-cobranca', () => ({ travarCobranca: async () => async () => {} }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: { id: 'adm' } } }), getClaims: async () => ({ data: { claims: { aal: 'aal2' } } }) },
  from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { is_admin: e.admin } }) }) }) }),
}) }));
vi.mock('@/lib/supabase-admin', () => ({
  getSettings: async () => ({ stripe_secret_key: 'k' }),
  createAdminClient: () => ({ from: (t: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: e.sub, error: null }) }) }),
    update: (d: any) => ({ eq: async () => { e.gravados.push([t, d]); return { error: null }; } }),
  }) }),
}));
vi.mock('@/lib/seguranca/csrf-origin', () => ({ isForbiddenOrigin: () => false }));
vi.mock('@/lib/seguranca/admin-audit', () => ({ logAdminAction: async () => { e.auditoria++; } }));
vi.mock('@/lib/gateways/resgate-renovacao', () => ({
  montarAdapter: (s: any, g: string) => g === 'stripe' ? { consultarPagamento: async () => { if (e.consulta instanceof Error) throw e.consulta; return e.consulta; } } : null,
}));

import { POST } from './route';
const chamar = async () => {
  const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ subscriptionId: 's' }) }));
  return { status: r.status, corpo: await r.json() };
};

beforeEach(() => {
  e.gravados.length = 0; e.auditoria = 0; e.admin = true;
  e.sub = { id: 's', user_id: 'u', status: 'cancelled', gateway: 'stripe', gateway_subscription_id: 'sub_1', current_period_end: new Date(Date.now() + 9e8).toISOString() };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('Reativar assinatura (admin)', () => {
  it('cobrança viva no gateway: reativa', async () => {
    e.consulta = { situacao: 'pago', paymentId: 'p' };
    expect((await chamar()).status).toBe(200);
    expect(e.gravados.map(g => g[0])).toEqual(['subscriptions', 'profiles']);
    expect(e.auditoria).toBe(1);
  });

  it.each<[string, () => void, number]>([
    ['cobrança encerrada', () => { e.consulta = { situacao: 'nao_pago' }; }, 409],
    ['sem cobrança vinculada', () => { e.sub.gateway_subscription_id = null; }, 409],
    ['período já terminou', () => { e.sub.current_period_end = '2020-01-01T00:00:00Z'; }, 409],
    ['gateway fora do ar', () => { e.consulta = new Error('HTTP 500'); }, 502],
    ['situação indefinida', () => { e.consulta = { situacao: 'desconhecido', motivo: 'x' }; }, 502],
    ['gateway sem credencial', () => { e.sub.gateway = 'asaas'; }, 502],
    ['quem não é admin', () => { e.admin = false; }, 403],
  ])('%s: recusa e não grava nada', async (_n, preparar, status) => {
    preparar();
    const r = await chamar();
    expect(r.status).toBe(status);
    expect(r.corpo.error).toBeTruthy();
    expect(e.gravados).toEqual([]);
  });
});
