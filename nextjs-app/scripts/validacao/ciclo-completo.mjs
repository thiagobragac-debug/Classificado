// Ciclo de vida completo da assinatura (Pagar.me e Stripe) contra STAGING + contas de teste dos gateways:
// compra, renovação, falha, troca de plano e de ciclo, cancelamento, expiração, estorno e pagamento sem aviso.
// Uso: ENV_FILE=.env.staging.local APP_URL=http://localhost:3022 node scripts/validacao/ciclo-completo.mjs
// Dados 100% descartáveis, limpeza garantida em finally. Nenhuma chamada a produção.
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';

const ENV_FILE = process.env.ENV_FILE;
const env = Object.fromEntries(readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).filter(l => /^[A-Z0-9_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
const U = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SVC = env.SUPABASE_SERVICE_ROLE_KEY, CRON = env.CRON_SECRET_STAGING;
if (!U || !U.includes('aksbtlhjabffmmnancms')) { console.error('ABORTADO: URL não é a do staging.'); process.exit(2); }
const APP = process.env.APP_URL || 'http://localhost:3000';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rnd = () => crypto.randomBytes(4).toString('hex');
const RUN = 'ciclo' + rnd();

// -------------------------------------------------------------- helpers REST
async function sb(path, { method = 'GET', body, prefer } = {}) {
  const r = await fetch(`${U}/rest/v1/${path}`, { method, headers: { apikey: SVC, authorization: `Bearer ${SVC}`, 'content-type': 'application/json', ...(prefer ? { prefer } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, json: j };
}
const settingsRows = (await sb('platform_settings?select=key,value')).json;
const S = Object.fromEntries(settingsRows.map(r => [r.key, r.value]));
if (!String(S.stripe_secret_key).startsWith('sk_test_') || !String(S.pagarme_api_key).startsWith('sk_test_')) { console.error('ABORTADO: chave de gateway não é de teste.'); process.exit(2); }
const PG_AUTH = 'Basic ' + Buffer.from(S.pagarme_api_key + ':').toString('base64');
async function pg(path, { method = 'GET', body } = {}) {
  const r = await fetch('https://api.pagar.me/core/v5' + path, { method, headers: { authorization: PG_AUTH, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, json: j };
}
async function app(path, { method = 'GET', token, body, headers = {} } = {}) {
  const r = await fetch(APP + path, { method, headers: { 'content-type': 'application/json', origin: APP, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); }
  return { status: r.status, json: j };
}

// -------------------------------------------------------------- coleta de resultados
const R = [];
const eq = (e, a) => (typeof e === 'number' && typeof a === 'number') ? Math.abs(e - a) < 0.005 : JSON.stringify(e) === JSON.stringify(a);
function check(id, desc, exp, act, ok = eq) {
  const pass = ok(exp, act); R.push({ id, desc, exp, act, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${desc}  | esperado=${JSON.stringify(exp)}  obtido=${JSON.stringify(act)}`);
}
function note(id, desc, info) { R.push({ id, desc, info, pass: null }); console.log(`NOTE  ${id}  ${desc}  | ${typeof info === 'string' ? info : JSON.stringify(info)}`); }

// -------------------------------------------------------------- rastreio para limpeza
const T = { users: [], pgSubs: new Set(), coupons: [], planSnap: {}, flagOriginal: S.promo_primeiro_ciclo_ativo };

// Um CPF por pessoa: a promoção e a regra de desistências repetidas comparam o documento.
function cpfNovo() {
  const n = [...crypto.randomBytes(9)].map(x => x % 10); n[0] = 1 + n[0] % 8;
  for (const t of [10, 11]) { const d = n.reduce((a, x, i) => a + x * (t - i), 0) * 10 % 11; n.push(d === 10 ? 0 : d); }
  return n.join('');
}
async function newUser(tag, country = 'BR') {
  const email = `${RUN}-${tag}@teste.tauzeclass.invalid`, password = 'Tz!' + crypto.randomBytes(9).toString('base64url');
  const r = await fetch(`${U}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: SVC, authorization: `Bearer ${SVC}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: 'Suite ' + tag } }) });
  const j = await r.json(); if (!j.id) throw new Error('falha criando usuário: ' + JSON.stringify(j).slice(0, 200));
  T.users.push(j.id);
  for (let i = 0; i < 10; i++) { const p = await sb(`profiles?id=eq.${j.id}&select=id`); if (p.json?.length) break; await sleep(300); }
  await sb(`profiles?id=eq.${j.id}`, { method: 'PATCH', body: { country, name: 'Suite ' + tag } });
  const tk = await fetch(`${U}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ email, password, gotrue_meta_security: { captcha_token: 'XXXX.DUMMY.TOKEN.XXXX' } }) });
  const tj = await tk.json(); if (!tj.access_token) throw new Error('falha no token: ' + JSON.stringify(tj).slice(0, 200));
  return { id: j.id, email, doc: cpfNovo(), token: tj.access_token, cookie: 'sb-' + new URL(U).hostname.split('.')[0] + '-auth-token=base64-' + Buffer.from(JSON.stringify(tj)).toString('base64url') };
}

// Poderes de admin exigem sessão com duas etapas: cadastra um autenticador e troca a sessão.
async function duasEtapas(u) {
  const h = { apikey: ANON, authorization: `Bearer ${u.token}`, 'content-type': 'application/json' }, post = async (p, b) => (await fetch(`${U}/auth/v1/factors${p}`, { method: 'POST', headers: h, body: JSON.stringify(b) })).json();
  const f = await post('', { factor_type: 'totp', friendly_name: 'suite' }), c = await post(`/${f.id}/challenge`, {});
  let bits = ''; for (const x of f.totp.secret.replace(/=+$/, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(x).toString(2).padStart(5, '0');
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const m = crypto.createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2)))).update(n).digest();
  const s = await post(`/${f.id}/verify`, { challenge_id: c.id, code: String((m.readUInt32BE(m[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0') });
  if (!s.access_token) throw new Error('duas etapas: ' + JSON.stringify(s).slice(0, 200));
  u.token = s.access_token; u.cookie = u.cookie.split('=')[0] + '=base64-' + Buffer.from(JSON.stringify(s)).toString('base64url');
}

let PLANS = {};
async function loadPlans() {
  const p = (await sb('plans?select=id,name,price,promotional_price,price_usd,promotional_price_usd&is_active=eq.true')).json;
  PLANS = Object.fromEntries(p.map(x => [x.name, x]));
  T.planSnap = Object.fromEntries(p.map(x => [x.id, { promotional_price: x.promotional_price, promotional_price_usd: x.promotional_price_usd }]));
}
async function pgToken(cvv = '123') {
  const r = await fetch(`https://api.pagar.me/core/v5/tokens?appId=${S.pagarme_pub_key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'card', card: { number: '4000000000000010', holder_name: 'TESTE SUITE', exp_month: 12, exp_year: 2031, cvv } }) });
  const j = await r.json(); if (!j.id) throw new Error('tokenização falhou: ' + JSON.stringify(j).slice(0, 200)); return j.id;
}
async function buy(user, planName, { cycle = 'monthly', coupon = null, cvv = '123', extra = {}, checkoutId = crypto.randomUUID() } = {}) {
  const gatewayToken = await pgToken(cvv);
  const res = await app('/api/checkout', {
    method: 'POST', token: user.token,
    body: { checkoutId, planId: PLANS[planName].id, billingCycle: cycle, paymentMethod: 'card', couponCode: coupon, billingData: { name: 'Suite Teste', doc: user.doc, phone: '11999999999' }, billingAddress: { cep: '01310100', street: 'Av Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'Sao Paulo', state: 'SP' }, gatewayToken, diferenca: 9999, ...extra },
  });
  const row = (await sb(`subscriptions?id=eq.${checkoutId}&select=*`)).json?.[0] || null;
  if (row?.gateway_subscription_id) T.pgSubs.add(row.gateway_subscription_id);
  return { res, row, checkoutId };
}
const subRow = async id => (await sb(`subscriptions?id=eq.${id}&select=*`)).json?.[0] || null;
const secrets = async uid => (await sb(`user_secrets?id=eq.${uid}&select=plan,plan_id`)).json?.[0] || null;
async function pgItemPrice(gwId) { const r = await pg('/subscriptions/' + gwId); return { status: r.status, price: r.json?.items?.[0]?.pricing_scheme?.price, interval: r.json?.interval, subStatus: r.json?.status }; }
async function pgFirstInvoiceAmount(gwId) { const r = await pg('/invoices?subscription_id=' + gwId); const d = r.json?.data || []; return { n: d.length, amount: d[0]?.amount, status: d[0]?.status, invoice: d[0] }; }
async function webhookPaid(row, { eventSuffix = 'a', novaFatura = false } = {}) {
  const inv0 = (await pgFirstInvoiceAmount(row.gateway_subscription_id)).invoice;
  if (!inv0) return { status: 0, json: 'sem fatura' };
  const inv = novaFatura ? { ...inv0, id: 'in_' + rnd() + rnd() } : inv0;
  const ev = { id: `hook_${RUN}_${eventSuffix}_${rnd()}`, type: 'invoice.paid', created_at: new Date().toISOString(), data: inv };
  const r = await fetch(`${APP}/api/webhooks/payments/pagarme`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(S.pagarme_webhook_secret, 'utf8').toString('base64') }, body: JSON.stringify(ev) });
  const t = await r.text(); return { status: r.status, json: t.slice(0, 160) };
}
const cron = async (path, auth = `Bearer ${CRON}`, qs = '') => app(path + qs, { headers: auth === null ? {} : { authorization: auth } });
async function setFlag(v) { await sb('platform_settings?key=eq.promo_primeiro_ciclo_ativo', { method: 'PATCH', body: { value: v } }); }

// ============================================================== STRIPE
const stCusts = new Set(), stSubs = new Set(), INI = Math.floor(Date.now() / 1000) - 5;
async function st(path, { method = 'GET', form } = {}) {
  const r = await fetch('https://api.stripe.com/v1' + path, { method, headers: { authorization: 'Bearer ' + S.stripe_secret_key, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
  return r.json();
}
async function postStripe(ev) {
  const body = JSON.stringify(ev), t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', S.stripe_webhook_secret).update(t + '.' + body).digest('hex');
  const r = await fetch(APP + '/api/webhooks/payments?gateway=stripe', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=' + t + ',v1=' + sig }, body });
  return { status: r.status, text: (await r.text()).slice(0, 200) };
}
// Repassa ao app os eventos REAIS que a Stripe gerou para o cliente, na ordem.
const vistos = new Set();
async function repassarStripe(customer, { tipos = ['invoice.payment_succeeded', 'customer.subscription.updated', 'customer.subscription.deleted', 'charge.refunded'] } = {}) {
  await sleep(2500); const evs = [];
  for (const t of tipos) for (const e of (await st('/events?limit=60&type=' + t + '&created[gte]=' + INI)).data || []) if (e.data.object.customer === customer && !vistos.has(e.id)) evs.push(e);
  const out = []; for (const e of evs.sort((a, b) => a.created - b.created)) { vistos.add(e.id); out.push([e.type, (await postStripe(e)).status]); } return out;
}
async function postPagarme(type, data, id = 'hook_' + RUN + rnd()) {
  const r = await fetch(APP + '/api/webhooks/payments/pagarme', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(S.pagarme_webhook_secret, 'utf8').toString('base64') }, body: JSON.stringify({ id, type, data }) });
  return { status: r.status, text: (await r.text()).slice(0, 200) };
}
// ============================================================== os dois gateways com a mesma interface
const GW = {
  pagarme: {
    pais: 'BR', preco: { 'Produtor PRO': 79, Premium: 149 },
    comprar: (u, p, o = {}) => buy(u, p, o),
    ativar: row => webhookPaid(row, { eventSuffix: 'at' }), renovar: row => webhookPaid(row, { eventSuffix: 'rn', novaFatura: true }),
    falhar: async row => { const f = (await pgFirstInvoiceAmount(row.gateway_subscription_id)).invoice; return postPagarme('invoice.payment_failed', { ...f, id: 'in_' + rnd(), status: 'failed' }); },
    situacao: async id => { const g = await pgItemPrice(id); return { viva: ['active', 'future'].includes(g.subStatus), agendada: g.subStatus === 'future', valor: g.price / 100, ciclo: g.interval }; },
    estornar: async row => { const f = (await pgFirstInvoiceAmount(row.gateway_subscription_id)).invoice; let c;
      for (let i = 0; i < 6; i++) { await pg('/charges/' + f.charge.id, { method: 'DELETE', body: {} }); await sleep(3000); c = (await pg('/charges/' + f.charge.id)).json; if (c.status === 'canceled') break; await sleep(7000); }
      return { feito: c.status === 'canceled', avisos: [await postPagarme('charge.refunded', c), await postPagarme('invoice.canceled', (await pg('/invoices/' + f.id)).json)].map(x => x.status), repetir: () => postPagarme('charge.refunded', c), objeto: c }; },
    aposTroca: async row => webhookPaid(row, { eventSuffix: 'tr' }),
  },
  stripe: {
    pais: 'US', preco: { 'Produtor PRO': 15, Premium: 29 },
    comprar: async (u, p, { cycle = 'monthly', ruim = false, pm } = {}) => { const checkoutId = crypto.randomUUID();
      const res = await app('/api/checkout', { method: 'POST', token: u.token, body: { checkoutId, planId: PLANS[p].id, billingCycle: cycle, paymentMethod: 'card', billingData: { name: 'Suite' }, gatewayToken: pm || (ruim ? 'pm_card_chargeCustomerFail' : 'pm_card_visa') } });
      const row = await subRow(checkoutId); if (row?.gateway_subscription_id) stSubs.add(row.gateway_subscription_id); if (row?.gateway_customer_id) stCusts.add(row.gateway_customer_id); return { res, row, checkoutId }; },
    ativar: async row => { const r = await repassarStripe(row.gateway_customer_id); return { status: r.length && r.every(x => x[1] === 200) ? 200 : 0, r }; },
    renovar: async row => { const s = await st('/subscriptions/' + row.gateway_subscription_id + '?expand[]=latest_invoice'); return postStripe({ id: 'evt_' + rnd() + rnd(), type: 'invoice.payment_succeeded', created: Math.floor(Date.now() / 1000), data: { object: { ...s.latest_invoice, id: 'in_' + rnd() + rnd(), billing_reason: 'subscription_cycle' } } }); },
    falhar: async row => { const s = await st('/subscriptions/' + row.gateway_subscription_id + '?expand[]=latest_invoice'); return postStripe({ id: 'evt_' + rnd() + rnd(), type: 'invoice.payment_failed', created: Math.floor(Date.now() / 1000), data: { object: { ...s.latest_invoice, id: 'in_' + rnd(), status: 'open', billing_reason: 'subscription_cycle' } } }); },
    situacao: async id => { const s = await st('/subscriptions/' + id); const p = s.items?.data?.[0]?.price; return { viva: ['active', 'trialing'].includes(s.status), agendada: s.status === 'trialing', fimDias: s.trial_end, valor: p?.unit_amount / 100, ciclo: p?.recurring?.interval }; },
    estornar: async row => { const s = await st('/subscriptions/' + row.gateway_subscription_id + '?expand[]=latest_invoice.payments'); const pi = s.latest_invoice.payments.data[0].payment.payment_intent;
      const r = await st('/refunds', { method: 'POST', form: { payment_intent: pi } }); const avisos = await repassarStripe(row.gateway_customer_id, { tipos: ['charge.refunded'] }); const c = await st('/charges/' + r.charge);
      const env = x => postStripe({ id: 'evt_' + rnd() + rnd(), type: 'charge.refunded', created: Math.floor(Date.now() / 1000), data: { object: x } });
      return { feito: r.status === 'succeeded', avisos: avisos.map(x => x[1]), repetir: () => env(c), objeto: c }; },
    aposTroca: async row => ({ r: await repassarStripe(row.gateway_customer_id) }),
  },
};
const plano = async u => (await secrets(u.id))?.plan;
const perfil = async u => (await sb('profiles?id=eq.' + u.id + '&select=subscription_status,plan_expires_at')).json?.[0];
const ativaDe = async u => (await sb('subscriptions?user_id=eq.' + u.id + '&status=eq.active&order=created_at.desc&select=*')).json || [];
const dias = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const recuar = (id, body) => sb('subscriptions?id=eq.' + id, { method: 'PATCH', body });

async function ciclo(nome) {
  const G = GW[nome], P = nome === 'pagarme' ? 'PG' : 'ST';
  const pronto = async (tag, plan = 'Produtor PRO', o = {}) => { const u = await newUser(P.toLowerCase() + tag, G.pais); const c = await G.comprar(u, plan, o); if (!c.row?.gateway_subscription_id) throw new Error(P + ' compra ' + tag + ' falhou: ' + JSON.stringify(c.res).slice(0, 250)); await G.ativar(c.row); await sleep(500); return { u, c, row: await subRow(c.checkoutId) }; };
  const cen = {
    renovacao: async () => { const { u, row } = await pronto('ren'); const s = await G.situacao(row.gateway_subscription_id);
      check(P + '.1', 'compra ativa o plano e cobra o valor certo', ['active', 'pro', G.preco['Produtor PRO'], true], [row.status, await plano(u), s.valor, s.viva]);
      check(P + '.1b', 'primeiro período é de 1 mês', true, dias(new Date(), row.current_period_end) >= 27 && dias(new Date(), row.current_period_end) <= 31);
      await G.renovar(row); await sleep(500); const r2 = await subRow(row.id); const d = dias(row.current_period_end, r2.current_period_end); check(P + '.2', 'renovação paga soma exatamente 1 mês', true, d >= 28 && d <= 31);
      // A recusa de verdade chega no vencimento; com meses pagos à frente ela é aviso atrasado e deve ser ignorada.
      await G.falhar(row); await sleep(500); check(P + '.3a', 'aviso atrasado de recusa não derruba quem está em dia', 'active', (await subRow(row.id)).status);
      const venc = new Date(Date.now() + 864e5).toISOString(); await recuar(row.id, { current_period_end: venc });
      await G.falhar(row); await sleep(500); const r3 = await subRow(row.id); check(P + '.3', 'cobrança da renovação recusada: fica em atraso e mantém o que já foi pago', ['past_due', 'pro', true], [r3.status, await plano(u), new Date(r3.current_period_end).getTime() === new Date(venc).getTime()]);
      await G.renovar(row); await sleep(500); check(P + '.4', 'pagou depois do atraso: volta a ativo', ['active', 'pro'], [(await subRow(row.id)).status, await plano(u)]); },
    troca: async () => { const { u, row } = await pronto('tro'); await sleep(16000);
      const up = await G.comprar(u, 'Premium'); const alvo = async () => (await ativaDe(u))[0] || up.row; await G.aposTroca(up.row?.gateway_subscription_id ? up.row : await alvo()); await sleep(800);
      let a = await ativaDe(u); let s = a[0] && await G.situacao(a[0].gateway_subscription_id); check(P + '.5', 'subir PRO -> Premium', [200, 1, 'Premium', 'premium', G.preco.Premium], [up.res.status, a.length, a[0]?.plan, await plano(u), s?.valor]);
      const antiga = row.gateway_subscription_id !== a[0]?.gateway_subscription_id ? (await G.situacao(row.gateway_subscription_id)).viva : false; check(P + '.6', 'subir não deixa duas cobranças vivas', false, antiga);
      await sleep(16000); const antes = a[0]; const dn = await G.comprar(u, 'Produtor PRO'); if (dn.row?.gateway_subscription_id && dn.row.gateway_subscription_id !== antes?.gateway_subscription_id) await G.aposTroca(dn.row); else if (nome === 'stripe') await repassarStripe(antes.gateway_customer_id); await sleep(800);
      a = await ativaDe(u); s = a[0] && await G.situacao(a[0].gateway_subscription_id); check(P + '.7', 'descer Premium -> PRO: próxima cobrança no valor do PRO', [200, 1, G.preco['Produtor PRO']], [dn.res.status, a.length, s?.valor]); note(P + '.7n', 'plano logo após descer', { plano: await plano(u), linha: a[0]?.plan, vence: a[0]?.current_period_end, resposta: dn.res.json });
      await sleep(16000); const an = await G.comprar(u, 'Produtor PRO', { cycle: 'annual' }); const r = await subRow(an.checkoutId); await G.aposTroca(r?.gateway_subscription_id ? r : a[0]); await sleep(800);
      a = await ativaDe(u); s = a[0] && await G.situacao(a[0].gateway_subscription_id); check(P + '.8', 'mensal -> anual (o Premium pago vale até o fim)', [200, 1, 'annual', 'year', 'premium'], [an.res.status, a.length, a[0]?.billing_cycle, s?.ciclo, await plano(u)]); const d = a[0] ? dias(new Date(), a[0].current_period_end) : 0;
      // Sem troca no lugar (Pagar.me) os dias do mensal viram dias do anual, e o ano só entra na 1ª cobrança.
      if (a[0]?.credit_until) check(P + '.9', 'anual começa com os dias já pagos, sem cobrar', [true, true], [Math.abs(d - a[0].credit_days) <= 1, s?.agendada]); else check(P + '.9', 'anual dá 1 ano de acesso', true, d >= 360 && d <= 400); note(P + '.9n', 'dias/valor', [d, s?.valor]); },
    cancelamento: async () => { const { u, row } = await pronto('can'); const c = await app('/api/subscriptions/cancel', { method: 'POST', token: u.token, body: {} }); if (nome === 'stripe') await repassarStripe(row.gateway_customer_id); else await postPagarme('subscription.canceled', (await pg('/subscriptions/' + row.gateway_subscription_id)).json); await sleep(500); const r = await subRow(row.id);
      check(P + '.10', 'cancelar para a cobrança e mantém o plano até o fim do período', [200, 'cancelled', false, 'pro', row.current_period_end], [c.status, r.status, (await G.situacao(row.gateway_subscription_id)).viva, await plano(u), r.current_period_end]);
      const d = new Date(Date.now() - 48 * 36e5).toISOString(); await recuar(row.id, { current_period_end: d }); await sb('profiles?id=eq.' + u.id, { method: 'PATCH', body: { plan_expires_at: d } }); await cron('/api/internal/enforce-plan-expiration'); check(P + '.11', 'fim do período: volta para o grátis', 'free', await plano(u));
      await sleep(16000); // sai da trava de clique duplo (15 s)
      const de = await G.comprar(u, 'Produtor PRO'); await G.ativar(de.row); await sleep(500); check(P + '.12', 'quem cancelou consegue assinar de novo', [200, 'pro'], [de.res.status, await plano(u)]); },
    dias: async () => { const { u, row } = await pronto('dia'); const cancelar = () => app('/api/subscriptions/cancel', { method: 'POST', token: u.token, body: {} });
      const cobrado = async r => nome === 'stripe' ? ((await st('/invoices?subscription=' + r.gateway_subscription_id)).data || []).reduce((t, i) => t + i.amount_paid, 0) : (await pgFirstInvoiceAmount(r.gateway_subscription_id)).n;
      await cancelar(); if (nome === 'stripe') await repassarStripe(row.gateway_customer_id);
      const previa = await app('/api/checkout/init', { method: 'POST', token: u.token, body: { planId: PLANS.Premium.id, billingCycle: 'monthly' } }); const c = await G.comprar(u, 'Premium'); let r = await subRow(c.checkoutId);
      const esperado = dias(new Date(), row.current_period_end) * G.preco['Produtor PRO'] / G.preco.Premium; const s = await G.situacao(r.gateway_subscription_id);
      check(P + '.30', 'cancelou e assinou outro: plano na hora, cobrança agendada, nada cobrado', [200, 'active', 'premium', true, G.preco.Premium, 0], [c.res.status, r.status, await plano(u), s.agendada, s.valor, await cobrado(r)]);
      check(P + '.31', 'dias convertidos pelo valor', true, Math.abs(r.credit_days - esperado) <= 1.5); note(P + '.31n', 'dias', [r.credit_days, esperado, r.credit_until]);
      check(P + '.32', 'a tela prometeu a mesma data', [r.credit_days, true], [previa.json.credito?.dias, new Date(previa.json.credito?.primeiraCobranca).getTime() === new Date(r.credit_until).getTime()]);
      check(P + '.33', 'perfil vale até a primeira cobrança', new Date(r.credit_until).getTime(), new Date((await perfil(u)).plan_expires_at).getTime());
      if (nome === 'stripe') { check(P + '.34', 'data da cobrança na Stripe', Math.floor(new Date(r.credit_until) / 1000), s.fimDias); const av = await repassarStripe(r.gateway_customer_id); note(P + '.35n', 'avisos do início', av); const r1 = await subRow(r.id); check(P + '.35', 'fatura zerada não dá mês de graça', r.current_period_end, r1.current_period_end); }
      else { const g = (await pg('/subscriptions/' + r.gateway_subscription_id)).json; check(P + '.34', 'data da cobrança na Pagar.me', String(r.credit_until).slice(0, 10), String(g.start_at).slice(0, 10)); }
      await sleep(16000); await cancelar(); check(P + '.36', 'cancelar antes da 1ª cobrança encerra no gateway e mantém os dias', [false, 'premium'], [(await G.situacao(r.gateway_subscription_id)).viva, await plano(u)]);
      const v = await G.comprar(u, 'Produtor PRO'); const rv = await subRow(v.checkoutId); check(P + '.37', 'voltar ao PRO: segue no Premium até acabarem os dias, sem multiplicar', ['active', 'premium', true], [rv.status, await plano(u), Math.abs(rv.credit_days - r.credit_days) <= 1.5]); note(P + '.37n', 'dias', rv.credit_days);
      let pagou; if (nome === 'stripe') { // 1ª cobrança de verdade, adiantando o relógio de teste da Stripe
        const rel = await st('/test_helpers/test_clocks', { method: 'POST', form: { frozen_time: Math.floor(Date.now() / 1000) } });
        try { const cu = await st('/customers', { method: 'POST', form: { test_clock: rel.id, payment_method: 'pm_card_visa', 'invoice_settings[default_payment_method]': 'pm_card_visa' } }); const pr = await st('/products', { method: 'POST', form: { name: 'Suite' } }); const fim = Math.floor(Date.now() / 1000) + 11 * 86400;
          const su = await st('/subscriptions', { method: 'POST', form: { customer: cu.id, 'items[0][price_data][currency]': 'usd', 'items[0][price_data][product]': pr.id, 'items[0][price_data][recurring][interval]': 'month', 'items[0][price_data][unit_amount]': 1500, payment_behavior: 'error_if_incomplete', trial_end: fim } });
          await st('/test_helpers/test_clocks/' + rel.id + '/advance', { method: 'POST', form: { frozen_time: fim + 7200 } }); for (let i = 0; i < 25 && (await st('/test_helpers/test_clocks/' + rel.id)).status !== 'ready'; i++) await sleep(2000);
          await sleep(3000); const f = ((await st('/invoices?subscription=' + su.id)).data || []).find(i => i.amount_paid > 0); const depois = await st('/subscriptions/' + su.id); check(P + '.38', 'a Stripe cobra sozinha quando os dias acabam', [1500, 'subscription_cycle', 'active'], [f?.amount_paid, f?.billing_reason, depois.status]);
          pagou = f && await postStripe(JSON.parse(JSON.stringify({ id: 'evt_' + rnd() + rnd(), type: 'invoice.payment_succeeded', created: Math.floor(Date.now() / 1000), data: { object: f } }).replaceAll(su.id, rv.gateway_subscription_id))); } finally { await st('/test_helpers/test_clocks/' + rel.id, { method: 'DELETE' }); } }
      else pagou = await postPagarme('invoice.paid', { id: 'in_' + rnd() + rnd(), status: 'paid', subscription: { id: rv.gateway_subscription_id }, charge: { paid_at: new Date().toISOString() } });
      await sleep(500); const rp = await subRow(rv.id); const d = dias(rv.credit_until, rp.current_period_end); check(P + '.39', 'pagamento da 1ª cobrança soma 1 mês ao fim dos dias', [200, true, 'active'], [pagou?.status, d >= 28 && d <= 31, rp.status]);
      const x = await pronto('dex'); await app('/api/subscriptions/cancel', { method: 'POST', token: x.u.token, body: {} }); if (nome === 'stripe') await repassarStripe(x.row.gateway_customer_id); const y = await G.comprar(x.u, 'Premium'); const e = await G.estornar(x.row); await sleep(800);
      check(P + '.40', 'estorno do pagamento original encerra o plano que usa os dias', [true, 'cancelled', 'free', false], [e.feito, (await subRow(y.checkoutId)).status, await plano(x.u), (await G.situacao(y.row.gateway_subscription_id)).viva]); },
    estorno: async () => { const { u, row } = await pronto('est'); const e = await G.estornar(row); await sleep(800); const r = await subRow(row.id);
      check(P + '.13', 'estorno total feito no gateway e avisos aceitos', [true, true], [e.feito, e.avisos.length > 0 && e.avisos.every(x => x === 200)]);
      check(P + '.14', 'estorno encerra plano e cobrança na hora', ['cancelled', 'free', false], [r.status, await plano(u), (await G.situacao(row.gateway_subscription_id)).viva]); await e.repetir(); check(P + '.15', 'aviso repetido de estorno não muda nada', ['cancelled', 'free'], [(await subRow(row.id)).status, await plano(u)]);
      // Já renovou 2 vezes: estornar a 1ª fatura (real) não pode tirar o ciclo atual.
      const v = await pronto('esa'); const fim = new Date(Date.now() + 90 * 864e5).toISOString(); await recuar(v.row.id, { current_period_end: fim }); const e2 = await G.estornar(v.row); await sleep(800);
      check(P + '.16', 'estorno de um ciclo antigo não tira o plano atual', [true, 'active', 'pro', true], [e2.feito, (await subRow(v.row.id)).status, await plano(v.u), (await G.situacao(v.row.gateway_subscription_id)).viva]); },
    contestacao: async () => { const { u, row } = await pronto('con', 'Produtor PRO', nome === 'stripe' ? { pm: 'pm_card_createDispute' } : {}); let http;
      if (nome === 'stripe') { for (let i = 0; i < 6 && !http; i++) { await sleep(2500); const e = ((await st('/events?limit=60&type=charge.dispute.created&created[gte]=' + INI)).data || []); for (const x of e) { const c = await st('/charges/' + x.data.object.charge); if (c.customer === row.gateway_customer_id) http = (await postStripe(x)).status; } } }
      else { const inv = (await pgFirstInvoiceAmount(row.gateway_subscription_id)).invoice; http = (await postPagarme('charge.chargedback', { ...(await pg('/charges/' + inv.charge.id)).json, status: 'chargedback' })).status; }
      await sleep(800); check(P + '.26', 'contestação do cartão encerra plano e cobrança', [200, 'cancelled', 'free', false], [http, (await subRow(row.id)).status, await plano(u), (await G.situacao(row.gateway_subscription_id)).viva]); },
    semAviso: async () => { const u = await newUser(P.toLowerCase() + 'sem', G.pais); const c = await G.comprar(u, 'Produtor PRO'); await recuar(c.checkoutId, { created_at: new Date(Date.now() - 40 * 6e4).toISOString() }); check(P + '.17', 'pago e sem aviso: ainda pendente e grátis', ['pending', 'free'], [c.row.status, await plano(u)]);
      const v = await newUser(P.toLowerCase() + 'exp', G.pais); const d = await G.comprar(v, 'Produtor PRO'); await recuar(d.checkoutId, { status: 'expired', created_at: new Date(Date.now() - 3 * 864e5).toISOString() });
      const w = await newUser(P.toLowerCase() + 'npg', G.pais); const n = await G.comprar(w, 'Produtor PRO'); if (nome === 'stripe') await st('/subscriptions/' + n.row.gateway_subscription_id, { method: 'DELETE' }); else await pg('/subscriptions/' + n.row.gateway_subscription_id, { method: 'DELETE', body: { cancel_pending_invoices: true } }); await recuar(n.checkoutId, { created_at: new Date(Date.now() - 40 * 6e4).toISOString() });
      await trava(async () => { await cron('/api/internal/expire-stale-subscriptions'); }); const r = await subRow(c.checkoutId);
      check(P + '.18', 'rotina diária ativa quem pagou sem aviso', ['active', 'pro', true], [r.status, await plano(u), (await G.situacao(c.row.gateway_subscription_id)).viva]); check(P + '.19', 'rotina resgata paga que o banco já tinha expirado', ['active', 'pro'], [(await subRow(d.checkoutId)).status, await plano(v)]); check(P + '.20', 'não paga continua sem plano', ['expired', 'free'], [(await subRow(n.checkoutId)).status, await plano(w)]);
      await G.ativar(c.row); await sleep(500); check(P + '.21', 'aviso atrasado do mesmo pagamento não soma outro mês', r.current_period_end, (await subRow(c.checkoutId)).current_period_end); },
    recusa: async () => { const u = await newUser(P.toLowerCase() + 'rec', G.pais); const c = nome === 'stripe' ? await G.comprar(u, 'Produtor PRO', { ruim: true }) : await G.comprar(u, 'Produtor PRO', { cvv: '600' }); check(P + '.22', 'cartão recusado: avisa e não libera nada', [402, 'free', 0], [c.res.status, await plano(u), (await ativaDe(u)).length]);
      const k = await G.comprar(u, 'Produtor PRO'); await G.ativar(k.row); await sleep(500); check(P + '.23', 'tentar de novo com cartão bom funciona', [200, 'pro'], [k.res.status, await plano(u)]);
      const falso = nome === 'stripe' ? await fetch(APP + '/api/webhooks/payments?gateway=stripe', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=00' }, body: '{}' }) : await fetch(APP + '/api/webhooks/payments/pagarme', { method: 'POST', headers: { authorization: 'Basic errado' }, body: '{}' }); check(P + '.24', 'aviso com assinatura falsa é recusado', true, falso.status >= 400 && falso.status < 500); },
    // Só com SO=promo: precisa da promoção ligada, que é uma chave única para todos os cenários.
    promo: async () => { if (process.env.SO !== 'promo') return; const { u, row } = await pronto('prm'); const cheio = G.preco.Premium, pago = G.preco['Produtor PRO'] / 2;
      check(P + '.50', 'PRO na promoção: pagou a metade', [pago, G.preco['Produtor PRO'], 'pro'], [Number(row.paid_price), Number(row.promo_full_price), await plano(u)]);
      await sleep(16000); const previa = (await app('/api/checkout/init', { method: 'POST', token: u.token, body: { planId: PLANS.Premium.id, billingCycle: 'monthly' } })).json; const d = previa.diferenca && Math.round((cheio / 2 - previa.diferenca.pagoNoCiclo) * previa.diferenca.fracao * 100) / 100;
      const c = await G.comprar(u, 'Premium', nome === 'pagarme' ? { extra: { diferenca: d, finalPrice: cheio, displayCurrency: 'BRL' } } : {}); await sleep(1500); const a = await ativaDe(u); const s = a[0] && await G.situacao(a[0].gateway_subscription_id);
      check(P + '.51', 'subir na promoção: Premium na hora, uma só assinatura, próximas cobranças no preço cheio', [200, true, 1, 'premium', cheio], [c.res.status, previa.promoNaSubida, a.length, await plano(u), s?.valor]);
      if (nome === 'pagarme') { const o = (await pg('/orders?code=dif_' + row.gateway_subscription_id)).json?.data || []; check(P + '.52', 'cobrou só a diferença até a metade', [[Math.round(d * 100), 'paid']], o.map(x => [x.amount, x.status])); check(P + '.53', 'valor pago no ciclo = metade do Premium', cheio / 2, Number(a[0]?.paid_price)); note(P + '.53n', 'diferença', d); }
      else { const esp = dias(new Date(), row.current_period_end) * pago / (cheio / 2); check(P + '.52', 'dias pagos convertidos pela metade do preço, nada cobrado agora', [true, true, previa.credito?.dias], [Math.abs(a[0].credit_days - esp) <= 1.5, s.agendada, a[0].credit_days]); check(P + '.53', 'assinatura antiga encerrada na Stripe', false, (await G.situacao(row.gateway_subscription_id)).viva); note(P + '.53n', 'dias', [a[0].credit_days, esp]); } },
    reativar: async () => { const { u, row } = await pronto('rea'); await app('/api/subscriptions/cancel', { method: 'POST', token: u.token, body: {} }); const adm = await newUser(P.toLowerCase() + 'adm', G.pais); await sb('user_secrets?id=eq.' + adm.id, { method: 'PATCH', body: { is_admin: true } }); await duasEtapas(adm);
      const r = await app('/api/admin/subscriptions/reactivate', { method: 'POST', headers: { cookie: adm.cookie }, body: { subscriptionId: row.id } }); check(P + '.25', 'Reativar no admin recusa cobrança já encerrada', 409, r.status); note(P + '.25n', 'situação depois de Reativar', { plano: await plano(u), http: r.status, corpo: r.json, linha: (await subRow(row.id)).status, cobrancaViva: (await G.situacao(row.gateway_subscription_id)).viva }); },
  };
  const so = process.env.SO?.split(',');
  await Promise.all(Object.entries(cen).filter(([k]) => !so || so.includes(k)).map(async ([k, f]) => { try { await f(); } catch (e) { check(P + '.' + k, 'cenário executou', 'ok', e.message.slice(0, 300)); } }));
}
let fila = Promise.resolve(); const trava = f => (fila = fila.then(f, f));

try {
  await loadPlans(); await setFlag(process.env.SO === 'promo' ? '1' : '0');
  check('S0', 'app saudável', 200, (await app('/api/health')).status);
  await Promise.all((process.env.GATEWAYS || 'pagarme,stripe').split(',').map(ciclo));
} catch (e) { check('FATAL', e.message, 'ok', 'erro'); }
finally {
  await setFlag(T.flagOriginal ?? '1');
  for (const uid of T.users) for (const s of (await sb('subscriptions?user_id=eq.' + uid + '&select=gateway,gateway_subscription_id')).json || []) if (s.gateway_subscription_id) (s.gateway === 'stripe' ? stSubs : T.pgSubs).add(s.gateway_subscription_id);
  await Promise.all([...T.pgSubs].map(g => pg('/subscriptions/' + g, { method: 'DELETE', body: { cancel_pending_invoices: true } })));
  await Promise.all([...stSubs].map(g => st('/subscriptions/' + g, { method: 'DELETE' }))); await Promise.all([...stCusts].map(c => st('/customers/' + c, { method: 'DELETE' })));
  await Promise.all(T.users.map(async uid => { await sb('subscriptions?user_id=eq.' + uid, { method: 'DELETE' }); await sb('admin_audit_log?admin_id=eq.' + uid, { method: 'DELETE' }); await fetch(U + '/auth/v1/admin/users/' + uid, { method: 'DELETE', headers: { apikey: SVC, authorization: 'Bearer ' + SVC } }); }));
  let vivas = 0; for (const g of T.pgSubs) if ((await pgItemPrice(g)).subStatus !== 'canceled') vivas++; for (const g of stSubs) if (['active', 'trialing', 'past_due'].includes((await st('/subscriptions/' + g)).status)) vivas++;
  const resta = T.users.length ? (await sb('profiles?id=in.(' + T.users.join(',') + ')&select=id')).json?.length : 0;
  check('LIMPEZA', 'nenhum usuário nem cobrança de teste sobrando', [0, 0], [resta, vivas]);
  const f = R.filter(r => r.pass === false); console.log('\n== RESUMO: ' + R.filter(r => r.pass).length + ' PASS | ' + f.length + ' FAIL =='); for (const x of f) console.log('  FAIL', x.id, x.desc, JSON.stringify(x.exp), JSON.stringify(x.act));
}
