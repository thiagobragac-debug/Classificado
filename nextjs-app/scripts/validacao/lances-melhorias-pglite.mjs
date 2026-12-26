// Exercita 20261226180000_lances_melhorias.sql num Postgres em memoria.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/lances-melhorias-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const id = n => `${String(n).repeat(8)}-0000-0000-0000-000000000000`;
const [A, B, C, SEM_EMAIL] = [1, 2, 3, 4].map(id);
const EV = id('e'), L1 = id('a'), L2 = id('b');
await db.exec(`
  create role anon; create role authenticated; create role service_role; create schema auth;
  grant usage on schema auth to anon, authenticated;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
  insert into auth.users values ('${A}', now()), ('${B}', now()), ('${C}', now()), ('${SEM_EMAIL}', null);
  create function public.usuario_bloqueado() returns boolean language sql stable as $$ select auth.uid() = '${C}'::uuid $$;
  create function public.is_valid_bid_amount(n numeric) returns boolean language sql immutable as $$ select n is not null and n <> 'NaN'::numeric and n <> 'Infinity'::numeric and n > 0 $$;
  create table auction_events (id uuid primary key, status text, accepts_bids boolean, step numeric);
  create table auction_lots (id uuid primary key, auction_id uuid, min_bid numeric, current_bid numeric, winner_id uuid);
  create table auction_lot_bids (id uuid primary key default gen_random_uuid(), lot_id uuid, user_id uuid, amount numeric, created_at timestamptz default now());
  create table avisos (evento text, dados jsonb);
  create function public.notify_push_dispatch(p_event text, p_payload jsonb) returns void language sql as $$ insert into public.avisos values (p_event, p_payload) $$;
  create function public.trg_notify_new_bid() returns trigger language plpgsql as $$ begin return new; end $$;
  create trigger notify_push_on_new_bid after insert on auction_lot_bids for each row execute function trg_notify_new_bid();
  create publication supabase_realtime;
  insert into auction_events values ('${EV}', 'live', true, 50);
  insert into auction_lots values ('${L1}', '${EV}', 1000, null, null), ('${L2}', '${EV}', null, null, null);`);
const sql = fs.readFileSync(new URL('../../supabase/migrations/20261226180000_lances_melhorias.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
let falhas = 0;
const reg = (n, ok, extra = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : extra); if (!ok) falhas++; };
const lance = async (uid, v, lote = L1) => {
  await db.query(`select set_config('t.uid', $1, false)`, [uid]);
  return (await db.query(`select place_lot_bid_atomic($1, $2::numeric) r`, [lote, v])).rows[0].r;
};
const recusa = async (nome, uid, v, trecho, lote) => { const r = await lance(uid, v, lote); reg(nome, !r.success && r.error.includes(trecho), JSON.stringify(r)); };
const avisos = async () => (await db.query('select dados from avisos')).rows.map(r => r.dados);

await recusa('sem login', '', 1000, 'Não autenticado');
await recusa('e-mail sem confirmar', SEM_EMAIL, 1000, 'Confirme seu e-mail');
await recusa('conta bloqueada', C, 1000, 'bloqueada');
await recusa('abaixo do inicial', A, 999.99, 'pelo menos 1000');
await recusa('tres casas decimais', A, 1000.001, 'inválido');
await recusa('acima do teto', A, 100000001, 'inválido');
await recusa('NaN', A, 'NaN', 'inválido');
await recusa('Infinity', A, 'Infinity', 'inválido');
reg('primeiro lance igual ao inicial', (await lance(A, 1000)).success);
reg('primeiro lance nao avisa ninguem', (await avisos()).length === 0);
await recusa('nao cobre o proprio lance', A, 1100, 'já tem o maior lance');
await recusa('abaixo do incremento', B, 1049.99, 'pelo menos 1050');
reg('lance no minimo exato', (await lance(B, 1050)).success);
let av = await avisos();
reg('A e avisado de que foi superado', av.length === 1 && av[0].previous_bidder_id === A && Number(av[0].new_amount) === 1050, JSON.stringify(av));
reg('A volta a cobrir', (await lance(A, 1100)).success);
av = await avisos();
reg('agora quem recebe o aviso e B', av.length === 2 && av[1].previous_bidder_id === B, JSON.stringify(av));
reg('lote sem lance inicial aceita R$ 0,01', (await lance(A, 0.01, L2)).success);
reg('vencedor nao fica na tabela publica', (await db.query('select winner_id from auction_lots')).rows.every(r => r.winner_id === null));
await db.exec(`update auction_events set accepts_bids = false`);
await recusa('lances desligados', B, 5000, 'não está aceitando');
await db.exec(`update auction_events set accepts_bids = true, status = 'closed'`);
await recusa('leilao encerrado', B, 5000, 'não está ao vivo');
reg('auction_events no tempo real', (await db.query(`select 1 from pg_publication_tables where tablename = 'auction_events'`)).rows.length === 1);
console.log(falhas ? `${falhas} FALHA(S)` : 'tudo OK');
process.exit(falhas ? 1 : 0);
