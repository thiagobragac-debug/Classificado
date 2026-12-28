// Exercita 20261228130000 (bloqueado some do site), 20261228140000 (rotinas diárias) e
// 20261228150000 (avisos ao admin) num Postgres em memória. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-4-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const mig = n => fs.readFileSync(new URL(`../../supabase/migrations/${n}`, import.meta.url), 'utf8');
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const A = '11111111-0000-0000-0000-000000000000', B = '22222222-0000-0000-0000-000000000000', ADM = '33333333-0000-0000-0000-000000000000';

await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema vault; create schema net; create schema cron;
  create type ad_status as enum ('active','paused');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  create table profiles (id uuid primary key);
  create table user_secrets (id uuid primary key, is_blocked boolean default false, is_admin boolean default false);
  create function is_admin() returns boolean language sql stable security definer as $$ select coalesce((select is_admin from public.user_secrets where id = auth.uid()), false) $$;
  create table ads (id serial primary key, user_id uuid, status ad_status default 'active', category_id text, city text, country text);
  create table auctions (status text);
  alter table ads enable row level security; alter table profiles enable row level security; alter table user_secrets enable row level security;
  create policy "Users can view their own secrets" on user_secrets for select using (id = (select auth.uid()));
  create policy "Active ads are viewable by everyone" on ads for select using ((status = 'active' and not exists (select 1 from user_secrets us where us.id = ads.user_id and us.is_blocked)) or user_id = (select auth.uid()) or is_admin());
  create policy "Public profiles are viewable by everyone" on profiles for select using (not exists (select 1 from user_secrets us where us.id = profiles.id and us.is_blocked) or id = (select auth.uid()) or is_admin());
  grant select on ads, profiles, user_secrets to anon, authenticated;
  insert into profiles values ('${A}'), ('${B}'), ('${ADM}');
  insert into user_secrets values ('${A}', true, false), ('${B}', false, false), ('${ADM}', false, true);
  insert into ads (user_id, category_id, city, country) select case when g <= 3 then '${A}'::uuid else '${B}'::uuid end, 'cat-bovinos', case when g <= 3 then 'So do bloqueado' else 'Outra' end, 'Brasil' from generate_series(1, 1200) g;`);
const como = async (papel, uid, q) => { await db.query(`select set_config('t.uid', $1, false)`, [uid]); await db.exec(`set role ${papel}`); try { return await um(q); } finally { await db.exec('reset role'); } };
const anuncios = `select count(*)::int from ads where user_id = '${A}'`, perfil = `select count(*)::int from profiles where id = '${A}'`;

reg('antes: visitante via os anúncios do bloqueado (defeito)', await como('anon', '', anuncios) === 3);
const s1 = mig('20261228130000_bloqueado_some_do_site.sql');
await db.exec(s1); await db.exec(s1);
reg('visitante não vê anúncios nem perfil', await como('anon', '', anuncios) === 0 && await como('anon', '', perfil) === 0);
reg('outro usuário não vê', await como('authenticated', B, anuncios) === 0 && await como('authenticated', B, perfil) === 0);
reg('o próprio e o admin veem', await como('authenticated', A, anuncios) === 3 && await como('authenticated', ADM, anuncios) === 3 && await como('authenticated', ADM, perfil) === 1);
reg('os demais anúncios continuam', await como('anon', '', 'select count(*)::int from ads') === 1197);
const t0 = performance.now(); for (let i = 0; i < 10; i++) await como('anon', '', 'select count(*)::int from ads');
console.log(`      contagem de 1.200 anúncios: ${((performance.now() - t0) / 10).toFixed(1)} ms`);
const st = await como('anon', '', 'select get_platform_stats()');
reg('totais da home descontam', st.total_ads === 1197 && st.total_cities === 1 && st.total_sellers === 2, st);
reg('contagem por categoria e país descontam', Number(await como('anon', '', 'select total from get_category_counts()')) === 1197 && Number(await como('anon', '', 'select total from get_country_counts()')) === 1197);
await db.exec(`update user_secrets set is_blocked = false`);
reg('desbloqueado volta', await como('anon', '', anuncios) === 3);

// ── rotinas ──
await db.exec(`create table webhook_failures (gateway text, event_type text, reason text, details jsonb);
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  create table net._http_response (id bigint, status_code int, content text, timed_out boolean, error_msg text);
  create table net.pedidos (id bigserial, url text, headers jsonb);
  create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.pedidos (url, headers) values (url, headers) returning id $$;`);
const s2 = mig('20261228140000_rotinas_diarias_no_banco.sql');
await db.exec(s2); await db.exec(s2);
const passo = () => db.query('select executar_rotinas_diarias()');
const responde = (status, corpo = '{}') => db.query(`insert into net._http_response select max(id), $1, $2, false, null from net.pedidos`, [status, corpo]);
const pedidos = () => um('select count(*)::int from net.pedidos');
reg('sem segredo: erro visível', await passo().then(() => false, e => /cron_secret/.test(e.message)));
await db.exec(`insert into vault.decrypted_secrets values ('cron_secret', 'x')`);
await passo(); await passo();
reg('uma chamada por vez', await pedidos() === 1);
const p1 = (await db.query('select * from net.pedidos')).rows[0];
reg('endereço e credencial', p1.url === 'https://tauze-class.onrender.com/api/internal/expire-stale-subscriptions' && p1.headers.Authorization === 'Bearer x', p1);
await responde(200); await passo();
reg('segue para a próxima', (await um('select url from net.pedidos order by id desc limit 1')).endsWith('enforce-ad-quota-deadlines'));
await responde(503); await passo(); await responde(503); await passo(); await responde(503); await passo();
reg('três tentativas, registra a falha e segue', await um(`select count(*)::int from webhook_failures where reason = 'rotina_nao_concluida'`) === 1 && (await um('select url from net.pedidos order by id desc limit 1')).endsWith('reconcile-promo-pricing'));
await responde(200, '{"processed":2,"falhas":1}'); await passo();
reg('200 com itens falhos é registrado', await um(`select count(*)::int from webhook_failures where reason = 'itens_com_falha'`) === 1);
await db.exec(`update rotinas_diarias set chamada_em = now() - interval '11 minutes' where request_id is not null`); await passo();
reg('sem resposta em 10 min: tenta de novo', await um(`select tentativas from rotinas_diarias where rota = 'enforce-plan-expiration'`) === 2);
for (let i = 0; i < 4; i++) { await responde(200); await passo(); }
const total = await pedidos(); await passo(); await passo();
reg('concluído o dia, não chama mais', await pedidos() === total && await um(`select count(*)::int from rotinas_diarias where sucesso_em is not null`) === 6, total);
await db.exec(`update rotinas_diarias set dia = dia - 1`); await passo();
reg('no dia seguinte recomeça', await pedidos() === total + 1);
reg('visitante não executa nem lê', await como('anon', '', 'select executar_rotinas_diarias()').then(() => false, () => true) && await como('anon', '', 'select count(*) from rotinas_diarias').then(() => false, () => true));

// ── avisos ao admin ──
await db.exec(`alter table profiles add name text, add display_name text, add city text, add state text, add created_at timestamptz default now() - interval '30 days';
  update profiles set created_at = now() - interval '30 days';
  alter type ad_status add value 'pending';`);
await db.exec(`alter table ads add title_pt text, add created_at timestamptz default now(), add updated_at timestamptz;
  create table reports (reason text, status text, created_at timestamptz default now());
  create table verification_requests (user_id uuid, status text, created_at timestamptz default now());
  create table contact_messages (name text, subject text, created_at timestamptz default now(), resolved_at timestamptz, replied_at timestamptz);`);
const s3 = mig('20261228150000_avisos_para_o_admin.sql');
await db.exec(s3); await db.exec(s3);
const avisos = () => um("select count(*)::int from net.pedidos where url like '%/notify-admin'");
const avisar = () => db.query('select avisar_admin()');
await avisar(); reg('nada novo nem pendente: não acorda o site', await avisos() === 0);
await db.exec(`insert into reports values ('fraude', 'pending', now() - interval '3 days')`);
await avisar(); reg('pendência antiga: lembra', await avisos() === 1);
await db.exec('update avisos_admin set ate = now()'); await avisar();
reg('lembrete só uma vez por dia', await avisos() === 1);
await db.exec(`insert into profiles (id, name, city, created_at) values (gen_random_uuid(), 'Ana', 'Uberaba', now() + interval '1 second'); insert into ads (user_id, status, title_pt, created_at) values ('${B}', 'pending', 'Mini bode', now() + interval '1 second')`);
await avisar(); reg('cadastro ou anúncio novo: avisa', await avisos() === 2);
const p = await um('select pendencias_admin(ate) from avisos_admin');
reg('conteúdo do aviso', p.total_novos === 2 && p.pendentes.anuncio === 1 && p.pendentes.denuncia === 1 && p.novos.some(n => n.titulo === 'Ana, Uberaba'), p);
reg('visitante não lê pendências', await como('anon', '', 'select pendencias_admin(now())').then(() => false, () => true));

// ── pedido de leiloeira: já tem aviso próprio, não repete no resumo (20261228180000) ──
await db.exec("delete from ads where status = 'pending'; delete from reports; delete from profiles where name = 'Ana'; update avisos_admin set ate = now()");
const pedir = assunto => db.query("insert into contact_messages (name, subject, created_at) values ('Boa Vista', $1, now() + interval '1 second')", [assunto]);
await pedir('Divulgar leilão'); let n = await avisos(); await avisar();
reg('antes da mudança o pedido repetia no resumo', await avisos() === n + 1);
const s4 = mig('20261228180000_pedido_leiloeira_sem_repetir.sql');
await db.exec(s4); await db.exec(s4); n = await avisos(); await avisar();
reg('pedido de leiloeira não gera resumo', await avisos() === n);
const pl = await um('select pendencias_admin(ate) from avisos_admin');
reg('mas segue como pendente', pl.total_novos === 0 && pl.novos.length === 0 && pl.pendentes.contato === 1, pl);
await db.exec("update avisos_admin set ate = now() - interval '25 hours'"); await avisar();
reg('sem resposta em um dia: entra no lembrete', await avisos() === n + 1);
await db.exec('update avisos_admin set ate = now()'); await pedir('Dúvida'); await avisar();
reg('mensagem comum continua avisando', await avisos() === n + 2 && (await um('select pendencias_admin(ate) from avisos_admin')).total_novos === 1);
await db.exec("update contact_messages set replied_at = now()");
reg('respondido sai dos pendentes', !(await um('select pendencias_admin(ate) from avisos_admin')).pendentes.contato);
reg('visitante segue sem ler', await como('anon', '', 'select pendencias_admin(now())').then(() => false, () => true));
console.log(falhas ? `${falhas} falha(s)` : 'Tudo certo'); process.exit(falhas ? 1 : 0);
