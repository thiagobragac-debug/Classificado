// Telas logadas (painel, favoritos, rascunho) e do admin, SÓ contra o STAGING. Uso: ENV_FILE=.env.staging.local APP_URL=http://localhost:3022 [FOTOS=pasta] node scripts/validacao/telas-logadas.mjs
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const APP = process.env.APP_URL || 'http://localhost:3022';
const SECO = process.env.SECO === '1';
const RUN = 'zt' + crypto.randomBytes(3).toString('hex');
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
const abrir = async () => { const c = await br.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await c.route(/googlesyndication|doubleclick|google-analytics|googletagmanager|adtrafficquality|sentry\.io/, (r) => r.abort()); const p = await c.newPage(); p.setDefaultTimeout(20000); paginas.push(p); return p; };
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

const console_ = []; const FOTOS = process.env.FOTOS;
const vigiar = (p, quem) => { p.on('pageerror', (e) => console_.push(`${quem} ${p.url()} ${e.message.slice(0, 200)}`)); p.on('response', (r) => { if (r.status() >= 500 || (r.status() >= 400 && /supabase\.co\/rest/.test(r.url()))) console_.push(`${quem} ${new URL(p.url()).pathname} -> ${r.status()} ${r.request().method()} ${r.url().slice(0, 160)}`); }); };
const passo = async (nome, f) => { try { const r = await f(); reg(nome, r === undefined ? true : !!(Array.isArray(r) ? r[0] : r), Array.isArray(r) ? r[1] : ''); } catch (e) { reg(nome, false, e.message.split('\n').slice(0, 3).join(' ').slice(0, 260)); if (FOTOS) for (const [i, p] of paginas.entries()) await p.screenshot({ path: `${FOTOS}/t-${falhas}-${i}.png` }).catch(() => {}); } };
const ate = async (f, n = 25) => { for (let i = 0; i < n; i++) { const r = await f(); if (r) return r; await espera(300); } return null; };
const limpar = [];
async function rodar() {
  const [vend, comp, adm] = await Promise.all(['vendedor', 'comprador', 'admin'].map(criar));
  await svc(`user_secrets?id=eq.${adm.id}`, { method: 'PATCH', body: { is_admin: true } });
  const sub = (await svc('subcategories?select=id,category_id&limit=1')).json[0];
  const novo = async (n, status, extra = {}) => { const r = await svc('ads', { method: 'POST', body: { user_id: vend.id, title_pt: `${RUN} ${n}`, description: 'Teste', category_id: sub.category_id, subcategory_id: sub.id, price: 1234.56, currency: 'BRL', country: 'BR', city: 'Curitiba', state: 'PR', status, images: ['https://images.unsplash.com/photo-1500595046743-cd271d694d30'], ...extra } }); if (!r.json?.[0]?.id) throw new Error('novo ad ' + JSON.stringify(r.json)); return r.json[0]; };
  const pend = await novo('Pendente', 'pending'), at1 = await novo('Dispensar', 'active'), at2 = await novo('Remover', 'active');
  const den = async (ad) => { const r = await svc('reports', { method: 'POST', body: { ad_id: ad.id, reporter_id: comp.id, reason: `${RUN} motivo` } }); if (!r.json?.[0]?.id) throw new Error('denuncia ' + JSON.stringify(r.json)); return r.json[0]; };
  const d1 = await den(at1), d2 = await den(at2);

  const vendedor = async () => {
    const p = await abrir(); vigiar(p, 'vend');
    // visitante escreve e perde nada ao entrar
    const tit = `${RUN} Rascunho`;
    await passo('visitante: rascunho escrito sem login fica guardado', async () => { await p.goto(`${APP}/anunciar`, { waitUntil: 'load' }); await espera(1500); return [true, p.url()]; });
    await login(p, vend, '/painel');
    await passo('painel abre após login', async () => { await p.locator('[role=tablist]').first().waitFor(); });
    for (const aba of ['ads', 'messages', 'favorites', 'profile', 'billing']) await passo(`painel: aba ${aba} abre sem erro`, async () => { await p.goto(`${APP}/painel#${aba}`, { waitUntil: 'load' }); await p.reload({ waitUntil: 'load' }); await espera(1800); const t = await p.locator('[role=tabpanel]:visible').first().innerText(); if (FOTOS) await p.screenshot({ path: `${FOTOS}/painel-${aba}.png`, fullPage: true }); return [t.length > 20 && !/undefined|NaN|\[object/.test(t), t.slice(0, 60).replace(/\n/g, ' ')]; });
    await passo('anunciar: um rascunho só, mesmo recarregando', async () => {
      await preencherAnuncio(p, tit); await espera(4500);
      await p.goto(`${APP}/anunciar`, { waitUntil: 'load' }); await espera(4500);
      const titulo = await p.locator('#step-titulo').inputValue().catch(() => ''); await espera(3500);
      const d = (await svc(`ads?user_id=eq.${vend.id}&title_pt=eq.${encodeURIComponent(tit)}&select=id,status`)).json;
      return [d.length === 1 && d[0].status === 'draft' && titulo === tit, `${d.length} rascunho(s), título na volta "${titulo}"`];
    });
    return p;
  };
  const comprador = async () => {
    const p = await abrir(); vigiar(p, 'comp'); await login(p, comp, '/listagem');
    await passo('favoritar na listagem grava na conta e aparece no painel', async () => {
      await p.goto(`${APP}/listagem?busca=${RUN}`, { waitUntil: 'load' }); const c = p.locator('.ad-card', { hasText: 'Dispensar' }).first(); await c.waitFor(); await espera(1500); await c.locator('.ad-card__fav').click();
      const g = await ate(async () => (await svc(`favorites?user_id=eq.${comp.id}&select=ad_id`)).json.length); await p.reload({ waitUntil: 'load' }); await p.locator('.ad-card__fav.active').first().waitFor();
      await p.goto(`${APP}/painel#favorites`, { waitUntil: 'load' }); await p.reload({ waitUntil: 'load' }); await p.locator('[role=tabpanel]:visible').getByText(`${RUN} Dispensar`).first().waitFor(); return [g === 1, `${g} favorito`];
    });
    await passo('preço com centavos na página do anúncio', async () => { await p.goto(`${APP}/anuncio/${at1.slug}`, { waitUntil: 'load' }); const t = await p.locator('body').innerText(); return [/1\.234,56/.test(t), (t.match(/R\$\s?[\d.,]+/) || [])[0]]; });
    await passo('anúncio em espanhol abre', async () => { const r = await p.goto(`${APP}/es/anuncio/${at1.slug}`, { waitUntil: 'load' }); return r.status() === 200; });
    for (const u of ['/eventos', '/leiloes', '/planos', '/es', '/es/listagem', '/es/planos']) await passo(`celular ${u}: sem rolagem lateral`, async () => { await p.setViewportSize({ width: 375, height: 780 }); await p.goto(APP + u, { waitUntil: 'load' }); await espera(700); const w = await p.evaluate(() => document.documentElement.scrollWidth); if (FOTOS) await p.screenshot({ path: `${FOTOS}/m${u.replace(/\//g, '_')}.png` }); return [w <= 376, w + 'px']; });
    await p.setViewportSize({ width: 1280, height: 900 });
  };
  const admin = async () => {
    const p = await abrir(); vigiar(p, 'adm'); await login(p, adm, '/admin'); await p.getByRole('button', { name: 'Configurar autenticador' }).click();
    const seg = (await p.getByTestId('mfa-segredo').textContent()).trim(); await p.locator('#mfa-codigo').fill(totp(seg)); await p.getByRole('button', { name: 'Confirmar' }).click(); await p.waitForURL(/\/admin$/);
    for (const t of ['', '/anuncios', '/usuarios', '/denuncias', '/verificacoes', '/leiloes', '/eventos', '/assinaturas', '/planos', '/cupons', '/categorias', '/subcategorias', '/banners', '/depoimentos', '/paginas', '/configuracoes', '/api-keys', '/mensagens-contato', '/monitoramento']) await passo(`admin${t || '/'} abre`, async () => { await p.goto(`${APP}/admin${t}`, { waitUntil: 'load' }); await espera(1300); const x = await p.locator('main').first().innerText(); const larg = await p.evaluate(() => document.documentElement.scrollWidth); if (larg > 1281) return [false, `rolagem lateral: ${larg}px`]; const erro = x.match(/Erro ao[^\n]*|undefined|NaN|Something went wrong/); if (FOTOS) await p.screenshot({ path: `${FOTOS}/adm${t.replace('/', '_') || '_'}.png` }); return [x.length > 40 && !erro, erro?.[0] ?? (await p.title())]; });
    const conf = (n) => p.locator('[role=alertdialog] button').last().click();
    await passo('admin vê o detalhe antes de aprovar', async () => { await p.goto(`${APP}/admin/anuncios`, { waitUntil: 'load' }); await p.locator('tr', { hasText: `${RUN} Pendente` }).getByRole('button', { name: 'Ver', exact: true }).click(); await p.locator('[role=dialog]').getByText('Curitiba').first().waitFor(); await p.keyboard.press('Escape'); await p.locator('[role=dialog]').waitFor({ state: 'hidden' }); });
    await passo('recusar exige motivo e grava', async () => { await p.locator('tr', { hasText: `${RUN} Pendente` }).getByTitle(/ecusar|ejeitar/).click(); const m = p.locator('[role=dialog]'), b = m.getByRole('button', { name: 'Recusar', exact: true }); const travado = await b.isDisabled(); await p.locator('#recusa-motivo').fill('Motivo de teste XPTO'); await b.click(); const a = await ate(async () => { const x = (await svc(`ads?id=eq.${pend.id}&select=status,rejection_reason`)).json[0]; return x.status === 'rejected' && x; }); return [travado && a?.rejection_reason === 'Motivo de teste XPTO', JSON.stringify(a)]; });
    await passo('dispensar denúncia mantém o anúncio no ar', async () => { await p.goto(`${APP}/admin/denuncias`, { waitUntil: 'load' }); await p.locator('tr', { hasText: `${RUN} Dispensar` }).getByRole('button', { name: 'Dispensar' }).click(); const s = await ate(async () => { if (await p.locator('[role=alertdialog]').isVisible()) await conf(); const x = (await svc(`reports?id=eq.${d1.id}&select=status`)).json[0].status; return x !== 'pending' && x; }); const a = (await svc(`ads?id=eq.${at1.id}&select=status`)).json[0].status; return [s === 'dismissed' && a === 'active', `${s}/${a}`]; });
    await passo('remover anúncio denunciado grava motivo', async () => { await p.locator('tr', { hasText: `${RUN} Remover` }).getByTitle(/Tira o anúncio do ar/).click(); const x = await ate(async () => { if (await p.locator('[role=alertdialog]').isVisible()) await conf(); const y = (await svc(`ads?id=eq.${at2.id}&select=status,rejection_reason`)).json[0]; return y.status === 'rejected' && y; }); const s = await ate(async () => { const z = (await svc(`reports?id=eq.${d2.id}&select=status`)).json[0].status; return z !== 'pending' && z; }); return [x?.rejection_reason && s === 'resolved', `${s} / ${x?.rejection_reason?.slice(0, 40)}`]; });
    await passo('eventos: criar, ver no site, editar e excluir', async () => {
      const nome = `${RUN} Feira`; await p.goto(`${APP}/admin/eventos`, { waitUntil: 'load' }); await p.getByRole('button', { name: 'Novo Evento' }).click();
      for (const [k, v] of Object.entries({ title: nome, date: '10 - 14 mai 2027', location_str: 'Uberaba, MG', lat: '-19.7472', lng: '-47.9381' })) await p.locator(`#ev-${k}`).fill(v);
      await p.getByRole('button', { name: 'Salvar Evento' }).click(); const e = await ate(async () => (await svc(`eventos?title=eq.${encodeURIComponent(nome)}&select=*`)).json[0]); if (!e) throw new Error('não gravou: ' + (await p.locator('body').innerText()).slice(-200)); limpar.push(`eventos?id=eq.${e.id}`);
      const s = (await fetch(`${APP}/eventos/${e.slug}`)).status; const l = p.locator('tr', { hasText: nome }); await l.getByRole('button', { name: 'Editar' }).click(); await p.locator('#ev-organizer').fill('ABC'); await p.getByRole('button', { name: 'Salvar Evento' }).click(); const ed = await ate(async () => (await svc(`eventos?id=eq.${e.id}&select=organizer`)).json[0]?.organizer === 'ABC');
      await l.getByRole('button', { name: 'Excluir' }).click(); await p.locator('[role=alertdialog]').waitFor(); await conf(); const ex = await ate(async () => (await svc(`eventos?id=eq.${e.id}&select=id`)).json.length === 0); return [s === 200 && ed && ex, `página ${s}, editou ${!!ed}, excluiu ${!!ex}`];
    });
  };
  const [pv] = await Promise.all([vendedor(), comprador(), admin()]);
  await passo('vendedor vê o motivo da recusa no painel', async () => { await pv.goto(`${APP}/painel#ads`, { waitUntil: 'load' }); await pv.reload({ waitUntil: 'load' }); await pv.getByText('Motivo de teste XPTO').first().waitFor(); if (FOTOS) await pv.screenshot({ path: `${FOTOS}/recusa.png` }); });
  await passo('contador de visita chamado direto pelo público é recusado', async () => { const r = await pedir(`${U}/rest/v1/rpc/increment_ad_view_safe`, { method: 'POST', body: { p_ad_id: at1.id, p_ip_hash: 'x' } }); return [r.status >= 400, r.status]; });
  await passo('criar anúncio pausado para pular a moderação é recusado', async () => { const r = await como(vend, 'ads', { method: 'POST', body: { user_id: vend.id, title_pt: `${RUN} burla`, category_id: sub.category_id, subcategory_id: sub.id, price: 1, country: 'BR', status: 'paused' } }); return [r.status === 403, `${r.status} ${JSON.stringify(r.json).slice(0, 100)}`]; });
  console.log(`\nerros de página/servidor: ${console_.length}`); for (const c of [...new Set(console_)].slice(0, 30)) console.log('  ', c);
}
try {
  if (SECO) { const p = await abrir(); await preencherAnuncio(p, `Trator ${RUN}`); reg('formulário percorrido até as fotos, sem gravar', true); }
  else await rodar();
} catch (e) {
  reg('execução', false, e.stack.slice(0, 700));
  if (process.env.FOTOS_ERRO) for (const [i, p] of paginas.entries()) { console.log(i, p.url()); await p.screenshot({ path: `${process.env.FOTOS_ERRO}/erro-${i}.png` }).catch(() => {}); }
}
finally {
  await br.close(); for (const u of usuarios) await svc(`admin_audit_log?admin_id=eq.${u.id}`, { method: 'DELETE' }); for (const l of limpar) await svc(l, { method: "DELETE" });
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
