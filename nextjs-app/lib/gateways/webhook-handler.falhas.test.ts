import { describe, it, expect, vi, beforeEach } from 'vitest';

// 2026-12-25: um pagamento não pode se perder por falha passageira do banco,
// nem uma assinatura que nunca valeu pode derrubar o plano vigente do cliente.

type Linha = Record<string, any>;
const e = vi.hoisted(() => ({
  eventos: new Set<string>(),
  sub: {} as Linha,
  substituta: null as Linha | null,
  antigas: [] as Linha[], // assinaturas anteriores ainda cobrando
  falharUpdate: {} as Record<string, number>, // tabela -> quantas vezes falhar
  updates: [] as Array<{ tabela: string; dados: Linha }>,
  cancelados: [] as string[],
  falharLeitura: 0, // quantas consultas de assinatura substituta falham
}));

function banco() {
  return {
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    from(tabela: string) {
      let op = 'select', dados: any = null, ehSubstituta = false, soValidas = false, ehAntiga = false;
      const f: Linha = {};
      const resolver = () => {
        if (op === 'update') {
          if ((e.falharUpdate[tabela] || 0) > 0) { e.falharUpdate[tabela]--; return { data: null, error: { message: 'banco fora' } }; }
          e.updates.push({ tabela, dados });
          if (tabela === 'subscriptions') { const a = e.antigas.find(x => x.id === f.id); Object.assign(a || e.sub, dados); }
          return { data: [{ id: e.sub.id }], error: null };
        }
        if (op === 'delete') { (f.in || [f.id]).forEach((id: string) => e.eventos.delete(id)); return { data: null, error: null }; }
        if (tabela === 'subscriptions' && ehAntiga) return { data: e.antigas.filter(a => f.in.includes(a.status)), error: null };
        if (tabela === 'subscriptions' && ehSubstituta && e.falharLeitura > 0) { e.falharLeitura--; return { data: null, error: { message: 'banco fora' } }; }
        if (tabela === 'subscriptions' && ehSubstituta) return { data: e.substituta ? [e.substituta] : [], error: null };
        return { data: null, error: null };
      };
      const q: any = {
        select: () => q, neq: () => q, lt: (c: string) => { if (c === 'created_at') ehAntiga = true; return q; }, is: () => q, not: (c: string) => { if (c === 'current_period_end') soValidas = true; return q; }, or: () => q, order: () => q, limit: () => q,
        gt: () => { ehSubstituta = true; return q; },
        eq: (c: string, v: any) => { f[c] = v; return q; },
        in: (_c: string, v: any) => { f.in = v; return q; },
        update: (d: any) => { op = 'update'; dados = d; return q; },
        delete: () => { op = 'delete'; return q; },
        insert: async (d: any) => {
          if (tabela === 'webhook_events') { if (e.eventos.has(d.id)) return { error: { code: '23505', message: 'dup' } }; e.eventos.add(d.id); }
          return { error: null };
        },
        maybeSingle: async () => {
          if (tabela === 'webhook_events') return { data: e.eventos.has(f.id) ? { id: f.id } : null, error: null };
          if (tabela === 'subscriptions' && ehSubstituta && e.falharLeitura > 0) { e.falharLeitura--; return { data: null, error: { message: 'banco fora' } }; }
          if (tabela === 'subscriptions') return { data: ehSubstituta ? (soValidas && !e.substituta?.current_period_end ? null : e.substituta) : { ...e.sub }, error: null };
          return { data: null, error: null };
        },
        then: (ok: any, err: any) => Promise.resolve(resolver()).then(ok, err),
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => banco(), getSettings: async () => ({ pagarme_api_key: 'x', pagarme_webhook_secret: 'u:s' }) }));
vi.mock('@/lib/seguranca/ip-utils', () => ({ resolverIpConfiavel: () => null, ipParaRateLimit: (x: string) => x }));
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => true }));
vi.mock('./webhook-failure-log', () => ({ logWebhookFailure: vi.fn(async () => {}) }));
vi.mock('./promo-reajuste', () => ({ tentarReajustarPrimeiroCiclo: vi.fn() }));
vi.mock('./ad-quota-grace', () => ({ reavaliarCotaAnuncios: vi.fn(async () => {}) }));
vi.mock('@/lib/gateways', async (orig) => {
  const real = await orig<typeof import('@/lib/gateways')>();
  return { ...real, pagarmeAdapter: (k: string) => ({ ...real.pagarmeAdapter(k), cancelSubscription: async (id: string) => { e.cancelados.push(id); } }) };
});

import { processPaymentWebhook } from './webhook-handler';

