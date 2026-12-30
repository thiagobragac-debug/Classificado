// Exercita a migration 20261226135000 inteira num Postgres em memoria (PGlite).
//   PGLITE_DIR=<pasta com node_modules> node scripts/validacao/revisao-seguranca-pglite.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.PGLITE_DIR ?? path.join(aqui, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(dir, 'node_modules/@electric-sql/pglite/dist/index.js')).href);
const db = new PGlite();
const U = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', V = '33333333-3333-3333-3333-333333333333';

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  create function public.is_admin() returns boolean language sql stable as $$ select false $$;
  create type public.ad_status as enum ('draft','pending','active','paused','expired','rejected','deleted');
  create type public.message_status as enum ('sent','read'); create type public.report_status as enum ('pending','resolved','dismissed');
  create type public.report_severity as enum ('low','high'); create type public.auction_status as enum ('scheduled','live','ended');
  create table public.user_secrets (id uuid primary key, is_blocked boolean default false);
  create table public.profiles (id uuid primary key, name text, plan_id text, subscription_status text, plan_expires_at timestamptz);
  create table public.ads (id uuid primary key default gen_random_uuid(), user_id uuid, title_pt text, status public.ad_status default 'pending', slug text not null, views_count int default 0, created_at timestamptz default now(), updated_at timestamptz default now(), expires_at timestamptz);
  create table public.messages (id serial primary key, sender_id uuid, content text, status public.message_status default 'sent', created_at timestamptz default now(), read_at timestamptz);
  create table public.reports (id serial primary key, reporter_id uuid, reason text, status public.report_status default 'pending', severity public.report_severity default 'low', resolved_at timestamptz, created_at timestamptz default now());
  create table public.verification_requests (id serial primary key, user_id uuid, document_front text, document_back text, selfie text, status text default 'pending', reason text, created_at timestamptz default now(), updated_at timestamptz default now());
  create table public.seller_reviews (id serial primary key, reviewer_id uuid);
  create table public.auctions (id serial primary key, ad_id uuid, current_bid numeric, winner_id uuid, status public.auction_status default 'scheduled', created_at timestamptz default now());
  create table public.auction_bids (id serial primary key, user_id uuid); create table public.auction_lot_bids (id serial primary key, user_id uuid);
  create table public.ad_views_daily (ad_id uuid, view_date date, views_count int, primary key (ad_id, view_date));
  create table public.ad_view_debounce (ad_id uuid, ip_hash text, viewed_at timestamptz default now(), primary key (ad_id, ip_hash));
  create function public.increment_ad_views(p_id uuid) returns void language sql as $$ select $$;
  create function public.increment_ad_view_safe(p_ad_id uuid) returns void language sql as $$ select $$;
  create function public.increment_ad_view_safe(p_ad_id uuid, p_ip_hash text) returns boolean language plpgsql security definer set search_path to 'public' as $$ begin
    insert into ad_view_debounce(ad_id, ip_hash) values (p_ad_id, p_ip_hash) on conflict do nothing; if not found then return false; end if;
    update ads set views_count = views_count + 1 where id = p_ad_id; return true; end $$;
  create function public.set_ads_slug() returns trigger language plpgsql as $$ begin if new.slug is null then new.slug := 'gerado-' || substr(new.id::text,1,8); end if; return new; end $$;
  create trigger ads_set_slug before insert on public.ads for each row execute function public.set_ads_slug();
  create function public.check_message_rate_limit() returns trigger language plpgsql as $$ begin
    if (select count(*) from public.messages where sender_id = new.sender_id and created_at >= now() - interval '1 hour') >= 3 then raise exception 'Rate limit exceeded'; end if; return new; end $$;
  create trigger enforce_message_rate_limit before insert on public.messages for each row execute function public.check_message_rate_limit();
  create function public.lance() returns void language sql security definer as $$ insert into public.auction_lot_bids(user_id) values (auth.uid()) $$;
  create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid(), created_at timestamptz default now());
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  grant all on all tables in schema public to authenticated, service_role; grant all on all tables in schema storage to authenticated;
  grant insert on public.reports to anon; revoke select on public.profiles from authenticated;
  grant select (id, name, plan_id, subscription_status, plan_expires_at) on public.profiles to anon, authenticated;
  grant usage on all sequences in schema public to anon, authenticated;
