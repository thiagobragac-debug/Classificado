// Exercita 20261228100000_ficha_animal.sql num Postgres em memoria, com a trava de moderacao real.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/ficha-animal-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const mig = n => fs.readFileSync(new URL(`../../supabase/migrations/${n}`, import.meta.url), 'utf8');
const id = n => `${String(n).repeat(8)}-0000-0000-0000-000000000000`;
const cols = `id uuid primary key, user_id uuid, category_id text, title_pt text, title_es text, description text, price numeric, currency text,
  price_unit_pt text, price_unit_es text, negotiable boolean, country text, state text, city text, location_text text, images text[], tags_pt text[], tags_es text[],
  status ad_status, featured boolean, views_count int, expires_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(),
  search_vector tsvector, video_url text, condition text, subcategory_id text, purpose text, slug text, lat float8, lng float8`;
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
  create type ad_status as enum ('active','pending','rejected','paused','expired','draft','deleted');
  create function auth.uid() returns uuid language sql as $$ select '${id(1)}'::uuid $$;
  create function auth.role() returns text language sql as $$ select coalesce(nullif(current_setting('t.role', true), ''), 'authenticated') $$;
  create function public.is_admin() returns boolean language sql as $$ select false $$;
  create table ads (${cols}); create table ads_archive (${cols}, archived_media_logs jsonb);
  create table auction_lots (id uuid primary key, image text); create table platform_settings (key text, value jsonb);
  create table messages (ad_id uuid); create table reports (ad_id uuid); create table transactions (ad_id uuid); create table auctions (ad_id uuid);`);
const guarda = mig('20261225230000_moderacao_pausa_sem_edicao_e_segredos_s3.sql');
await db.exec(guarda.match(/CREATE OR REPLACE FUNCTION public\.guard_ad_moderation[\s\S]*?AS \$function\$[\s\S]*?\$function\$/)[0]);
await db.exec('create trigger g before insert or update on ads for each row execute function guard_ad_moderation()');
const sql = mig('20261228100000_ficha_animal.sql');
await db.exec(sql); await db.exec(sql);
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : x); if (!ok) falhas++; };
const erro = async q => { try { await db.exec(q); return ''; } catch (e) { return e.message; } };
const papel = r => db.query(`select set_config('t.role', $1, false)`, [r]);
const PO = `'{"especie":"bovino","categoria":"PO"}'::jsonb`;
reg('rascunho com ficha', !(await erro(`insert into ads (id, title_pt, status, ficha_animal) values ('${id(2)}', 'Touro', 'draft', ${PO})`)));
reg('ficha em lista e recusada', (await erro(`update ads set ficha_animal = '[1]'`)).includes('ads_ficha_animal_valida'));
reg('ficha gigante e recusada', (await erro(`update ads set ficha_animal = jsonb_build_object('nome', repeat('x', 7000))`)).includes('ads_ficha_animal_valida'));
reg('lote: mesma regra', (await erro(`insert into auction_lots values ('${id(3)}', null, '"x"')`)).includes('auction_lots_ficha_animal_valida') && !(await erro(`insert into auction_lots values ('${id(3)}', null, ${PO})`)));
await papel('service_role'); await db.exec(`update ads set status = 'active'`); await papel('authenticated');
reg('trocar a ficha de anuncio ativo exige moderacao', (await erro(`update ads set ficha_animal = '{"especie":"bovino","categoria":"POI"}'`)).includes('requer nova moderacao'));
reg('trocar ao pausar exige moderacao', (await erro(`update ads set status = 'paused', ficha_animal = null`)).includes('requer nova moderacao'));
reg('enviar para analise com ficha nova', !(await erro(`update ads set status = 'pending', ficha_animal = '{"especie":"bovino","categoria":"POI"}'`)));
await papel('service_role'); await db.exec(`update ads set status = 'expired', updated_at = now() - interval '200 days'`);
await db.query('select * from arquivar_anuncios_antigos(10)');
const arq = (await db.query('select ficha_animal from ads_archive')).rows;
reg('arquivamento leva a ficha', arq[0]?.ficha_animal?.categoria === 'POI' && (await db.query('select 1 from ads')).rows.length === 0, JSON.stringify(arq));
console.log('FALHAS', falhas); process.exit(falhas ? 1 : 0);
