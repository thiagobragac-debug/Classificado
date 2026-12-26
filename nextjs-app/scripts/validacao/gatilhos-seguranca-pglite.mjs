// Exercita as migrations de seguranca 20261225230000, 20261226010000,
// 20261226020000 e 20261226030000 inteiras num Postgres em memoria (PGlite), sem tocar em
// banco real: gatilhos, policies, funcoes e a policy de UPDATE do storage.
//
//   npm i --no-save @electric-sql/pglite   (ou PGLITE_DIR=<pasta com node_modules>)
//   node scripts/validacao/gatilhos-seguranca-pglite.mjs
//
// O esquema abaixo e um recorte das tabelas reais (so as colunas usadas) com
// as policies copiadas do catalogo de producao em 2026-12-25. O schema
// storage e um dublê (tabela objects + foldername), nao o Storage de verdade.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const migrations = path.join(aqui, '..', '..', 'supabase', 'migrations');

async function carregarPGlite() {
  try {
    return [(await import('@electric-sql/pglite')).PGlite, (await import('@electric-sql/pglite/contrib/unaccent')).unaccent];
  } catch {
    const dir = process.env.PGLITE_DIR;
    if (!dir) throw new Error('Instale @electric-sql/pglite (npm i --no-save) ou defina PGLITE_DIR.');
    const dist = path.join(dir, 'node_modules', '@electric-sql', 'pglite', 'dist');
    return [
      (await import(pathToFileURL(path.join(dist, 'index.js')).href)).PGlite,
      (await import(pathToFileURL(path.join(dist, 'contrib', 'unaccent.js')).href)).unaccent,
    ];
  }
}

const [PGlite, unaccent] = await carregarPGlite();
const db = new PGlite({ extensions: { unaccent } });

const DONO = '11111111-1111-1111-1111-111111111111';
const OUTRO = '22222222-2222-2222-2222-222222222222';
const ADMIN = '99999999-9999-9999-9999-999999999999';

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('aal', coalesce(nullif(current_setting('teste.aal', true), ''), 'aal2')) $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema auth to anon, authenticated, service_role;

  create type public.ad_status as enum ('pending','active','rejected','paused','expired','draft','deleted');
  create type public.auction_status as enum ('ended','canceled','scheduled','live');

  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create schema extensions; create extension unaccent schema extensions;
  grant usage on schema extensions to anon, authenticated, service_role;

  create table public.user_secrets (id uuid primary key, is_admin boolean default false, is_blocked boolean default false, email text, document_number text, document_type text, kyc_doc_url text, kyc_selfie_url text, street text);
  create table public.profiles (id uuid primary key, kyc_status text default 'none');
  create table public.categories (id text primary key, name_pt text, name_es text);
  create table public.ads (id uuid primary key, user_id uuid, title_pt text, price numeric, images text[], status public.ad_status default 'pending',
    currency text, price_unit_pt text, location_text text, city text, state text, country text, negotiable boolean, category_id text, tags_pt text[],
    featured boolean default false, views_count int default 0, expires_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
  create table public.auctions (id uuid primary key, ad_id uuid, start_price numeric, current_bid numeric, min_increment numeric default 100,
    start_at timestamptz, end_at timestamptz, status public.auction_status default 'scheduled', winner_id uuid);
  create table public.auction_bids (id serial primary key, auction_id uuid, user_id uuid, amount numeric);

  create function public.is_admin() returns boolean language plpgsql security definer set search_path to 'public' as $$
  begin return exists (select 1 from public.user_secrets where id = auth.uid() and is_admin = true); end; $$;

  create function public.is_email_confirmed() returns boolean language plpgsql security definer set search_path to 'public' as $$
  begin return exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null); end; $$;

  -- Tabelas com RLS e as policies como estao em producao (antes das migrations).
  create table public.platform_settings (key text primary key, value text);
  create function public.is_secret_setting_key(k text) returns boolean language sql immutable set search_path to 'public' as $$
    select k = any (array['stripe_secret_key','stripe_webhook_secret','mp_access_token','mp_webhook_secret','pagarme_api_key','pagarme_webhook_secret','asaas_api_key','asaas_webhook_token','resend_api_key','smtp_password']); $$;
  alter table public.platform_settings enable row level security;
  create policy "Configurações públicas são visíveis a qualquer um" on public.platform_settings for select using (not public.is_secret_setting_key(key));

  create table public.seller_reviews (id serial primary key, seller_id uuid, reviewer_id uuid, rating int, comment text, unique (seller_id, reviewer_id));
  alter table public.seller_reviews enable row level security;
  create policy "Apenas usuários autenticados podem criar reviews" on public.seller_reviews for insert with check ((select auth.uid()) = reviewer_id);
  create policy "Avaliacoes sao publicas" on public.seller_reviews for select using (true);

  create table public.transactions (id serial primary key, user_id uuid, status text);
  alter table public.transactions enable row level security;
  create policy "Users can insert pending transactions" on public.transactions for insert with check (((select auth.uid()) = user_id) and (status = 'pending'));
  create table public.user_verifications (id serial primary key, user_id uuid);
  alter table public.user_verifications enable row level security;
  create policy "Usuários podem inserir verificações" on public.user_verifications for insert with check (((select auth.uid()) = user_id) or public.is_admin());
  create function public.activate_subscription(p_tx_id uuid, p_payment_id text) returns void language sql as $$ select $$;
  create function public.get_localized_recent_ads(p_city text, p_state text, p_country text, p_limit integer)
    returns table(id uuid, title_pt text, price numeric, currency text, price_unit_pt text, location_text text, city text, state text, country text, images text[], featured boolean, negotiable boolean, category_id text, created_at timestamp with time zone, tags_pt text[], cat_name_pt text, cat_name_es text)
    language sql stable as $$ select null::uuid,null::text,null::numeric,null::text,null::text,null::text,null::text,null::text,null::text,null::text[],null::boolean,null::boolean,null::text,null::timestamptz,null::text[],null::text,null::text where false $$;

  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.objects (id serial primary key, bucket_id text, name text, owner uuid, unique (bucket_id, name));
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter table storage.objects enable row level security;
  create policy "leitura" on storage.objects for select using (true);
  create policy "Usuário atualiza próprias imagens" on storage.objects for update using ((owner = auth.uid()) or public.is_admin()) with check ((owner = auth.uid()) or public.is_admin());
  grant all on all tables in schema storage to authenticated, service_role;

  grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to authenticated, service_role;
  grant select on all tables in schema public to anon;
  grant usage on all sequences in schema public to authenticated;