`);
for (const t of ['ads','messages','reports','verification_requests','seller_reviews','auctions','auction_bids','auction_lot_bids'])
  await db.exec(`alter table public.${t} enable row level security; create policy p on public.${t} for all using (true) with check (true);`);
await db.exec(`alter table storage.objects enable row level security;
  create policy i on storage.objects for insert with check (true); create policy u on storage.objects for update using (owner = auth.uid()); create policy d on storage.objects for delete using (owner = auth.uid());
  insert into public.user_secrets values ('${U}', false), ('${B}', true), ('${V}', false); insert into public.profiles(id, name) values ('${U}', 'x');`);

const sql = fs.readFileSync(path.join(aqui, '../../supabase/migrations/20261226135000_revisao_seguranca_e_limites.sql'), 'utf8');
await db.exec(sql); await db.exec(sql); // duas vezes: precisa poder ser reaplicada

let ok = 0, ruim = 0;
const reg = (n, c, e = '') => { if (c) ok++; else ruim++; console.log(c ? 'ok  ' : 'FALHOU', n, c ? '' : e); };
const como = async (uid, q, role = uid ? 'authenticated' : 'anon') => {
  await db.exec(`select set_config('request.jwt.claim.sub','${uid ?? ''}',false), set_config('request.jwt.claim.role','${role}',false); set role ${role};`);
  try { return { rows: (await db.query(q)).rows }; } catch (e) { return { erro: e.message }; } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false), set_config('request.jwt.claim.role','',false);`); }
};
const passa = async (n, u, q, r) => { const x = await como(u, q, r); reg(n, !x.erro, x.erro); return x.rows; };
const recusa = async (n, u, q, trecho, r) => { const x = await como(u, q, r); reg(n, !!x.erro && x.erro.includes(trecho), x.erro ?? 'passou'); };
const v = async (q) => Object.values((await db.query(q)).rows[0])[0];

for (const s of ['paused', 'active', 'expired', 'rejected', 'deleted'])
  await recusa(`anuncio nao nasce ${s}`, U, `insert into public.ads(user_id,title_pt,status,slug) values ('${U}','t','${s}','x')`, s === 'x' ? '' : 'moderacao');
await passa('anuncio pendente com campos forjados e aceito', U, `insert into public.ads(user_id,title_pt,status,slug,created_at,expires_at,views_count) values ('${U}','t','pending','meu-slug','2099-01-01','2099-01-01',9999)`);
await passa('rascunho sem slug e aceito', U, `insert into public.ads(user_id,title_pt,status) values ('${U}','r','draft')`);
reg('datas, visitas e slug foram refeitos', await v(`select (created_at < now() + interval '1 min' and expires_at is null and views_count = 0 and slug like 'gerado-%') from public.ads where title_pt='t'`));
await passa('servidor (service_role) cria ativo', null, `insert into public.ads(user_id,title_pt,status,slug) values ('${U}','api','active','s-api')`, 'service_role');

for (let i = 0; i < 3; i++) await passa(`mensagem ${i + 1} com data antiga`, U, `insert into public.messages(sender_id,content,created_at,read_at) values ('${U}','oi','2000-01-01','2000-01-01')`);
await recusa('4a mensagem com data antiga cai no limite', U, `insert into public.messages(sender_id,content,created_at) values ('${U}','oi','2000-01-01')`, 'Rate limit');
reg('mensagem nasce nao lida', (await v(`select count(*)::int from public.messages where read_at is not null`)) === 0);
await passa('denuncia anonima com campos forjados', null, `insert into public.reports(reason,created_at,status,severity,resolved_at) values ('r','2000-01-01','dismissed','high',now())`);
reg('denuncia entrou pendente, baixa e com data de agora', await v(`select status='pending' and severity='low' and resolved_at is null and created_at > now() - interval '1 min' from public.reports`));

