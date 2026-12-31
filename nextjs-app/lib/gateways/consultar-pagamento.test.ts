import { describe, it, expect, vi, afterEach } from 'vitest';
import crypto from 'crypto';
import { stripeAdapter } from './stripe';
import { asaasAdapter } from './asaas';
import { pagarmeAdapter } from './pagarme';
import { mercadoPagoAdapter } from './mercadopago';

// 2026-12-25: a rotina diária só pode cancelar quando o gateway AFIRMA que não
// houve pagamento. E os estornos precisam chegar ao handler como tal.
afterEach(() => vi.unstubAllGlobals());

function responder(rotas: Array<[string, number, any]>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const r = rotas.find(([trecho]) => String(url).includes(trecho));
    if (!r) throw new Error('chamada inesperada: ' + url);
    return { ok: r[1] < 400, status: r[1], json: async () => r[2], text: async () => '' };
  }));
}

describe('consultarPagamento', () => {
  it('Stripe', async () => {
    const a = stripeAdapter('k');
    responder([['subscriptions/s', 200, { status: 'active', latest_invoice: { id: 'in_1', status: 'paid' } }]]);
    expect(await a.consultarPagamento('s')).toEqual({ situacao: 'pago', paymentId: 'in_1' });
    responder([['subscriptions/s', 200, { status: 'canceled', latest_invoice: { id: 'in_1', status: 'paid' } }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('nao_pago');
    responder([['subscriptions/s', 200, { status: 'active', latest_invoice: { id: 'in_1', status: 'open' } }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('desconhecido');
  });

  it('Asaas', async () => {
    const a = asaasAdapter('k', 'sandbox');
    const sub: [string, number, any] = ['/subscriptions/s', 200, { status: 'ACTIVE' }];
    responder([sub, ['/payments?', 200, { data: [{ id: 'p0', subscription: 's', status: 'PENDING' }, { id: 'p1', subscription: 's', status: 'CONFIRMED' }] }]]);
    expect(await a.consultarPagamento('s')).toEqual({ situacao: 'pago', paymentId: 'p1' });
    responder([sub, ['/payments?', 200, { data: [{ id: 'p0', subscription: 's', status: 'PENDING' }] }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('nao_pago');
    responder([sub, ['/payments?', 200, { data: [{ id: 'p0', subscription: 's', status: 'AWAITING_RISK_ANALYSIS' }] }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('desconhecido');
  });

  it('Pagar.me: nunca aceita a fatura paga de OUTRA assinatura', async () => {
    const a = pagarmeAdapter('k');
    const sub: [string, number, any] = ['/subscriptions/s', 200, { status: 'active' }];
    responder([sub, ['/invoices?', 200, { data: [{ id: 'i1', status: 'paid', subscription: { id: 's' } }] }]]);
    expect(await a.consultarPagamento('s')).toEqual({ situacao: 'pago', paymentId: 'i1' });
    responder([sub, ['/invoices?', 200, { data: [{ id: 'i9', status: 'paid', subscription: { id: 'outra' } }] }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('desconhecido');
  });

  it('Mercado Pago', async () => {
    const a = mercadoPagoAdapter('k');
    responder([['/preapproval/s', 200, { status: 'authorized' }], ['authorized_payments', 200, { results: [{ preapproval_id: 's', payment: { id: 77, status: 'approved' } }] }]]);
    expect(await a.consultarPagamento('s')).toEqual({ situacao: 'pago', paymentId: '77' });
    responder([['/preapproval/s', 200, { status: 'authorized' }], ['authorized_payments', 200, { results: [] }]]);
    expect((await a.consultarPagamento('s')).situacao).toBe('desconhecido');
  });

  it.each([['Stripe', stripeAdapter('k')], ['Asaas', asaasAdapter('k', 'sandbox')], ['Pagar.me', pagarmeAdapter('k')], ['Mercado Pago', mercadoPagoAdapter('k')]])(
    '%s: credencial recusada ou fora do ar lança (nunca vira "não pago")', async (_n, a) => {
      responder([['', 401, {}]]); await expect(a.consultarPagamento('s')).rejects.toThrow();
      responder([['', 503, {}]]); await expect(a.consultarPagamento('s')).rejects.toThrow();
      responder([['', 404, {}]]); expect((await a.consultarPagamento('s')).situacao).toBe('nao_pago');
    });
});

describe('estorno na Stripe', () => {
  const enviar = (evento: any) => {
    const body = JSON.stringify(evento), t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac('sha256', 'seg').update(t + '.' + body).digest('hex');
    return stripeAdapter('k').validateWebhook(body, { 'stripe-signature': `t=${t},v1=${v1}` }, 'seg');
  };
  const fatura = (billing_reason: string) => responder([
    ['invoice_payments?', 200, { data: [{ invoice: 'in_1' }] }],
    ['invoices/in_1', 200, { id: 'in_1', billing_reason, created: 1700000000, status_transitions: { paid_at: 1700000100 }, parent: { subscription_details: { subscription: 'sub_1', metadata: { subscription_id: 'local' } } } }],
  ]);
  const cobranca = { payment_intent: 'pi_1', refunded: true };

  it('estorno total acha a assinatura pela fatura', async () => {
    fatura('subscription_cycle');
    expect(await enviar({ id: 'e', type: 'charge.refunded', data: { object: cobranca } }))
      .toMatchObject({ type: 'payment.refunded', gatewaySubscriptionId: 'sub_1', externalReference: 'local', paidAt: '2023-11-14T22:15:00.000Z' });
  });
  it('contestação aberta encerra; consulta prévia (warning) não', async () => {
    fatura('subscription_cycle');
    expect((await enviar({ id: 'e', type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_1', status: 'needs_response' } } })).type).toBe('payment.refunded');
    expect((await enviar({ id: 'e', type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_1', status: 'warning_needs_response' } } })).type).toBe('unknown');
  });
  it('estorno parcial e estorno da diferença de troca de plano não encerram', async () => {
    fatura('subscription_update');
    expect((await enviar({ id: 'e', type: 'charge.refunded', data: { object: cobranca } })).type).toBe('difference.refunded');
    expect((await enviar({ id: 'e', type: 'charge.refunded', data: { object: { ...cobranca, refunded: false } } })).type).toBe('unknown');
  });
  it('Stripe fora do ar durante a consulta: lança para o evento ser reenviado', async () => {
    responder([['invoice_payments?', 500, {}]]);
    await expect(enviar({ id: 'e', type: 'charge.refunded', data: { object: cobranca } })).rejects.toThrow(/falha ao ler/);
  });
});

describe('consultarPagamento: data de cada pagamento', () => {
  it('Stripe: data da fatura do ciclo; fatura de troca de plano fica sem data', async () => {
    const f = { id: 'in_2', status: 'paid', billing_reason: 'subscription_cycle', status_transitions: { paid_at: 1700000000 } };
    responder([['subscriptions/s', 200, { status: 'active', latest_invoice: f }]]);
    expect(await stripeAdapter('k').consultarPagamento('s')).toMatchObject({ pagamentos: [{ id: 'in_2', em: '2023-11-14T22:13:20.000Z' }] });
    responder([['subscriptions/s', 200, { status: 'active', latest_invoice: { ...f, billing_reason: 'subscription_update' } }]]);
    expect(await stripeAdapter('k').consultarPagamento('s')).toEqual({ situacao: 'pago', paymentId: 'in_2' });
  });
  it('Pagar.me: usa a data da cobrança e só as faturas pagas', async () => {
    responder([['/subscriptions/s', 200, { status: 'active' }], ['/invoices?', 200, { data: [
      { id: 'i2', status: 'paid', subscription: { id: 's' }, charge: { paid_at: '2026-12-25T10:00:00Z' } },
      { id: 'i3', status: 'pending', subscription: { id: 's' }, charge: {} }] }]]);
    expect(await pagarmeAdapter('k').consultarPagamento('s')).toMatchObject({ pagamentos: [{ id: 'i2', em: '2026-12-25T10:00:00Z' }] });
  });
});