`);

await db.exec(`
  create table public.plans (id uuid primary key, max_ads int, price numeric, is_active boolean, sort_order int);
  alter table public.user_secrets add column plan_id text;
  create table public.coupons (id uuid primary key, max_uses int, usage_count int default 0, is_active boolean default true, valid_until timestamptz);
  create table public.webhook_failures (id serial primary key, created_at timestamptz default now());
  create table public.ads_archive (id uuid primary key, title_pt text);
  create table public.subscriptions (id uuid primary key, status text, current_period_end timestamptz);
  create function public.revert_coupon_usage(p_coupon_id uuid) returns void language sql security definer set search_path to 'public' as $$ update coupons set usage_count = greatest(usage_count - 1, 0) where id = p_coupon_id $$;
  create table public.messages (id serial primary key, sender_id uuid, receiver_id uuid, content text);
  alter table public.messages enable row level security;
  create policy "Usuários apagam as próprias conversas" on public.messages for delete using (auth.uid() in (sender_id, receiver_id));
  create policy "leem" on public.messages for select using (auth.uid() in (sender_id, receiver_id));
  grant all on public.messages to authenticated;
`);

// As migrations, inteiras, na ordem.
for (const arquivo of [
  '20261225230000_moderacao_pausa_sem_edicao_e_segredos_s3.sql',
  '20261226010000_endurecimento_leilao_views_kyc_reviews.sql',
  '20261226020000_trava_email_user_secrets.sql',
  '20261226030000_cupom_cota_e_purga_falhas_webhook.sql',
  '20261226040000_ads_archive_colunas_faltantes.sql',
  '20261226050000_cupom_uso_unico_por_usuario.sql',
  '20261226060000_mensagens_sem_exclusao_bilateral.sql',
  '20261226070000_admin_exige_duas_etapas.sql',
]) {
  await db.exec(fs.readFileSync(path.join(migrations, arquivo), 'utf8'));
}
await db.exec(`create trigger guard_ad_moderation before insert or update on public.ads for each row execute function public.guard_ad_moderation();`);

// Contador de views do servidor, como em producao (SECURITY DEFINER).
await db.exec(`
  create function public.increment_ad_view_safe(p_ad_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
  begin update ads set views_count = coalesce(views_count, 0) + 1 where id = p_ad_id; end; $$;
  create function public.lance(p_auction uuid, p_valor numeric) returns void language plpgsql security definer set search_path to 'public' as $$
  begin insert into auction_bids (auction_id, user_id, amount) values (p_auction, auth.uid(), p_valor);
        update auctions set current_bid = p_valor where id = p_auction; end; $$;
  grant execute on function public.increment_ad_view_safe(uuid), public.lance(uuid, numeric) to authenticated, anon;

  insert into auth.users (id, email, email_confirmed_at) values ('${DONO}', 'dono@teste', now()), ('${OUTRO}', 'outro@teste', null), ('${ADMIN}', 'admin@teste', now());
  insert into public.user_secrets (id, is_admin, document_number, email) values ('${DONO}', false, '111', 'dono@teste'), ('${OUTRO}', false, '222', 'outro@teste'), ('${ADMIN}', true, null, 'admin@teste');
  insert into public.profiles (id, kyc_status) values ('${DONO}', 'none'), ('${OUTRO}', 'approved');
`);

let ok = 0;
let falhas = 0;
function registrar(nome, passou, detalhe = '') {
  if (passou) ok++; else falhas++;
  console.log(`${passou ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
}

/** Roda SQL como um usuario logado pelo REST (role authenticated + auth.uid()). */
async function como(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false); select set_config('request.jwt.claim.role', 'authenticated', false);`);
  try {
    const r = await db.query(sql);
    return { erro: null, linhas: r.rows };
  } catch (e) {
    return { erro: e.message, linhas: [] };
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claim.role', '', false);`);
  }
}
async function valor(sql) {
  const r = await db.query(sql);
  return Object.values(r.rows[0])[0];
}
async function esperaErro(nome, uid, sql, trecho) {
  const r = await como(uid, sql);
  registrar(nome, !!r.erro && r.erro.includes(trecho), r.erro ? '' : 'passou sem erro');
}
async function esperaOk(nome, uid, sql) {
  const r = await como(uid, sql);
  registrar(nome, !r.erro, r.erro || '');
}

