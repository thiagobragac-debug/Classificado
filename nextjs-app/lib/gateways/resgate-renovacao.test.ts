import { describe, it, expect, vi, beforeEach } from 'vitest';

const e = vi.hoisted(() => ({
  linhas: [] as any[], consulta: null as any, aplicados: [] as any[], falhas: [] as string[],
  resposta: { status: 200, corpo: { handled: true } as any }, erroBanco: null as any, filtros: {} as Record<string, any>,
  encerrada: false, gravados: [] as any[],
}));
vi.mock('@/lib/gateways', () => ({
  stripeAdapter: () => ({ consultarCobranca: async () => ({ encerrada: e.encerrada, atraso: null }), consultarPagamento: async () => { if (e.consulta instanceof Error) throw e.consulta; return e.consulta; } }),
  mercadoPagoAdapter: vi.fn(), pagarmeAdapter: vi.fn(), asaasAdapter: vi.fn(),
}));
vi.mock('@/lib/gateways/webhook-handler', () => ({
  aplicarEventoPagamento: async (a: any) => { e.aplicados.push(a.event); return Response.json(e.resposta.corpo, { status: e.resposta.status }); },
}));
vi.mock('@/lib/gateways/webhook-failure-log', () => ({ logWebhookFailure: async (_s: any, _g: any, _t: any, motivo: string) => { e.falhas.push(motivo); } }));

import { resgatarRenovacoes } from './resgate-renovacao';

const DIA = 86400000;
const ha = (dias: number) => new Date(Date.now() - dias * DIA).toISOString();
const banco: any = { from: () => {
  const q: any = {
    select: () => q, not: () => q, order: () => q, eq: () => q,
    update: (d: any) => { e.gravados.push(d); return q; },
    in: (c: string, v: any) => { e.filtros[c] = v; return q; },
    lt: (c: string, v: any) => { e.filtros['lt_' + c] = v; return q; },
    gt: (c: string, v: any) => { e.filtros['gt_' + c] = v; return q; },
    limit: async () => ({ data: e.linhas, error: e.erroBanco }),
  };
  return q;
} };
const rodar = (s: any = { stripe_secret_key: 'k' }) => resgatarRenovacoes(banco, s);
const linha = (fim: string) => ({ id: 'a', user_id: 'u', gateway: 'stripe', gateway_subscription_id: 'sub_a', current_period_end: fim });

beforeEach(() => {
  e.linhas = [linha(ha(1.5))]; e.aplicados.length = 0; e.falhas.length = 0; e.erroBanco = null; e.encerrada = false; e.gravados.length = 0;
  e.resposta = { status: 200, corpo: { handled: true } };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('renovação paga cujo aviso não chegou', () => {
  it('é aplicada com o pagamento deste ciclo, e o usuário não fica em dúvida', async () => {
    e.consulta = { situacao: 'pago', paymentId: 'velho', pagamentos: [{ id: 'velho', em: ha(32) }, { id: 'novo', em: ha(1.4) }] };
    expect(await rodar()).toEqual({ resgatadas: 1, emDuvida: 0, poupar: new Set() });
    expect(e.aplicados).toEqual([expect.objectContaining({ type: 'subscription.activated', paymentId: 'novo', gatewaySubscriptionId: 'sub_a' })]);
    expect(e.falhas).toEqual(['renewed_by_reconciliation']);
  });

  it.each([
    ['só há pagamento do ciclo anterior', { situacao: 'pago', paymentId: 'velho', pagamentos: [{ id: 'velho', em: ha(32) }] }],
    ['o gateway afirma que não foi paga', { situacao: 'nao_pago' }],
  ])('%s: não renova e deixa rebaixar', async (_n, consulta) => {
    e.consulta = consulta;
    expect(await rodar()).toEqual({ resgatadas: 0, emDuvida: 0, poupar: new Set() });
    expect(e.aplicados).toEqual([]);
  });

  it('pagamento já aplicado antes não conta como resgate', async () => {
    e.consulta = { situacao: 'pago', paymentId: 'p', pagamentos: [{ id: 'p', em: ha(1) }] };
    e.resposta.corpo = { handled: true, ignored: 'payment_already_applied' };
    expect(await rodar()).toEqual({ resgatadas: 0, emDuvida: 0, poupar: new Set() });
  });

  it.each([
    ['gateway fora do ar', new Error('HTTP 500')],
    ['situação indefinida', { situacao: 'desconhecido', motivo: 'x' }],
    ['pago sem data confiável', { situacao: 'pago', paymentId: 'p' }],
  ])('%s: não renova, mas poupa o cliente por enquanto', async (_n, consulta) => {
    e.consulta = consulta;
    const r = await rodar();
    expect([r.resgatadas, r.emDuvida, [...r.poupar]]).toEqual([0, 1, ['u']]);
    expect(e.aplicados).toEqual([]);
  });

  it('falha ao aplicar também poupa', async () => {
    e.consulta = { situacao: 'pago', paymentId: 'p', pagamentos: [{ id: 'p', em: ha(1) }] };
    e.resposta.status = 500;
    expect([...(await rodar()).poupar]).toEqual(['u']);
  });

  it('a dúvida tem limite: depois de 4 dias deixa de segurar o plano', async () => {
    e.linhas = [linha(ha(5))]; e.consulta = new Error('fora');
    const r = await rodar();
    expect([r.emDuvida, r.poupar.size]).toEqual([1, 0]);
  });

  it('sem credencial do gateway conta como dúvida', async () => {
    expect([...(await rodar({})).poupar]).toEqual(['u']);
  });

  it('nunca olha assinatura cancelada nem estornada', async () => {
    e.consulta = { situacao: 'nao_pago' };
    await rodar();
    expect(e.filtros.status).toEqual(['active', 'past_due', 'expired']);
  });

  it('erro de banco sobe, para a rotina não rebaixar ninguém', async () => {
    e.erroBanco = { message: 'fora' };
    await expect(rodar()).rejects.toThrow('fora');
  });
});

describe('operadora encerrou a assinatura em atraso e o aviso se perdeu', () => {
  it.each([
    ['em atraso e encerrada lá: fecha aqui', 'past_due', true, 1],
    ['em atraso, mas ainda viva lá: não mexe', 'past_due', false, 0],
    ['ativa: não mexe', 'active', true, 0],
  ])('%s', async (_n, status, encerrada, vezes) => {
    e.linhas = [{ ...linha(ha(2)), status }]; e.consulta = { situacao: 'nao_pago' }; e.encerrada = encerrada;
    await rodar();
    expect(e.gravados).toHaveLength(vezes);
    if (vezes) expect(e.gravados[0]).toMatchObject({ status: 'expired', cancel_at_period_end: true });
  });

  it('em atraso, mas com pagamento novo: renova e não fecha', async () => {
    e.linhas = [{ ...linha(ha(2)), status: 'past_due' }]; e.encerrada = true;
    e.consulta = { situacao: 'pago', paymentId: 'n', pagamentos: [{ id: 'n', em: ha(1) }] };
    expect((await rodar()).resgatadas).toBe(1);
    expect(e.gravados).toEqual([]);
  });
});
