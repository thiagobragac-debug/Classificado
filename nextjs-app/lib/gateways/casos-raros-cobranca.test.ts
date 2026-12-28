import { describe, it, expect, vi, beforeEach } from 'vitest';

// 27/12/2026: cinco casos raros de cobrança e o destaque do assinante. O banco falso
// aplica os filtros de verdade: uma consulta errada faz o teste falhar.
type Linha = Record<string, any>;
const e = vi.hoisted(() => ({
  t: {} as Record<string, Linha[]>,
  rpc: [] as Array<{ nome: string; args: Linha }>,
  gateway: {} as Record<string, any>,
  consultas: [] as string[],
  cancelados: [] as string[],
  falhas: [] as string[],
}));

const data = (v: any) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).getTime() : v);
function banco(): any {
  return {
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    rpc: async (nome: string, args: Linha) => {
      e.rpc.push({ nome, args });
      if (nome === 'revert_coupon_usage') { const c = e.t.coupons.find(x => x.id === args.p_coupon_id)!; c.usage_count = Math.max(0, c.usage_count - 1); }
      return { data: null, error: null };
    },
    from(tabela: string) {
      const f: Array<(l: Linha) => boolean> = [];
      let op = 'select', dados: any, max = Infinity, ordem: [string, boolean] | null = null;
      const linhas = () => (e.t[tabela] ??= []);
      const rodar = () => {
        if (op === 'insert') {
          for (const d of [].concat(dados) as Linha[]) {
            if (d.id && linhas().some(l => l.id === d.id)) return { data: null, error: { code: '23505', message: 'dup' } };
            linhas().push({ created_at: new Date().toISOString(), ...d });
          }
          return { data: null, error: null };
        }
        let r = linhas().filter(l => f.every(x => x(l)));
        if (op === 'update') r.forEach(l => Object.assign(l, dados));
        if (op === 'delete') e.t[tabela] = linhas().filter(l => !r.includes(l));
        if (ordem) { const [c, asc] = ordem; r = [...r].sort((a, b) => (data(a[c]) - data(b[c])) * (asc ? 1 : -1)); }
        return { data: r.slice(0, max).map(l => ({ ...l })), error: null };
      };
      const q: any = {
        select: () => q,
        insert: (d: any) => { op = 'insert'; dados = d; return q; },
        update: (d: any) => { op = 'update'; dados = d; return q; },
        delete: () => { op = 'delete'; return q; },
        eq: (c: string, v: any) => { f.push(l => l[c] === v); return q; },
        neq: (c: string, v: any) => { f.push(l => l[c] !== v); return q; },
        in: (c: string, v: any[]) => { f.push(l => v.includes(l[c])); return q; },
        is: (c: string, v: any) => { f.push(l => (l[c] ?? null) === v); return q; },
        not: (c: string, _o: string, v: any) => { f.push(l => (l[c] ?? null) !== v); return q; },
        gt: (c: string, v: any) => { f.push(l => l[c] != null && data(l[c]) > data(v)); return q; },
        lt: (c: string, v: any) => { f.push(l => l[c] != null && data(l[c]) < data(v)); return q; },
        order: (c: string, o?: Linha) => { ordem = [c, o?.ascending !== false]; return q; },
        limit: (n: number) => { max = n; return q; },
        maybeSingle: async () => ({ data: rodar().data?.[0] ?? null, error: null }),
        single: async () => ({ data: rodar().data?.[0] ?? null, error: null }),
        then: (ok: any, err: any) => Promise.resolve(rodar()).then(ok, err),
      };
      return q;
    },
  };
}

vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => banco(), getSettings: async () => ({}) }));
vi.mock('./montar-adapter', () => ({
  montarAdapter: (_s: any, nome: string) => nome === 'semchave' ? null : ({
    name: nome,
    consultarPagamento: async (id: string) => { e.consultas.push(id); const r = e.gateway[id]; if (r instanceof Error) throw r; return r; },
    cancelSubscription: async (id: string) => { e.cancelados.push(id); },
  }),
}));
vi.mock('./webhook-failure-log', () => ({ logWebhookFailure: vi.fn(async (_s: any, _g: any, _t: any, motivo: string) => { e.falhas.push(motivo); }) }));
vi.mock('./ad-quota-grace', () => ({ reavaliarCotaAnuncios: vi.fn(async () => {}) }));