const AD = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
async function novoAnuncio(status) {
  await db.exec(`delete from public.ads where id = '${AD}';
    alter table public.ads disable trigger guard_ad_moderation;
    insert into public.ads (id, user_id, title_pt, price, images, status, expires_at, created_at)
      values ('${AD}', '${DONO}', 'Trator original', 1000, array['a.webp'], '${status}', '2027-01-31', '2026-12-01');
    alter table public.ads enable trigger guard_ad_moderation;`);
}

// ── Moderacao ───────────────────────────────────────────────────────────────
await novoAnuncio('active');
await esperaErro('pausar editando o titulo e recusado', DONO, `update public.ads set status = 'paused', title_pt = 'GOLPE' where id = '${AD}'`, 'requer nova moderacao');
await esperaErro('pausar trocando fotos e preco e recusado', DONO, `update public.ads set status = 'paused', images = array['x.webp'], price = 1 where id = '${AD}'`, 'requer nova moderacao');
await esperaOk('pausar sem editar passa', DONO, `update public.ads set status = 'paused', updated_at = now() where id = '${AD}'`);
await esperaErro('editar anuncio ja pausado (mantendo pausado) e recusado', DONO, `update public.ads set title_pt = 'GOLPE' where id = '${AD}'`, 'requer nova moderacao');
await esperaErro('reativar editando e recusado', DONO, `update public.ads set status = 'active', title_pt = 'GOLPE' where id = '${AD}'`, 'requer nova moderacao');
await esperaOk('reativar sem editar passa', DONO, `update public.ads set status = 'active', updated_at = now() where id = '${AD}'`);
registrar('conteudo no ar continua o aprovado', (await valor(`select title_pt from public.ads where id = '${AD}'`)) === 'Trator original');
await esperaErro('editar anuncio ativo e recusado', DONO, `update public.ads set title_pt = 'GOLPE' where id = '${AD}'`, 'requer nova moderacao');
await esperaOk('editar mandando para pending passa', DONO, `update public.ads set status = 'pending', title_pt = 'Trator revisado' where id = '${AD}'`);
await esperaErro('pending -> paused continua recusado', DONO, `update public.ads set status = 'paused' where id = '${AD}'`, 'so e possivel pausar');
await esperaErro('pending -> active continua recusado', DONO, `update public.ads set status = 'active' where id = '${AD}'`, 'apenas moderacao');
await esperaOk('admin aprova e edita', ADMIN, `update public.ads set status = 'active', title_pt = 'Trator revisado (ok)' where id = '${AD}'`);

