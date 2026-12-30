// Exercita a migration 20261226140000 num Postgres em memoria (PGlite).
//   PGLITE_DIR=<pasta com node_modules> node scripts/validacao/revisao-areas-logadas-pglite.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.PGLITE_DIR ?? path.join(aqui, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(dir, 'node_modules/@electric-sql/pglite/dist/index.js')).href);
const db = new PGlite();
const U = '11111111-1111-1111-1111-111111111111', ADM = '99999999-9999-9999-9999-999999999999', G = '44444444-4444-4444-4444-444444444444', P = '55555555-5555-5555-5555-555555555555';
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADM}'::uuid $$;
  create type public.ad_status as enum ('draft','pending','active','paused','sold','expired','rejected','deleted');
  create table public.plans (id uuid primary key, max_ads int, price numeric, is_active boolean default true, sort_order int);
  create table public.user_secrets (id uuid primary key, plan_id text);
  create table public.ad_quota_pending (user_id uuid primary key, max_ads int, deadline timestamptz);
  create table public.ads (id serial primary key, uid uuid default gen_random_uuid(), user_id uuid, status public.ad_status default 'pending', featured boolean default false, created_at timestamptz default now(), updated_at timestamptz default now());
  alter table public.ads drop column id; alter table public.ads rename column uid to id;
  create function public.guard_ad_featured() returns trigger language plpgsql as $$ begin
    if auth.uid() is not null and not public.is_admin() then new.featured := old.featured; end if; return new; end $$;
  create trigger guard_ad_featured before update on public.ads for each row execute function public.guard_ad_featured();
  grant usage on schema auth, public to authenticated; grant all on all tables in schema public to authenticated;
  insert into public.plans values ('${G}', 3, 0, true, 1), ('${P}', 15, 79, true, 2);
  insert into public.ads (user_id, status, featured) values ('${U}', 'expired', true), ('${U}', 'active', true);
`);
const sql = fs.readFileSync(path.join(aqui, '../../supabase/migrations/20261226140000_recusa_destaque_e_cota.sql'), 'utf8');
await db.exec(sql); await db.exec(sql); // precisa poder ser reaplicada

let ok = 0, ruim = 0;
const reg = (n, c, e = '') => { if (c) ok++; else ruim++; console.log(c ? 'ok    ' : 'FALHOU', n, c ? '' : JSON.stringify(e)); };
const um = async (q) => (await db.query(q)).rows[0];
const como = async (id, q) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id}',false), set_config('request.jwt.claim.role','authenticated',false)`);
  try { return (await db.query(q)).rows; } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claim.role','',false)`); }
};
let r = (await db.query('select status, featured from public.ads order by status::text')).rows;
reg('destaque preso e liberado, o ativo fica', r.find(x => x.status === 'expired').featured === false && r.find(x => x.status === 'active').featured === true, r);

const novo = async (status, featured = false) => (await um(`insert into public.ads (user_id, status, featured) values ('${U}','${status}',${featured}) returning id`)).id;
let id = await novo('active', true);
r = await como(U, `update public.ads set status='deleted' where id='${id}' returning featured`);
reg('dono exclui e a vaga de destaque e liberada', r[0]?.featured === false, r);
id = await novo('active', true);
r = await como(U, `update public.ads set status='paused' where id='${id}' returning featured`);
reg('pausar nao tira o destaque', r[0]?.featured === true, r);

id = await novo('pending');
r = await como(ADM, `update public.ads set status='rejected', rejection_reason='Foto ilegivel' where id='${id}' returning rejection_reason`);
reg('admin grava o motivo', r[0]?.rejection_reason === 'Foto ilegivel', r);
r = await como(U, `update public.ads set rejection_reason='outro' where id='${id}' returning rejection_reason`);
reg('dono nao altera o motivo', r[0]?.rejection_reason === 'Foto ilegivel', r);
r = await como(U, `update public.ads set status='pending' where id='${id}' returning rejection_reason`);
reg('reenviar limpa o motivo', r[0]?.rejection_reason === null, r);
r = await como(U, `insert into public.ads (user_id, status, rejection_reason) values ('${U}','rejected','x') returning rejection_reason`);
reg('dono nao cria com motivo', r[0]?.rejection_reason === null, r);
let erro = null; try { await como(ADM, `update public.ads set status='rejected', rejection_reason=repeat('a',501) where id='${id}'`); } catch (e) { erro = e.message; }
reg('motivo tem limite de 500', /rejection_reason_tamanho/.test(erro ?? ''), erro);

const cota = async (plano) => {
  await db.exec(`delete from public.ads; delete from public.user_secrets; delete from public.ad_quota_pending;
    insert into public.user_secrets values ('${U}', ${plano ? `'${plano}'` : 'null'});
    insert into public.ad_quota_pending values ('${U}', 3, now() - interval '1 day');
    insert into public.ads (user_id, status, created_at) select '${U}', 'active', now() - n * interval '1 hour' from generate_series(1,5) n;`);
  const n = (await um('select public.enforce_ad_quota_deadlines() n')).n;
  return { n, ativos: Number((await um(`select count(*) c from public.ads where status='active'`)).c), pend: Number((await um('select count(*) c from public.ad_quota_pending')).c) };
};
r = await cota(P); reg('voltou ao plano pago: nada e pausado', r.ativos === 5 && r.pend === 0 && r.n === 1, r);
r = await cota(G); reg('plano gratis: pausa o excedente', r.ativos === 3, r);
r = await cota(null); reg('sem plano: usa o teto do gratis', r.ativos === 3, r);
console.log(`\n${ok} ok, ${ruim} falhas`);
process.exit(ruim ? 1 : 0);
