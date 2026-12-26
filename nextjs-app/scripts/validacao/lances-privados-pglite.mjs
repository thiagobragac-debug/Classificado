// Exercita 20261226110000_lances_sem_identificador_publico.sql num Postgres em
// memoria. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/lances-privados-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', ADM = '99999999-9999-9999-9999-999999999999';
const EV = 'e0000000-0000-0000-0000-000000000000', LOTE = 'a0000000-0000-0000-0000-000000000000';
await db.exec(`
  create role anon; create role authenticated; create schema auth; grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
  insert into auth.users values ('${A}', now()), ('${B}', now()), ('${ADM}', now());
  create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADM}'::uuid $$;
  create function public.is_valid_bid_amount(n numeric) returns boolean language sql as $$ select n > 0 $$;
  create table auction_events (id uuid primary key, status text, accepts_bids boolean, step numeric);
  create table auction_lots (id uuid primary key, auction_id uuid, min_bid numeric, current_bid numeric, winner_id uuid);
  create table auction_lot_bids (id uuid primary key default gen_random_uuid(), lot_id uuid, user_id uuid, amount numeric, created_at timestamptz default now());
  create table auctions (id uuid primary key, winner_id uuid);
  create table auction_bids (id uuid primary key default gen_random_uuid(), auction_id uuid, user_id uuid, amount numeric);
  alter table auction_lot_bids enable row level security; alter table auction_bids enable row level security;
  create policy "Lances de lote são públicos" on auction_lot_bids for select using (true);
  create policy "Bids are public" on auction_bids for select using (true);
  insert into auction_events values ('${EV}', 'live', true, 10);
  insert into auction_lots values ('${LOTE}', '${EV}', 100, null, '${A}');
  insert into auction_bids (user_id, amount) values ('${A}', 5);
  grant select on all tables in schema public to anon, authenticated;`);
const sql = fs.readFileSync(new URL('../../supabase/migrations/20261226110000_lances_sem_identificador_publico.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
let falhas = 0;
const reg = (n, ok) => { console.log(ok ? 'OK   ' : 'FALHA', n); if (!ok) falhas++; };
const como = async (uid, q) => { await db.exec(`select set_config('t.uid', '${uid}', false); set role ${uid ? 'authenticated' : 'anon'}`); try { return (await db.query(q)).rows; } finally { await db.exec('reset role'); } };
const lance = async (uid, v) => (await como(uid, `select place_lot_bid_atomic('${LOTE}', ${v}) r`))[0].r.success;
reg('lance de A aceito', await lance(A, 110));
reg('lance baixo de B recusado', !(await lance(B, 115)));
reg('lance de B aceito', await lance(B, 200));
const lote = (await como('', 'select * from auction_lots'))[0];
reg('visitante ve o valor e nao o vencedor', Number(lote.current_bid) === 200 && lote.winner_id === null);
for (const t of ['auction_lot_bids', 'auction_bids']) reg(`visitante nao le ${t}`, (await como('', `select * from ${t}`)).length === 0);
const deA = await como(A, 'select * from auction_lot_bids');
reg('A ve so o proprio lance', deA.length === 1 && deA[0].user_id === A);
reg('admin ve todos e acha o vencedor', (await como(ADM, 'select * from auction_lot_bids')).length === 2 && (await como(ADM, `select user_id from auction_lot_bids where lot_id='${LOTE}' and amount=200`))[0].user_id === B);
process.exit(falhas ? 1 : 0);