// ── expires_at / created_at / views_count ───────────────────────────────────
await novoAnuncio('active');
await esperaOk('dono tenta anular expires_at e subir created_at (sem erro)', DONO, `update public.ads set expires_at = null, created_at = now() where id = '${AD}'`);
registrar('expires_at mantido', String(await valor(`select expires_at::date::text from public.ads where id = '${AD}'`)) === '2027-01-31');
registrar('created_at mantido', String(await valor(`select created_at::date::text from public.ads where id = '${AD}'`)) === '2026-12-01');
await esperaOk('dono tenta inflar views_count (sem erro)', DONO, `update public.ads set views_count = 999999 where id = '${AD}'`);
registrar('views_count mantido', Number(await valor(`select views_count from public.ads where id = '${AD}'`)) === 0);
await esperaOk('visitante logado conta 1 view pela funcao do servidor', OUTRO, `select public.increment_ad_view_safe('${AD}')`);
registrar('views_count subiu para 1', Number(await valor(`select views_count from public.ads where id = '${AD}'`)) === 1);
await esperaOk('admin altera expires_at', ADMIN, `update public.ads set expires_at = '2027-06-30' where id = '${AD}'`);
registrar('expires_at do admin gravado', String(await valor(`select expires_at::date::text from public.ads where id = '${AD}'`)) === '2027-06-30');
await db.exec(`update public.ads set status = 'expired' where id = '${AD}' and status = 'active';`);
registrar('rotina agendada (sem sessao) expira o anuncio', (await valor(`select status::text from public.ads where id = '${AD}'`)) === 'expired');

// ── Leilao legado ───────────────────────────────────────────────────────────
const LEILAO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
await db.exec(`insert into public.auctions (id, ad_id, start_price, min_increment, end_at, status) values ('${LEILAO}', '${AD}', 1000, 100, '2027-01-10', 'live');`);
await esperaOk('vendedor ajusta leilao sem lances', DONO, `update public.auctions set end_at = '2027-01-15', min_increment = 50 where id = '${LEILAO}'`);
await esperaErro('vendedor altera current_bid e recusado', DONO, `update public.auctions set current_bid = 5 where id = '${LEILAO}'`, 'so mudam pelo sistema de lances');
await esperaErro('vendedor define winner_id e recusado', DONO, `update public.auctions set winner_id = '${DONO}' where id = '${LEILAO}'`, 'so mudam pelo sistema de lances');
await esperaOk('comprador da lance pela funcao do servidor', OUTRO, `select public.lance('${LEILAO}', 1100)`);
registrar('current_bid atualizado pelo lance', Number(await valor(`select current_bid from public.auctions where id = '${LEILAO}'`)) === 1100);
await esperaErro('vendedor encurta o prazo com lances e recusado', DONO, `update public.auctions set end_at = now() where id = '${LEILAO}'`, 'com lances nao pode ser alterado');
await esperaErro('vendedor apaga leilao com lances e recusado', DONO, `delete from public.auctions where id = '${LEILAO}'`, 'com lances nao pode ser apagado');
await esperaOk('admin encerra o leilao', ADMIN, `update public.auctions set status = 'ended', winner_id = '${OUTRO}' where id = '${LEILAO}'`);
const LEILAO2 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
await db.exec(`insert into public.auctions (id, ad_id, start_price) values ('${LEILAO2}', '${AD}', 500);`);
await esperaOk('vendedor apaga leilao sem lances', DONO, `delete from public.auctions where id = '${LEILAO2}'`);