const subscription = { id: 'sub_gw', customer: { id: 'c' }, metadata: { subscription_id: 'local' } };
const enviar = (id: string, type = 'invoice.paid') => processPaymentWebhook(new Request('http://localhost/x', {
  method: 'POST', headers: { authorization: 'Basic ' + Buffer.from('u:s').toString('base64') },
  body: JSON.stringify({ id, type, data: { id: type.startsWith('subscription') ? 'sub_gw' : 'in_1', subscription } }),
}), 'pagarme');
const tocou = (t: string) => e.updates.filter(u => u.tabela === t);

beforeEach(() => {
  e.eventos.clear(); e.updates.length = 0; e.cancelados.length = 0; e.falharUpdate = {}; e.falharLeitura = 0; e.substituta = null; e.antigas = [];
  e.sub = { id: 'local', user_id: 'u1', status: 'pending', plan: 'Produtor PRO', gateway: 'pagarme', gateway_subscription_id: 'sub_gw', billing_cycle: 'monthly', created_at: '2026-12-01T00:00:00Z', current_period_end: null, cancel_at_period_end: false };
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe('falha do banco não perde o pagamento', () => {
  it('ativação: UPDATE falha => 500 sem deixar marca; o reenvio do MESMO evento ativa', async () => {
    e.falharUpdate.subscriptions = 1;
    expect((await enviar('h1')).status).toBe(500);
    expect([...e.eventos]).toEqual([]);
    expect(tocou('user_secrets')).toEqual([]);
    expect((await enviar('h1')).status).toBe(200);
    expect(e.sub.status).toBe('active');
    expect(tocou('user_secrets')[0].dados.plan).toBe('pro');
  });

  it('pagamento de assinatura vencida: sem conseguir ler se foi trocada, pede reenvio em vez de adivinhar', async () => {
    Object.assign(e.sub, { status: 'expired', current_period_end: '2026-12-20T00:00:00Z' });
    e.falharLeitura = 1;
    expect((await enviar('l1')).status).toBe(500);
    expect([...e.eventos]).toEqual([]);
    expect(e.updates).toEqual([]);
    expect((await enviar('l1')).status).toBe(200);
    expect(e.sub.status).toBe('active');
  });

  it('cobrança recusada: sem conseguir ler se há outra assinatura paga, não tira o plano', async () => {
    Object.assign(e.sub, { status: 'active', current_period_end: '2026-12-20T00:00:00Z' });
    e.falharLeitura = 3; // esgota as novas tentativas
    expect((await enviar('l2', 'invoice.payment_failed')).status).toBe(200);
    expect(tocou('user_secrets')).toEqual([]);
  });

  it('renovação: UPDATE falha => 409 e a marca do PAGAMENTO também sai; o reenvio renova', async () => {
    Object.assign(e.sub, { status: 'active', current_period_end: '2027-01-01T00:00:00.000Z' });
    e.falharUpdate.subscriptions = 1;
    expect((await enviar('h2')).status).toBe(409);
    expect([...e.eventos]).toEqual([]);
    expect((await enviar('h2')).status).toBe(200);
    expect(e.sub.current_period_end.slice(0, 7)).toBe('2027-02');
  });

  it('renovação com plano não achado pelo nome (renomeado) não apaga o plano de quem pagou', async () => {
    Object.assign(e.sub, { status: 'active', current_period_end: '2027-01-01T00:00:00Z' });
    expect((await enviar('h_ren')).status).toBe(200);
    expect(tocou('user_secrets')[0].dados).toEqual({ plan: 'pro' });
  });

  it('liberação do plano tenta de novo na mesma requisição e NÃO desfaz as marcas (evita ciclo em dobro)', async () => {
    e.falharUpdate.user_secrets = 2;
    expect((await enviar('h3')).status).toBe(200);
    expect(tocou('user_secrets')[0].dados.plan).toBe('pro');
    expect(e.eventos.has('pagarme:pay:in_1')).toBe(true);
  });
});

describe('troca de plano confirmada só pelo aviso do gateway', () => {
  it('encerra a assinatura anterior que continuaria cobrando', async () => {
    e.antigas = [{ id: 'velha', status: 'active', gateway: 'pagarme', gateway_subscription_id: 'sub_velha' }];
    expect((await enviar('t1')).status).toBe(200);
    expect(e.cancelados).toContain('sub_velha');
    expect(e.antigas[0].status).toBe('cancelled');
    expect(e.sub.status).toBe('active');
  });
  it('sem anterior, não cancela nada', async () => {
    await enviar('t2');
    expect(e.cancelados).toEqual([]);
  });
});

describe('selo de verificado', () => {
  it('assinar libera o plano mas não mexe no selo nem na conferência de identidade', async () => {
    expect((await enviar('s1')).status).toBe(200);
    const perfil = tocou('profiles')[0].dados;
    expect(perfil.subscription_status).toBe('active');
    expect(perfil).not.toHaveProperty('verified');
    expect(perfil).not.toHaveProperty('kyc_status');
  });
});

describe('assinatura que nunca foi ativada não derruba o plano vigente', () => {
  it.each(['pending', 'expired'])('cobrança recusada com status %s', async (status) => {
    e.sub.status = status;
    expect((await enviar('h4', 'charge.payment_failed')).status).toBe(200);
    expect(tocou('user_secrets')).toEqual([]);
    expect(tocou('profiles')).toEqual([]);
  });

  it('assinatura que já valeu e venceu continua sendo rebaixada', async () => {
    Object.assign(e.sub, { status: 'past_due', current_period_end: '2026-01-01T00:00:00Z' });
    await enviar('h5', 'charge.payment_failed');
    expect(tocou('user_secrets')[0].dados.plan).toBe('free');
  });
});

describe('estorno e contestação', () => {
  const futuro = new Date(Date.now() + 20 * 86400000).toISOString();
  const estornar = (pagoEm?: string, type = 'charge.refunded') => processPaymentWebhook(new Request('http://localhost/x', {
    method: 'POST', headers: { authorization: 'Basic ' + Buffer.from('u:s').toString('base64') },
    body: JSON.stringify({ id: 'est1', type, data: { id: 'ch_1', paid_at: pagoEm, invoice: { id: 'in_1', subscription } } }),
  }), 'pagarme');
  beforeEach(() => { Object.assign(e.sub, { status: 'active', current_period_end: futuro }); });

  it.each(['charge.refunded', 'charge.chargedback'])('%s encerra o plano na hora e para a cobrança', async (tipo) => {
    expect((await estornar(new Date().toISOString(), tipo)).status).toBe(200);
    expect(e.sub).toMatchObject({ status: 'cancelled', cancel_at_period_end: false });
    expect(new Date(e.sub.current_period_end).getTime()).toBeLessThanOrEqual(Date.now());
    expect(tocou('user_secrets')[0].dados).toEqual({ plan: 'free', plan_id: null });
    expect(e.cancelados).toEqual(['sub_gw']);
  });

  it('já cancelada com acesso até o fim do período: o estorno também encerra', async () => {
    Object.assign(e.sub, { status: 'cancelled', cancel_at_period_end: true });
    await estornar(new Date().toISOString());
    expect(tocou('user_secrets')[0].dados.plan).toBe('free');
  });

  it('estorno de um mês antigo preserva o ciclo atual, que está pago', async () => {
    const r = await (await estornar(new Date(Date.now() - 60 * 86400000).toISOString())).json();
    expect(r.ignored).toBe('refund_of_past_cycle');
    expect(e.sub.status).toBe('active');
    expect(e.cancelados).toEqual([]);
  });

  it('não derruba o plano que veio de outra assinatura mais nova', async () => {
    e.substituta = { id: 'nova', current_period_end: futuro };
    await estornar(new Date().toISOString());
    expect(e.sub.status).toBe('cancelled');
    expect(tocou('user_secrets')).toEqual([]);
  });

  it('banco falha => 500 sem marca, e o reenvio encerra', async () => {
    e.falharUpdate.subscriptions = 1;
    expect((await estornar()).status).toBe(500);
    expect([...e.eventos]).toEqual([]);
    expect((await estornar()).status).toBe(200);
    expect(e.sub.status).toBe('cancelled');
  });
});

describe('pagamento de assinatura já substituída', () => {
  it('cancela a antiga no gateway quando a nova já está valendo (evita cobrança dupla)', async () => {
    e.sub.status = 'expired'; e.substituta = { id: 'nova', current_period_end: '2027-01-20T00:00:00Z' };
    expect((await (await enviar('h6')).json()).ignored).toBe('superseded_subscription');
    expect(e.cancelados).toEqual(['sub_gw']);
  });

  it('NÃO cancela se a nova ainda está pendente: esta pode ser a única paga', async () => {
    e.sub.status = 'expired'; e.substituta = { id: 'nova', current_period_end: null };
    await enviar('h7');
    expect(e.cancelados).toEqual([]);
  });
});

describe('fatura paga com atraso', () => {
  const venceu = (dias: number) => new Date(Date.now() - dias * 86400000);
  it('conta o ciclo a partir do vencimento, não do dia do pagamento', async () => {
    const fim = venceu(8);
    Object.assign(e.sub, { status: 'past_due', current_period_end: fim.toISOString() });
    expect((await enviar('atraso1')).status).toBe(200);
    const esperado = new Date(fim); esperado.setMonth(esperado.getMonth() + 1);
    expect([e.sub.status, e.sub.current_period_end]).toEqual(['active', esperado.toISOString()]);
  });

  it('paga depois de mais de um ciclo: vale a partir de hoje, nunca nasce vencida', async () => {
    Object.assign(e.sub, { status: 'past_due', current_period_end: venceu(70).toISOString() });
    expect((await enviar('atraso2')).status).toBe(200);
    expect(new Date(e.sub.current_period_end).getTime()).toBeGreaterThan(Date.now() + 27 * 86400000);
  });
});