await recusa('leilao com lance inventado', U, `insert into public.auctions(current_bid) values (999)`, 'sistema de lances');
await recusa('leilao com vencedor inventado', U, `insert into public.auctions(winner_id) values ('${V}')`, 'sistema de lances');
await passa('leilao comum entra', U, `insert into public.auctions(status) values ('live')`);
reg('leilao nasce agendado', (await v(`select status::text from public.auctions`)) === 'scheduled');

await recusa('verificacao com endereco externo', U, `insert into public.verification_requests(user_id,document_front,document_back,selfie) values ('${U}','https://golpe','${U}/b','${U}/c')`, 'pelo site');
await passa('verificacao com aprovacao forjada e aceita', U, `insert into public.verification_requests(user_id,document_front,document_back,selfie,status) values ('${U}','${U}/a','${U}/b','${U}/c','approved')`);
reg('...mas entra pendente', (await v(`select status from public.verification_requests`)) === 'pending');
await recusa('segundo pedido em analise', U, `insert into public.verification_requests(user_id,document_front,document_back,selfie) values ('${U}','${U}/a','${U}/b','${U}/c')`, 'em analise');

await recusa('bloqueado nao cria anuncio', B, `insert into public.ads(user_id,title_pt,status) values ('${B}','b','draft')`, 'row-level security');
await recusa('bloqueado nao manda mensagem', B, `insert into public.messages(sender_id,content) values ('${B}','oi')`, 'row-level security');
await recusa('bloqueado nao da lance pela funcao', B, `select public.lance()`, 'bloqueada');
await passa('usuario comum da lance', U, `select public.lance()`);
const upd = await como(B, `update public.ads set title_pt='x' returning id`); reg('bloqueado nao altera anuncio', !upd.erro && upd.rows.length === 0, JSON.stringify(upd));

const AD = await v(`select id from public.ads where title_pt='api'`);
await recusa('visitante nao chama a versao com hash', null, `select public.increment_ad_view_safe('${AD}','abc')`, 'permission denied');
await recusa('visitante nao chama increment_ad_views', null, `select public.increment_ad_views('${AD}')`, 'permission denied');
for (let i = 0; i < 5; i++) await como(null, `select public.increment_ad_view_safe('${AD}')`);
reg('5 chamadas seguidas contam 1 visita', (await v(`select views_count from public.ads where id='${AD}'`)) === 1 && (await v(`select views_count from public.ad_views_daily`)) === 1);
await passa('servidor conta visita', null, `select public.increment_ad_view_safe('${AD}','abc')`, 'service_role');

await recusa('visitante nao le o plano do perfil', null, `select plan_expires_at from public.profiles`, 'permission denied');
await passa('visitante le o nome do perfil', null, `select name from public.profiles`);

await passa('19 envios de avatar', U, `insert into storage.objects(bucket_id,name) select 'avatars','${U}/'||g from generate_series(1,19) g`);
await passa('20o envio', U, `insert into storage.objects(bucket_id,name) values ('avatars','${U}/20')`);
await recusa('21o envio na mesma hora', U, `insert into storage.objects(bucket_id,name) values ('avatars','${U}/21')`, 'row-level security');
await passa('foto de anuncio tem teto proprio', U, `insert into storage.objects(bucket_id,name) values ('ad-images','${U}/1')`);
await recusa('bloqueado nao envia arquivo', B, `insert into storage.objects(bucket_id,name) values ('avatars','${B}/1')`, 'row-level security');
const troca = await como(U, `update storage.objects set name='outra' where bucket_id='ad-images' returning id`); reg('nao troca foto de anuncio', !troca.erro && troca.rows.length === 0, JSON.stringify(troca));
const apaga = await como(U, `delete from storage.objects where bucket_id='ad-images' returning id`); reg('apaga a propria foto', apaga.rows?.length === 1, JSON.stringify(apaga));
const alheio = await como(V, `select * from storage.objects`); reg('nao lista arquivo dos outros', alheio.rows?.length === 0, JSON.stringify(alheio));

console.log(`\n${ok} ok, ${ruim} falharam`); process.exit(ruim ? 1 : 0);