// ── Documento apos KYC ──────────────────────────────────────────────────────
await esperaOk('usuario nao verificado troca o documento', DONO, `update public.user_secrets set document_number = '333' where id = '${DONO}'`);
await esperaErro('usuario verificado troca o documento e recusado', OUTRO, `update public.user_secrets set document_number = '999' where id = '${OUTRO}'`, 'depois da verificacao aprovada');
await esperaOk('usuario verificado regrava o mesmo documento e muda endereco', OUTRO, `update public.user_secrets set document_number = '222', street = 'Rua Nova' where id = '${OUTRO}'`);
registrar('documento do verificado intacto', (await valor(`select document_number from public.user_secrets where id = '${OUTRO}'`)) === '222');
await esperaOk('admin corrige documento de verificado', ADMIN, `update public.user_secrets set document_number = '2222' where id = '${OUTRO}'`);

// ── E-mail em user_secrets ──────────────────────────────────────────────────
await esperaOk('usuario tenta trocar o e-mail visto pelo admin (sem erro)', DONO, `update public.user_secrets set email = 'falso@teste', street = 'Rua A' where id = '${DONO}'`);
registrar('e-mail mantido e endereco gravado', (await valor(`select email || '|' || street from public.user_secrets where id = '${DONO}'`)) === 'dono@teste|Rua A');
await esperaOk('admin corrige o e-mail', ADMIN, `update public.user_secrets set email = 'novo@teste' where id = '${DONO}'`);
registrar('e-mail do admin gravado', (await valor(`select email from public.user_secrets where id = '${DONO}'`)) === 'novo@teste');

// ── Avaliacao de vendedor ───────────────────────────────────────────────────
await esperaErro('conta sem e-mail confirmado nao avalia', OUTRO, `insert into public.seller_reviews (seller_id, reviewer_id, rating) values ('${DONO}', '${OUTRO}', 1)`, 'row-level security');
await esperaOk('conta confirmada avalia', DONO, `insert into public.seller_reviews (seller_id, reviewer_id, rating) values ('${OUTRO}', '${DONO}', 5)`);
await esperaErro('avaliar em nome de outro continua recusado', DONO, `insert into public.seller_reviews (seller_id, reviewer_id, rating) values ('${DONO}', '${ADMIN}', 5)`, 'row-level security');

// ── Sobras do fluxo antigo ──────────────────────────────────────────────────
await esperaErro('usuario nao insere mais em transactions', DONO, `insert into public.transactions (user_id, status) values ('${DONO}', 'pending')`, 'row-level security');
await esperaErro('usuario nao insere mais em user_verifications', DONO, `insert into public.user_verifications (user_id) values ('${DONO}')`, 'row-level security');
await esperaErro('activate_subscription nao e mais executavel pelo usuario', DONO, `select public.activate_subscription('${AD}', 'x')`, 'permission denied');

// ── Segredos S3 ─────────────────────────────────────────────────────────────
await db.exec(`insert into public.platform_settings (key, value) values ('s3_secret_key', 'segredo'), ('s3_access_key', 'chave'), ('smtp_password', 'senha'), ('tc_primary_color', '#16A34A');`);
{
  await db.exec(`set role anon;`);
  const r = await db.query(`select key from public.platform_settings order by key`);
  await db.exec(`reset role;`);
  registrar('anonimo so le a configuracao publica', r.rows.map((x) => x.key).join(',') === 'tc_primary_color', r.rows.map((x) => x.key).join(','));
}

// ── Vitrine antiga (4 argumentos) ───────────────────────────────────────────
await db.exec(`
  delete from public.ads;
  alter table public.ads disable trigger guard_ad_moderation;
  insert into public.user_secrets (id, is_blocked) values ('33333333-3333-3333-3333-333333333333', true);
  insert into public.ads (id, user_id, title_pt, status, city, created_at)
    select gen_random_uuid(), '${DONO}', 'Anuncio ' || g, 'active', case when g = 1 then 'São Paulo' else 'Recife' end, now() - (g || ' minutes')::interval from generate_series(1, 60) g;
  insert into public.ads (id, user_id, title_pt, status, city) values (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', 'Do bloqueado', 'active', 'Sao Paulo');
  alter table public.ads enable trigger guard_ad_moderation;
  grant execute on function public.get_localized_recent_ads(text, text, text, integer) to anon;
`);
{
  await db.exec(`set role anon;`);
  const r = await db.query(`select title_pt from public.get_localized_recent_ads('sao paulo', null, null, 100000)`);
  await db.exec(`reset role;`);
  registrar('vitrine limita a 50 linhas', r.rows.length === 50, String(r.rows.length));
  registrar('vitrine nao mostra anuncio de vendedor bloqueado', !r.rows.some((x) => x.title_pt === 'Do bloqueado'));
  registrar('vitrine prioriza a cidade pedida (sem acento)', r.rows[0]?.title_pt === 'Anuncio 1', r.rows[0]?.title_pt);
}