import { resolverComprasAnteriores } from './compra-anterior';
import { aplicarEventoPagamento } from './webhook-handler';
import { montarAdapter } from './montar-adapter';
import { reconciliarPlanos } from './reconciliar-plano';
import { devolverCupomDaCompra, devolverCuponsSemPagamento } from './cupom-devolucao';
import { isNativePlanSwitchEligible } from './index';
import { rebaixarSeVencido } from '@/lib/contas/plano-vencido';
import { recolherDestaques } from '@/lib/anuncios/destaques';
import { vencidaAindaCobravel } from '@/lib/contas/assinatura-vencida';

const H = 3600000, DIA = 24 * H;
const em = (ms: number) => new Date(Date.now() + ms).toISOString();
const compra = (x: Linha = {}): Linha => ({
  id: 's1', user_id: 'u1', plan: 'Produtor PRO', status: 'expired', gateway: 'pagarme', gateway_subscription_id: 'gw1',
  billing_cycle: 'monthly', price: 79, paid_price: null, created_at: em(-2 * H), updated_at: em(-H), current_period_end: null, cancel_at_period_end: false, ...x,
});
const sub = () => e.t.subscriptions[0];
const conta = () => e.t.user_secrets[0];
const db = () => banco();

beforeEach(() => {
  e.t = {
    subscriptions: [compra()],
    user_secrets: [{ id: 'u1', plan: 'free', plan_id: null }],
    profiles: [{ id: 'u1', plan_expires_at: null, subscription_status: null }],
    plans: [{ id: 'pg', name: 'Grátis', price: 0, is_active: true, sort_order: 1, highlight_count: 0 }, { id: 'pp', name: 'Produtor PRO', price: 79, is_active: true, sort_order: 2, highlight_count: 2 }],
    webhook_events: [], coupons: [{ id: 'c1', usage_count: 1 }], coupon_redemptions: [], ads: [],
  };
  e.rpc = []; e.gateway = {}; e.consultas = []; e.cancelados = []; e.falhas = [];
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe('compra paga cujo aviso se perdeu', () => {
  it('a nova tentativa libera o plano em vez de cobrar de novo', async () => {
    e.gateway.gw1 = { situacao: 'pago', paymentId: 'in_1' };
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toEqual({ resultado: 'ativada', plano: 'Produtor PRO' });
    expect(sub().status).toBe('active');
    expect(conta()).toMatchObject({ plan: 'pro', plan_id: 'pp' });
    expect(e.cancelados).toEqual([]);
  });
  it('sem resposta do gateway, pede para aguardar', async () => {
    e.gateway.gw1 = new Error('fora do ar');
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toEqual({ resultado: 'aguardar' });
    expect(e.cancelados).toEqual([]);
  });
  it('a dúvida não prende o cliente por mais de um dia', async () => {
    e.t.subscriptions = [compra({ created_at: em(-30 * H) })];
    e.gateway.gw1 = { situacao: 'desconhecido', motivo: 'x' };
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toBeNull();
    expect(e.cancelados).toEqual([]);
  });
  it('não paga: encerra a antiga no gateway, devolve o cupom e deixa seguir', async () => {
    e.t.subscriptions = [compra({ status: 'pending' })];
    e.t.coupon_redemptions = [{ coupon_id: 'c1', user_id: 'u1', subscription_id: 's1', created_at: em(-2 * H) }];
    e.gateway.gw1 = { situacao: 'nao_pago' };
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toBeNull();
    expect(e.cancelados).toEqual(['gw1']);
    expect(sub().status).toBe('expired');
    expect(e.t.coupons[0].usage_count).toBe(0);
  });
  it('recém-criada e ainda não paga não é cancelada', async () => {
    e.t.subscriptions = [compra({ status: 'pending', created_at: em(-5 * 60000) })];
    e.gateway.gw1 = { situacao: 'nao_pago' };
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toBeNull();
    expect(e.cancelados).toEqual([]);
  });
  it('não consulta compra de outro cliente, já ativada, antiga ou sem registro no gateway', async () => {
    e.t.subscriptions = [compra({ id: 'a', user_id: 'u2' }), compra({ id: 'b', current_period_end: em(DIA) }), compra({ id: 'c', created_at: em(-9 * DIA) }), compra({ id: 'd', gateway_subscription_id: null }), compra({ id: 'nova' })];
    expect(await resolverComprasAnteriores(db(), {}, 'u1', 'nova')).toBeNull();
    expect(e.consultas).toEqual([]);
  });
});

describe('servidor reiniciado no meio do aviso de pagamento', () => {
  const aplicar = async (x: Linha = {}) => (await aplicarEventoPagamento({
    supabase: db(), gateway: 'pagarme', adapter: montarAdapter({}, 'pagarme')!,
    event: { type: 'subscription.activated', eventId: 'ev1', paymentId: 'in_1', gatewaySubscriptionId: 'gw1', raw: null, ...x } as any,
  })).json();
  const marcas = (ms: number) => { e.t.webhook_events = ['pagarme:ev1', 'pagarme:pay:in_1'].map(id => ({ id, created_at: em(ms) })); };

  it('o reenvio ativa a compra que ficou pela metade, uma vez só', async () => {
    marcas(-10 * 60000);
    expect(await aplicar()).toMatchObject({ handled: true });
    expect(sub().status).toBe('active');
    expect(conta().plan).toBe('pro');
    const fim = sub().current_period_end;
    expect(await aplicar()).toMatchObject({ duplicate: true });
    expect(await aplicar({ eventId: 'ev2' })).toMatchObject({ ignored: 'payment_already_applied' });
    expect(sub().current_period_end).toBe(fim);
  });
  it('marca recente é de outro processo em andamento: não mexe', async () => {
    marcas(-20000);
    expect(await aplicar()).toMatchObject({ duplicate: true });
    expect(sub().status).toBe('expired');
  });
  it('renovação interrompida é retomada; renovação já aplicada não soma outro mês', async () => {
    e.t.subscriptions = [compra({ status: 'active', current_period_end: em(-2 * H), updated_at: em(-30 * DIA) })];
    marcas(-H);
    expect(await aplicar()).not.toHaveProperty('duplicate');
    const fim = new Date(sub().current_period_end).getTime();
    expect(fim).toBeGreaterThan(Date.now() + 25 * DIA);
    marcas(-H); // a marca volta a ser velha, com o período já à frente
    expect(await aplicar()).toMatchObject({ duplicate: true });
    expect(await aplicar({ eventId: '' })).toMatchObject({ ignored: 'payment_already_applied' });
    expect(new Date(sub().current_period_end).getTime()).toBe(fim);
  });
  it('pagamento com muito atraso, já aplicado, não soma outro mês', async () => {
    // Venceu há 40 dias, pago há 1 h: o novo fim continua no passado.
    e.t.subscriptions = [compra({ status: 'active', current_period_end: em(-10 * DIA), updated_at: em(-H) })];
    marcas(-H);
    expect(await aplicar()).toMatchObject({ duplicate: true });
  });
  it('estornada não volta por uma marca antiga', async () => {
    e.t.subscriptions = [compra({ status: 'cancelled' })];
    marcas(-H);
    expect(await aplicar()).toMatchObject({ duplicate: true });
    expect(sub().status).toBe('cancelled');
  });
});

describe('assinatura em dia sem o plano liberado', () => {
  const ativa = (x: Linha = {}) => compra({ status: 'active', current_period_end: em(20 * DIA), updated_at: em(-2 * H), ...x });
  it('libera o plano e registra o alerta', async () => {
    e.t.subscriptions = [ativa()];
    expect(await reconciliarPlanos(db())).toEqual({ corrigidos: 1, falhas: 0 });
    expect(conta()).toMatchObject({ plan: 'pro', plan_id: 'pp' });
    expect(e.t.profiles[0].plan_expires_at).toBe(sub().current_period_end);
    expect(e.falhas).toEqual(['entitlement_restored_by_reconciliation']);
    expect(await reconciliarPlanos(db())).toEqual({ corrigidos: 0, falhas: 0 });
  });
  it('não rebaixa, não mexe em quem está em dia nem em mudança recente', async () => {
    e.t.user_secrets[0].plan = 'premium';
    e.t.subscriptions = [ativa()];
    e.t.profiles[0].plan_expires_at = sub().current_period_end;
    expect((await reconciliarPlanos(db())).corrigidos).toBe(0);
    e.t.user_secrets[0].plan = 'free';
    e.t.subscriptions = [ativa({ updated_at: em(-60000) })];
    expect((await reconciliarPlanos(db())).corrigidos).toBe(0);
    e.t.subscriptions = [ativa({ status: 'cancelled' })];
    expect((await reconciliarPlanos(db())).corrigidos).toBe(0);
  });
});

describe('abrir o painel logo depois do vencimento', () => {
  const abrir = async (vence: number, status = 'active') => {
    e.rpc = []; e.t.profiles = [{ id: 'u1', plan_expires_at: em(vence), subscription_status: status }];
    await rebaixarSeVencido(db(), 'u1');
    return e.rpc.length;
  };
  it('espera a renovação por 24 h; quem cancelou cai na hora', async () => {
    e.t.subscriptions = [compra({ status: 'active', current_period_end: em(-H) })];
    expect(await abrir(H)).toBe(0);
    expect(await abrir(-H)).toBe(0);
    expect(await abrir(-H, 'cancelled')).toBe(1);
    expect(await abrir(-25 * H)).toBe(1);
  });
  it('não rebaixa quem já renovou e ficou com a data velha no perfil', async () => {
    e.t.subscriptions = [compra({ status: 'active', current_period_end: em(29 * DIA) })];
    expect(await abrir(-25 * H)).toBe(0);
  });
  it('a vencida continua podendo ser cancelada', () => {
    const v = compra({ current_period_end: em(-2 * DIA) }) as any;
    expect(vencidaAindaCobravel(v)).toBe(true);
    expect(vencidaAindaCobravel({ ...v, cancel_at_period_end: true })).toBe(false);
    expect(vencidaAindaCobravel({ ...v, gateway_subscription_id: null })).toBe(false);
    expect(vencidaAindaCobravel({ ...v, current_period_end: em(-40 * DIA) })).toBe(false);
  });
});

describe('troca de plano quando o ciclo foi pago por outro valor (Stripe)', () => {
  const troca = (preco: number, pago: number | null, novo: number) => isNativePlanSwitchEligible({
    existingSubGateway: 'stripe', existingSubGatewayId: 'x', existingSubPrice: preco, existingSubPaidPrice: pago, existingSubCurrency: 'BRL',
    targetGatewayName: 'stripe', targetCurrency: 'BRL', finalPrice: novo,
  });
  it('subir depois da promoção, ou voltar ao plano de onde desceu, não usa a conta da Stripe', () => {
    expect(troca(79, 39.5, 199)).toBe(false);
    expect(troca(79, 199, 199)).toBe(false);
  });
  it('subida comum e descida seguem no lugar', () => {
    expect(troca(79, 79, 199)).toBe(true);
    expect(troca(79, null, 199)).toBe(true);
    expect(troca(199, 99.5, 79)).toBe(true);
  });
});

describe('vaga do cupom presa a compra não paga', () => {
  const uso = (x: Linha = {}) => ({ coupon_id: 'c1', user_id: 'u1', subscription_id: 's1', created_at: em(-2 * DIA), ...x });
  it('duas devoluções ao mesmo tempo descontam uma vez', async () => {
    e.t.coupons[0].usage_count = 5; e.t.coupon_redemptions = [uso()];
    const r = await Promise.all([devolverCupomDaCompra(db(), 's1'), devolverCupomDaCompra(db(), 's1')]);
    expect(r[0] + r[1]).toBe(1);
    expect(e.t.coupons[0].usage_count).toBe(4);
  });
  it('a rotina devolve só o que morreu sem pagamento', async () => {
    e.t.coupons[0].usage_count = 5;
    e.t.subscriptions = [compra({ id: 'morta', gateway_subscription_id: null }), compra({ id: 'valeu', gateway_subscription_id: null, current_period_end: em(-DIA) }), compra({ id: 'aconferir' }), compra({ id: 'andando', status: 'pending', gateway_subscription_id: null })];
    e.t.coupon_redemptions = ['morta', 'valeu', 'aconferir', 'andando'].map(id => uso({ subscription_id: id }));
    expect(await devolverCuponsSemPagamento(db())).toBe(1);
    expect(e.t.coupon_redemptions.map(r => r.subscription_id)).toEqual(['valeu', 'aconferir', 'andando']);
  });
});

describe('destaques depois que o plano cai', () => {
  it('recolhe o excedente de quem já assinou e não toca nos demais', async () => {
    e.t.ads = [1, 2, 3].map(n => ({ id: `a${n}`, user_id: 'u1', featured: true, created_at: em(-n * DIA) }));
    e.t.ads.push({ id: 'demo', user_id: 'u9', featured: true, created_at: em(-DIA) });
    e.t.user_secrets.push({ id: 'u9', plan: 'free', plan_id: null });
    e.t.subscriptions = [compra({ current_period_end: em(-3 * DIA) })];
    e.t.user_secrets[0].plan_id = 'pp';
    expect(await recolherDestaques(db())).toBe(1);
    expect(e.t.ads.filter(a => a.featured).map(a => a.id)).toEqual(['a1', 'a2', 'demo']);
    e.t.user_secrets[0].plan_id = null;
    expect(await recolherDestaques(db())).toBe(2);
    expect(e.t.ads.filter(a => a.featured).map(a => a.id)).toEqual(['demo']);
  });
});
