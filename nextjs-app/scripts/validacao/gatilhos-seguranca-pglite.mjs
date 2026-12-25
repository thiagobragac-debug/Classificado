// Exercita os gatilhos de seguranca das migrations 20261225230000 e
// 20261226010000 num Postgres em memoria (PGlite), sem tocar em banco real.
//
//   npm i --no-save @electric-sql/pglite   (ou PGLITE_DIR=<pasta com node_modules>)
//   node scripts/validacao/gatilhos-seguranca-pglite.mjs
//
// O esquema abaixo e um recorte minimo das tabelas reais (so as colunas que
// os gatilhos olham). Policies, storage e funcoes de leitura NAO sao cobertos.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const migrations = path.join(aqui, '..', '..', 'supabase', 'migrations');

async function carregarPGlite() {
  try {
    return (await import('@electric-sql/pglite')).PGlite;
  } catch {
    const dir = process.env.PGLITE_DIR;
    if (!dir) throw new Error('Instale @electric-sql/pglite (npm i --no-save) ou defina PGLITE_DIR.');
    const pkg = path.join(dir, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js');
    return (await import(pathToFileURL(pkg).href)).PGlite;
  }
}

const PGlite = await carregarPGlite();
const db = new PGlite();

const DONO = '11111111-1111-1111-1111-111111111111';
const OUTRO = '22222222-2222-2222-2222-222222222222';
const ADMIN = '99999999-9999-9999-9999-999999999999';

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema auth to anon, authenticated, service_role;

  create type public.ad_status as enum ('pending','active','rejected','paused','expired','draft','deleted');
  create type public.auction_status as enum ('ended','canceled','scheduled','live');

  create table public.user_secrets (id uuid primary key, is_admin boolean default false, document_number text, document_type text, kyc_doc_url text, kyc_selfie_url text, street text);
  create table public.profiles (id uuid primary key, kyc_status text default 'none');
  create table public.ads (id uuid primary key, user_id uuid, title_pt text, price numeric, images text[], status public.ad_status default 'pending',
    featured boolean default false, views_count int default 0, expires_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
  create table public.auctions (id uuid primary key, ad_id uuid, start_price numeric, current_bid numeric, min_increment numeric default 100,
    start_at timestamptz, end_at timestamptz, status public.auction_status default 'scheduled', winner_id uuid);
  create table public.auction_bids (id serial primary key, auction_id uuid, user_id uuid, amount numeric);

  create function public.is_admin() returns boolean language plpgsql security definer set search_path to 'public' as $$
  begin return exists (select 1 from public.user_secrets where id = auth.uid() and is_admin = true); end; $$;

  grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to authenticated, service_role;
`);

// Migration 1: so a funcao guard_ad_moderation (o resto do arquivo mexe em platform_settings).
const m1 = fs.readFileSync(path.join(migrations, '20261225230000_moderacao_pausa_sem_edicao_e_segredos_s3.sql'), 'utf8');
await db.exec(m1.slice(m1.indexOf('CREATE OR REPLACE FUNCTION public.guard_ad_moderation'), m1.indexOf('-- SEGREDOS S3')));
await db.exec(`create trigger guard_ad_moderation before insert or update on public.ads for each row execute function public.guard_ad_moderation();`);

// Migration 2: blocos 1 a 3 (gatilhos). Do bloco 4 em diante dependem de objetos fora deste recorte.
const m2 = fs.readFileSync(path.join(migrations, '20261226010000_endurecimento_leilao_views_kyc_reviews.sql'), 'utf8');
await db.exec(m2.slice(0, m2.indexOf('-- ── 4.')));

// Contador de views do servidor, como em producao (SECURITY DEFINER).
await db.exec(`
  create function public.increment_ad_view_safe(p_ad_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
  begin update ads set views_count = coalesce(views_count, 0) + 1 where id = p_ad_id; end; $$;
  create function public.lance(p_auction uuid, p_valor numeric) returns void language plpgsql security definer set search_path to 'public' as $$
  begin insert into auction_bids (auction_id, user_id, amount) values (p_auction, auth.uid(), p_valor);
        update auctions set current_bid = p_valor where id = p_auction; end; $$;
  grant execute on all functions in schema public to authenticated, anon;

  insert into public.user_secrets (id, is_admin, document_number) values ('${DONO}', false, '111'), ('${OUTRO}', false, '222'), ('${ADMIN}', true, null);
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

console.log(`\n${ok} OK, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