// ── Storage: UPDATE do proprio objeto ───────────────────────────────────────
await db.exec(`insert into storage.objects (bucket_id, name, owner) values
  ('ad-images', '${DONO}/draft/a.webp', '${DONO}'), ('ad-videos', 'ads/${DONO}/v.mp4', '${DONO}'), ('ad-images', '${OUTRO}/draft/b.webp', '${OUTRO}');`);
await esperaOk('dono renomeia dentro da propria pasta', DONO, `update storage.objects set name = '${DONO}/draft/a2.webp' where name = '${DONO}/draft/a.webp'`);
await esperaOk('dono renomeia o proprio video (pasta/uid/arquivo)', DONO, `update storage.objects set name = 'ads/${DONO}/v2.mp4' where name = 'ads/${DONO}/v.mp4'`);
await esperaErro('mover para a pasta de outro usuario e recusado', DONO, `update storage.objects set name = '${OUTRO}/draft/x.webp' where name = '${DONO}/draft/a2.webp'`, 'row-level security');
await esperaErro('mover para site-assets e recusado', DONO, `update storage.objects set bucket_id = 'site-assets', name = 'logo.webp' where name = '${DONO}/draft/a2.webp'`, 'row-level security');
{
  const r = await como(DONO, `update storage.objects set name = '${DONO}/roubado.webp' where name = '${OUTRO}/draft/b.webp' returning id`);
  registrar('objeto de outro usuario nao e alcancado', !r.erro && r.linhas.length === 0, r.erro || `${r.linhas.length} linha(s)`);
}
await esperaOk('admin move para site-assets', ADMIN, `update storage.objects set bucket_id = 'site-assets', name = 'logo.webp' where name = '${DONO}/draft/a2.webp'`);

// ── Cupom no consumo ────────────────────────────────────────────────────────
{
  const casos = [
    ['ativo sem limite', `null, 0, true, null`, true],
    ['max_uses 0 = sem limite', `0, 9, true, null`, true],
    ['ultimo uso disponivel', `5, 4, true, now() + interval '1 day'`, true],
    ['esgotado', `5, 5, true, null`, false],
    ['vencido', `null, 0, true, now() - interval '1 minute'`, false],
    ['desativado', `null, 0, false, null`, false],
  ];
  for (const [nome, valores, esperado] of casos) {
    const id = await valor(`insert into public.coupons (id, max_uses, usage_count, is_active, valid_until) values (gen_random_uuid(), ${valores}) returning id`);
    const antes = Number(await valor(`select usage_count from public.coupons where id = '${id}'`));
    const r = await valor(`select public.try_apply_coupon('${id}')`);
    const depois = Number(await valor(`select usage_count from public.coupons where id = '${id}'`));
    registrar(`cupom ${nome}: ${esperado ? 'aplica e conta 1 uso' : 'recusa sem contar uso'}`, r === esperado && depois - antes === (esperado ? 1 : 0));
  }
  registrar('cupom inexistente e recusado', (await valor(`select public.try_apply_coupon(gen_random_uuid())`)) === false);
  await esperaErro('usuario nao executa try_apply_coupon', DONO, `select public.try_apply_coupon(gen_random_uuid())`, 'permission denied');
}

// ── Cota de anuncios (a corrida entre duas conexoes nao e coberta: o PGlite
// tem uma conexao so) ───────────────────────────────────────────────────────
await db.exec(`
  delete from public.ads;
  insert into public.plans values (gen_random_uuid(), 2, 0, true, 1);
  alter table public.ads disable trigger guard_ad_moderation;
  insert into public.ads (id, user_id, title_pt, status) select ('dddddddd-dddd-dddd-dddd-00000000000' || g)::uuid, '${DONO}', 'A' || g, case when g = 1 then 'active' else 'paused' end::public.ad_status from generate_series(1, 3) g;
  alter table public.ads enable trigger guard_ad_moderation;
  create trigger enforce_ad_quota before insert or update of status on public.ads for each row execute function public.enforce_ad_quota();
`);
await esperaOk('reativar dentro da cota passa', DONO, `update public.ads set status = 'active' where id = 'dddddddd-dddd-dddd-dddd-000000000002'`);
await esperaErro('reativar acima da cota e recusado', DONO, `update public.ads set status = 'active' where id = 'dddddddd-dddd-dddd-dddd-000000000003'`, 'Limite de 2');

