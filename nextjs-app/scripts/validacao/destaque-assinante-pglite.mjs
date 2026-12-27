// Regra do banco usada por POST /api/ads/destaque: os gatilhos REAIS de public.ads num
// Postgres em memoria. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/destaque-assinante-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const id = n => `${String(n).repeat(8)}-0000-0000-0000-000000000000`;
const [PRO, GRATIS] = [1, 2].map(id);
const ler = f => fs.readFileSync(new URL(`../../supabase/migrations/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const trecho = (sql, de, ate) => { const i = sql.indexOf(de), j = sql.indexOf(ate, i); if (i < 0 || j < 0) throw new Error('trecho não achado: ' + de); return sql.slice(i, j + ate.length); };
await db.exec(`
  create role anon; create role authenticated; create role service_role; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
  create function public.is_admin() returns boolean language sql stable as $$ select false $$;
  create type ad_status as enum ('draft','pending','active','paused','deleted','expired','rejected');
  create table plans (id uuid primary key, price numeric, is_active boolean, sort_order int, highlight_count int);
  create table user_secrets (id uuid primary key, plan_id text);
  create table ads (id uuid primary key, user_id uuid, status ad_status, featured boolean default false, title_pt text, updated_at timestamptz);
  insert into plans values ('${id('d')}',79,true,2,2),('${id('f')}',0,true,1,0);
  insert into user_secrets values ('${PRO}','${id('d')}'),('${GRATIS}',null);
  insert into ads(id,user_id,status) values ('${id('a')}','${PRO}','active'),('${id('b')}','${PRO}','active'),('${id('c')}','${PRO}','active'),('${id('e')}','${PRO}','pending'),('${id(7)}','${GRATIS}','active');`);
const base = ler('20260826100000_fix_ads_insert_bypass.sql'), cota = ler('20261226140000_recusa_destaque_e_cota.sql');
await db.exec(trecho(base, 'create or replace function public.guard_ad_featured()', 'execute function public.guard_ad_featured();'));
await db.exec(trecho(cota, 'create or replace function public.liberar_destaque_fora_do_ar()', 'execute function public.liberar_destaque_fora_do_ar();'));
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const como = r => db.query(`select set_config('t.role',$1,false), set_config('t.uid',$2,false)`, [r, r === 'service_role' ? '' : PRO]);
const destacar = async (ad, v = true) => { try { await db.query('update ads set featured=$2 where id=$1', [id(ad), v]); return ''; } catch (e) { return e.message; } };

await como('authenticated');
reg('direto pelo navegador é recusado', (await destacar('a')).includes('moderacao'));
await como('service_role');
reg('dentro do limite liga', (await destacar('a')) === '' && (await destacar('b')) === '');
let m = await destacar('c');
reg('acima do limite: mensagem que a rota reconhece', m.includes('destaques simultaneos') && !/limite de 0 /.test(m), m);
reg('religar o que já está ligado não dá erro', (await destacar('a')) === '');
reg('tirar um libera a vaga', (await destacar('a', false)) === '' && (await destacar('c')) === '');
await destacar('c', false);
m = await destacar('e');
reg('pendente: mensagem que a rota reconhece', m.includes('anuncio ativo'), m);
m = await destacar(7);
reg('plano grátis: limite de 0', m.includes('destaques simultaneos') && /limite de 0 /.test(m), m);
await como('authenticated');
await db.query(`update ads set status='deleted' where id='${id('b')}'`);
reg('excluir o anúncio libera a vaga', (await db.query(`select featured from ads where id='${id('b')}'`)).rows[0].featured === false);
console.log(falhas ? `${falhas} FALHA(S)` : 'TUDO OK');
process.exit(falhas ? 1 : 0);
