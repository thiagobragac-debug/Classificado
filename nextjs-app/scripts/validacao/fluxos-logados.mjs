// Fluxos que exigem login, pela tela (Playwright) e pela API, SÓ contra o STAGING:
// publicar anúncio com foto real, moderação, duas etapas do admin, chat, exclusão
// de mensagem, cupom único / 100% anual e cota de anúncios com pedidos simultâneos.
// Uso: ENV_FILE=.env.staging.local APP_URL=http://localhost:3022 node scripts/validacao/fluxos-logados.mjs
//      SECO=1 percorre só o formulário de anúncio, sem login e sem gravar nada.
// Dados descartáveis, removidos no finally. A compra paga fica em ciclo-completo.mjs.
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const APP = process.env.APP_URL || 'http://localhost:3022';
const SECO = process.env.SECO === '1';
const RUN = 'zz' + crypto.randomBytes(3).toString('hex');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, falhas = 0;
const reg = (nome, passou, info = '') => { if (passou) ok++; else falhas++; console.log(`${passou ? 'OK   ' : 'FALHA'} ${nome}${info !== '' ? ` — ${info}` : ''}`); };

const env = SECO ? {} : Object.fromEntries(readFileSync(process.env.ENV_FILE, 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
const U = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SVC = env.SUPABASE_SERVICE_ROLE_KEY;
if (!SECO && !U?.includes('aksbtlhjabffmmnancms')) { console.error('ABORTADO: URL não é a do staging.'); process.exit(2); }

const pedir = async (url, { method = 'GET', token, chave = ANON, body, prefer, headers = {} } = {}) => {
  const r = await fetch(url, { method, headers: { apikey: chave, authorization: `Bearer ${token ?? chave}`, 'content-type': 'application/json', ...(prefer ? { prefer } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let json; try { json = JSON.parse(t); } catch { json = t.slice(0, 200); }
  return { status: r.status, json };
};
const svc = (p, o = {}) => pedir(`${U}/rest/v1/${p}`, { chave: SVC, prefer: 'return=representation', ...o });
const como = (u, p, o = {}) => pedir(`${U}/rest/v1/${p}`, { token: u.token, prefer: 'return=representation', ...o });
const entrar = async (u) => (await pedir(`${U}/auth/v1/token?grant_type=password`, { method: 'POST', body: { email: u.email, password: u.senha, gotrue_meta_security: { captcha_token: 'XXXX.DUMMY.TOKEN.XXXX' } } })).json;

const usuarios = [], cupons = [];
async function criar(tag) {
  const u = { email: `${RUN}-${tag}@teste.tauzeclass.invalid`, senha: 'Tz1!' + crypto.randomBytes(9).toString('base64url') };
  const r = await pedir(`${U}/auth/v1/admin/users`, { method: 'POST', chave: SVC, body: { email: u.email, password: u.senha, email_confirm: true, user_metadata: { name: `${RUN} ${tag}` } } });
  if (!r.json.id) throw new Error('criar usuário: ' + JSON.stringify(r.json));
  u.id = r.json.id; usuarios.push(u);
  for (let i = 0; i < 20 && !(await svc(`user_secrets?id=eq.${u.id}&select=id`)).json?.length; i++) await espera(300);
  await svc(`profiles?id=eq.${u.id}`, { method: 'PATCH', body: { country: 'BR' } });
  u.token = (await entrar(u)).access_token;
  if (!u.token) throw new Error('login pela API falhou: ' + tag);
  return u;
}

// Código do autenticador (RFC 6238, 6 dígitos, 30 s).
function totp(segredo) {
  let bits = ''; for (const c of segredo.replace(/=+$/, '').toUpperCase()) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const chave = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', chave).update(n).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

const br = await chromium.launch();
const paginas = [];
const abrir = async () => { const c = await br.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await c.addCookies([{ name: 'tc_cookies', value: 'essenciais', url: APP }]); await c.route(/googlesyndication|doubleclick|google-analytics|googletagmanager|adtrafficquality|sentry\.io/, (r) => r.abort()); const p = await c.newPage(); p.setDefaultTimeout(20000); paginas.push(p); return p; };
async function login(p, u, destino) {
  await p.goto(`${APP}/login?redirectTo=${encodeURIComponent(destino)}`, { waitUntil: 'load' });
  await p.locator('#login-email').fill(u.email); await p.locator('#login-password').fill(u.senha);
  await p.waitForFunction(() => document.querySelector('[name="cf-turnstile-response"]')?.value, null, { timeout: 30000 }); await espera(300);
  await p.getByRole('button', { name: 'Entrar na Conta' }).click();
  await p.waitForURL((x) => !x.pathname.startsWith('/login'));
}
async function preencherAnuncio(p, titulo) {
  await p.goto(`${APP}/anunciar`, { waitUntil: 'load' });
  // Durante o carregamento o Next mantém uma cópia oculta da página por instantes.
  await p.waitForFunction(() => document.querySelectorAll('#step-titulo').length === 1); await espera(500);
  await p.locator('#step-titulo').fill(titulo);
  const escolher = async (sel) => { await p.waitForFunction((s) => { const e = document.querySelector(s); return e && !e.disabled && e.options.length > 1; }, sel); await p.locator(sel).selectOption({ index: 1 }); };
  // Pega a primeira categoria que tenha subcategoria (o staging tem poucas).
  await p.waitForFunction(() => document.querySelector('#step-categoria')?.options.length > 1);
  for (let i = 1, n = await p.locator('#step-categoria option').count(); i < n; i++) {
    await p.locator('#step-categoria').selectOption({ index: i }); await espera(1500);
    if (await p.locator('#step-subcategoria option').count() > 1) break;
  }
  await escolher('#step-subcategoria');
  await p.locator('.ql-editor').click(); await p.keyboard.type('Descrição de teste automatizado, pode apagar.');
  const negociar = p.locator('#step-a-negociar'); if (!(await negociar.isChecked())) await negociar.evaluate((e) => e.click());
  await p.getByRole('button', { name: /Próximo Passo/i }).click();
  await p.locator('#step-pais').selectOption('BR').catch(() => p.locator('#step-pais').selectOption({ index: 1 }));
  await escolher('#step-estado'); await p.locator('#step-cidade').fill('Curitiba');
  await p.getByRole('button', { name: /Próximo Passo/i }).click();
  await p.locator('input[type=file][accept*="image/jpeg"]').waitFor({ state: 'attached' });
}

async function rodar() {
  const [vendedor, comprador, admin] = await Promise.all(['vendedor', 'comprador', 'admin'].map(criar));
  await svc(`user_secrets?id=eq.${admin.id}`, { method: 'PATCH', body: { is_admin: true } });
  const titulo = `Trator ${RUN}`;

  // ── Publicar com foto real ──
  const pv = await abrir(); await login(pv, vendedor, '/painel'); reg('login pela tela', pv.url().includes('/painel'), pv.url());
  await preencherAnuncio(pv, titulo);
  const foto = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#4a7' } }).composite([{ input: Buffer.from('<svg width="800" height="600"><circle cx="400" cy="300" r="250" fill="#c42"/></svg>'), gravity: 'center' }]).jpeg().toBuffer();
  await pv.locator('input[type=file][accept*="image/jpeg"]').setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: foto });
  await espera(1500); await pv.locator('button[type=submit]').last().click();
  await pv.waitForURL(/\/painel/, { timeout: 40000 }).catch(() => {});
  let ad = (await svc(`ads?user_id=eq.${vendedor.id}&select=*`)).json?.[0];
  reg('anúncio publicado pela tela entra em moderação', ad?.title_pt === titulo && ad?.status === 'pending', ad?.status ?? (await pv.locator('[role=alert]').allTextContents()).join('|'));
  if (!ad) throw new Error('sem anúncio, não dá para seguir');
  const url = ad.images?.[0] ?? ''; const medir = async (x) => { const r = await fetch(x); return r.ok ? (await sharp(Buffer.from(await r.arrayBuffer())).metadata()) : null; };
  const [grande, mini] = await Promise.all([medir(url), medir(url.replace(/\.v2\.webp$/, '.v2.thumb.webp'))]);
  reg('foto e miniatura gravadas no Storage', url.endsWith('.v2.webp') && grande?.format === 'webp' && mini?.width === 640, `${grande?.width}px / ${mini?.width}px`);

  // ── Admin: duas etapas ──
  const pa = await abrir(); await login(pa, admin, '/admin'); await pa.waitForURL(/verificacao-admin/);
  reg('admin só com senha é levado à verificação', true);
  reg('API de admin recusa sessão só com senha', (await pa.evaluate(async () => (await fetch('/api/admin/users')).status)) === 403);
  reg('banco não reconhece admin só com senha', (await como(admin, 'rpc/is_admin', { method: 'POST', body: {} })).json === false);
  await pa.getByRole('button', { name: 'Configurar autenticador' }).click();
  const segredo = (await pa.getByTestId('mfa-segredo').textContent()).trim();
  reg('QR code aparece', await pa.locator('img[alt^="QR code"]').evaluate((i) => i.complete && i.naturalWidth > 0));
  await pa.locator('#mfa-codigo').fill('000000'); await pa.getByRole('button', { name: 'Confirmar' }).click();
  await pa.getByText(/Código incorreto/).waitFor(); reg('código errado é recusado', pa.url().includes('verificacao-admin'));
  await pa.locator('#mfa-codigo').fill(totp(segredo)); await pa.getByRole('button', { name: 'Confirmar' }).click();
  await pa.waitForURL(/\/admin$/); reg('código certo abre o painel', true);
  reg('API de admin aceita com duas etapas', (await pa.evaluate(async () => (await fetch('/api/admin/users')).status)) === 200);
  await pa.goto(`${APP}/admin/anuncios`, { waitUntil: 'load' });
  const linha = pa.locator('tr', { hasText: titulo }); await linha.getByTitle('Aprovar').click();
  const sim = pa.getByRole('button', { name: /^(Confirmar|Sim|OK)/i }); if (await sim.isVisible({ timeout: 1500 }).catch(() => false)) await sim.click();
  await linha.getByText('Ativo', { exact: true }).waitFor().catch(() => {});
  ad = (await svc(`ads?id=eq.${ad.id}&select=*`)).json[0]; reg('admin aprova o anúncio pela tela', ad.status === 'active', ad.status);
  const pa2 = await abrir(); await login(pa2, admin, '/admin'); await pa2.locator('#mfa-codigo').waitFor();
  reg('segundo acesso pede só o código', !(await pa2.getByRole('button', { name: 'Configurar autenticador' }).isVisible()));

  const trocaSenha = await pedir(`${U}/auth/v1/user`, { method: 'PUT', token: (await entrar(admin)).access_token, body: { password: admin.senha + 'x' } });
  reg('trocar a senha do admin também pede o código', trocaSenha.json.error_code === 'insufficient_aal', JSON.stringify(trocaSenha.json).slice(0, 160));

  // ── Moderação ──
  const pausaEditando = await como(vendedor, `ads?id=eq.${ad.id}`, { method: 'PATCH', body: { status: 'paused', title_pt: 'conteúdo trocado' } });
  reg('pausar trocando o título é recusado', pausaEditando.status >= 400, pausaEditando.status);

  // ── Chat ──
  const pc = await abrir(); await login(pc, comprador, `/anuncio/${ad.slug}`);
  const abrirMsg = pc.locator('.msg-textarea'); if (!(await abrirMsg.isVisible())) await pc.getByRole('button', { name: /mensagem|chat/i }).first().click().catch(() => {});
  await abrirMsg.fill('Ainda disponível?'); await abrirMsg.locator('xpath=following::button[1]').click();
  let msg; for (let i = 0; i < 20 && !msg; i++) { await espera(400); msg = (await svc(`messages?ad_id=eq.${ad.id}&select=*`)).json?.[0]; }
  reg('comprador envia mensagem pela tela', msg?.receiver_id === vendedor.id);
  await pv.goto(`${APP}/painel#messages`, { waitUntil: 'load' }); await pv.reload({ waitUntil: 'load' });
  await pv.getByText('Ainda disponível?').first().click(); const caixa = pv.locator('textarea[rows="1"]'); await caixa.fill('Sim, disponível.'); await caixa.press('Enter');
  let resposta; for (let i = 0; i < 20 && !resposta; i++) { await espera(400); resposta = (await svc(`messages?ad_id=eq.${ad.id}&sender_id=eq.${vendedor.id}&select=*`)).json?.[0]; }
  reg('vendedor responde pelo painel', resposta?.receiver_id === comprador.id);
  for (const [nome, u] of [['comprador', comprador], ['vendedor', vendedor]]) await como(u, `messages?ad_id=eq.${ad.id}`, { method: 'DELETE' }).then((r) => reg(`${nome} não apaga mensagens do banco`, r.status >= 400, r.status));
  reg('as duas mensagens continuam para os dois', (await como(comprador, `messages?ad_id=eq.${ad.id}&select=id`)).json.length === 2 && (await como(vendedor, `messages?ad_id=eq.${ad.id}&select=id`)).json.length === 2);

  // ── Cota: duas reativações ao mesmo tempo ──
  const gratis = (await svc('plans?is_active=eq.true&price=eq.0&select=max_ads&order=sort_order')).json[0]; const max = gratis.max_ads;
  const { id: _i, slug: _s, created_at: _c, updated_at: _u, fts: _f, ...base } = ad;
  const extras = (await svc('ads', { method: 'POST', body: Array.from({ length: max + 1 }, (_, i) => ({ ...base, title_pt: `${titulo} ${i}`, slug: `${RUN}-${i}`, status: i < max - 2 ? 'active' : 'paused' })) })).json;
  if (!Array.isArray(extras)) reg('cota: preparar anúncios', false, JSON.stringify(extras));
  else {
    const pausados = extras.filter((x) => x.status === 'paused');
    await Promise.all(pausados.map((x) => como(vendedor, `ads?id=eq.${x.id}`, { method: 'PATCH', body: { status: 'active' } })));
    const ativos = (await svc(`ads?user_id=eq.${vendedor.id}&status=eq.active&select=id`)).json.length;
    reg('reativações simultâneas não passam da cota', ativos === max, `${ativos} ativos, limite ${max}`);
  }

  // ── Cupom ──
  const plano = (await svc('plans?is_active=eq.true&price=gt.0&select=id,name&order=price')).json[0];
  const codigo = `${RUN}CEM`.toUpperCase(); const cupom = (await svc('coupons', { method: 'POST', body: { code: codigo, discount_type: 'percentage', discount_value: 100, is_active: true } })).json[0]; cupons.push(cupom.id);
  const comprar = (u, ciclo) => pedir(`${APP}/api/checkout`, { method: 'POST', token: u.token, headers: { origin: APP }, body: { checkoutId: crypto.randomUUID(), planId: plano.id, billingCycle: ciclo, paymentMethod: 'card', couponCode: codigo, billingData: { name: 'Teste', doc: '52998224725', phone: '11999999999' }, billingAddress: { cep: '01310100', street: 'Av Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'Sao Paulo', state: 'SP' } } });
  const anual = await comprar(comprador, 'annual'); reg('cupom de 100% recusado no anual', anual.status === 400 && /anual/.test(anual.json.error), JSON.stringify(anual.json));
  const dupla = await Promise.all([comprar(comprador, 'monthly'), comprar(comprador, 'monthly')]);
  reg('duas compras simultâneas com o cupom: só uma passa', dupla.filter((r) => r.json.success).length === 1, dupla.map((r) => `${r.status} ${r.json.error ?? 'ok'}`).join(' / '));
  await svc(`subscriptions?user_id=eq.${comprador.id}`, { method: 'PATCH', body: { status: 'cancelled', created_at: new Date(Date.now() - 864e5).toISOString() } });
  const outra = await comprar(comprador, 'monthly'); reg('depois de cancelar, o mesmo cupom é recusado', outra.status === 400 && /já usou/.test(outra.json.error), JSON.stringify(outra.json));
  // Direto no banco: o checkout tem uma trava própria de 15 s que esconderia a corrida.
  const outroCupom = (await svc('coupons', { method: 'POST', body: { code: `${codigo}2`, discount_type: 'percentage', discount_value: 10, is_active: true } })).json[0]; cupons.push(outroCupom.id);
  const linhas = (await svc('subscriptions', { method: 'POST', body: Array.from({ length: 6 }, () => ({ id: crypto.randomUUID(), user_id: vendedor.id, plan: plano.name, status: 'expired', current_period_end: new Date().toISOString(), price: 1 })) })).json;
  if (!Array.isArray(linhas)) throw new Error(JSON.stringify(linhas));
  const corridas = await Promise.all(linhas.map((s) => svc('rpc/try_apply_coupon', { method: 'POST', body: { p_coupon_id: outroCupom.id, p_user_id: vendedor.id, p_subscription_id: s.id } })));
  reg('6 usos simultâneos do cupom pela mesma conta: um aceito', corridas.filter((r) => r.json === true).length === 1, corridas.map((r) => r.json).join());
  reg('uso do cupom contado uma vez', (await svc(`coupons?id=eq.${cupom.id}&select=usage_count`)).json[0].usage_count === 1);
}

try {
  if (SECO) { const p = await abrir(); await preencherAnuncio(p, `Trator ${RUN}`); reg('formulário percorrido até as fotos, sem gravar', true); }
  else await rodar();
} catch (e) {
  reg('execução', false, e.stack.slice(0, 700));
  if (process.env.FOTOS_ERRO) for (const [i, p] of paginas.entries()) { console.log(i, p.url()); await p.screenshot({ path: `${process.env.FOTOS_ERRO}/erro-${i}.png` }).catch(() => {}); }
}
finally {
  await br.close();
  for (const u of usuarios) {
    const fotos = (await svc(`ads?user_id=eq.${u.id}&select=images`)).json; const nomes = [...new Set((Array.isArray(fotos) ? fotos : []).flatMap((a) => a.images || []).map((x) => x.split('/ad-images/')[1]).filter(Boolean))].flatMap((x) => [x, x.replace(/\.v2\.webp$/, '.v2.thumb.webp')]);
    if (nomes.length) await pedir(`${U}/storage/v1/object/ad-images`, { method: 'DELETE', chave: SVC, body: { prefixes: nomes } });
    for (const t of [`messages?or=(sender_id.eq.${u.id},receiver_id.eq.${u.id})`, `ads?user_id=eq.${u.id}`, `subscriptions?user_id=eq.${u.id}`]) await svc(t, { method: 'DELETE' });
  }
  for (const c of cupons) await svc(`coupons?id=eq.${c}`, { method: 'DELETE' });
  for (const u of usuarios) await pedir(`${U}/auth/v1/admin/users/${u.id}`, { method: 'DELETE', chave: SVC });
  if (usuarios.length) reg('limpeza: nenhum usuário de teste restou', (await svc(`profiles?id=in.(${usuarios.map((u) => u.id).join(',')})&select=id`)).json.length === 0);
}
console.log(`\n${ok} OK, ${falhas} falha(s)`); process.exit(falhas ? 1 : 0);