await db.exec(`insert into public.ads_archive (id, title_pt, price_unit_es, tags_es, subcategory_id, purpose, slug, lat, lng) values (gen_random_uuid(), 'x', 'u', '{a}', 's', 'p', 'slug', 1.5, 2.5)`);
registrar('ads_archive aceita as 7 colunas que faltavam', Number(await valor(`select count(*) from public.ads_archive`)) === 1);

// ── Expurgo de falhas de webhook ────────────────────────────────────────────
await db.exec(`insert into public.webhook_failures (created_at) values (now() - interval '181 days'), (now() - interval '179 days'), (now()); select public.purge_old_webhook_failures();`);
registrar('expurgo apaga so falhas com mais de 180 dias', Number(await valor(`select count(*) from public.webhook_failures`)) === 2);

// ── Cupom: um uso por usuario ───────────────────────────────────────────────
{
  const cupom = await valor(`insert into public.coupons (id) values (gen_random_uuid()) returning id`);
  const aplicar = async (usuario, status, fim = 'null') => {
    const sub = await valor(`insert into public.subscriptions values (gen_random_uuid(), '${status}', ${fim}) returning id`);
    return [await valor(`select public.try_apply_coupon('${cupom}', '${usuario}', '${sub}')`), sub];
  };
  const usos = async () => Number(await valor(`select usage_count from public.coupons where id = '${cupom}'`));
  const [primeiro, sub1] = await aplicar(DONO, 'pending');
  registrar('1o uso do cupom passa', primeiro === true && await usos() === 1);
  registrar('com pagamento em andamento, 2o uso e recusado sem contar', (await aplicar(DONO, 'pending'))[0] === false && await usos() === 1);
  await db.exec(`update public.subscriptions set status = 'expired' where id = '${sub1}'`);
  const [denovo, sub2] = await aplicar(DONO, 'pending');
  registrar('tentativa expirada sem pagamento libera o cupom', denovo === true);
  await db.exec(`update public.subscriptions set status = 'cancelled', current_period_end = now() where id = '${sub2}'`);
  registrar('assinatura paga e depois cancelada: cupom continua gasto', (await aplicar(DONO, 'pending'))[0] === false);
  const [outro, sub3] = await aplicar(OUTRO, 'pending');
  registrar('outro usuario usa o mesmo cupom', outro === true);
  await db.exec(`select public.revert_coupon_usage('${cupom}', '${OUTRO}'); delete from public.subscriptions where id = '${sub3}'`);
  registrar('pagamento recusado devolve o cupom', (await aplicar(OUTRO, 'pending'))[0] === true);
  await esperaErro('usuario nao le os usos de cupom', DONO, 'select * from public.coupon_redemptions', 'permission denied');
  await esperaErro('usuario nao chama a funcao nova', DONO, `select public.try_apply_coupon('${cupom}', '${DONO}', gen_random_uuid())`, 'permission denied');
}

// ── Mensagens ───────────────────────────────────────────────────────────────
await db.exec(`insert into public.messages (sender_id, receiver_id, content) values ('${DONO}', '${OUTRO}', 'oi')`);
for (const [quem, id] of [['remetente', DONO], ['destinatario', OUTRO]]) {
  await esperaErro(`${quem} nao apaga a mensagem do banco`, id, 'delete from public.messages', 'permission denied');
}

// ── Admin so com duas etapas ────────────────────────────────────────────────
for (const [aal, esperado] of [['aal2', true], ['aal1', false]]) {
  await db.exec(`select set_config('teste.aal', '${aal}', false), set_config('request.jwt.claim.sub', '${ADMIN}', false)`);
  registrar(`admin com ${aal}: is_admin() = ${esperado}`, (await valor('select public.is_admin()')) === esperado);
}
await db.exec(`select set_config('teste.aal', 'aal2', false), set_config('request.jwt.claim.sub', '${DONO}', false)`);
registrar('usuario comum com duas etapas nao vira admin', (await valor('select public.is_admin()')) === false);

console.log(`\n${ok} OK, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
