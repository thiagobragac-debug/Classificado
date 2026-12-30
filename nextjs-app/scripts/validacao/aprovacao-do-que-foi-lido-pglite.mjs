// Exercita 20261230100000 (data de alteração do anúncio) num Postgres em memória.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/aprovacao-do-que-foi-lido-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const linha = async () => (await db.query('select title_pt, status, updated_at::text u, views_count v from ads')).rows[0];
const mig = fs.readFileSync(new URL('../../supabase/migrations/20261230100000_data_de_alteracao_do_anuncio.sql', import.meta.url), 'utf8');

await db.exec(`create role anon; create role authenticated; create role service_role;
  create table ads (id int primary key, title_pt text, status text, featured boolean default false, views_count int default 0,
    updated_at timestamptz not null default now(), search_vector tsvector);
  insert into ads (id, title_pt, status, updated_at) values (1, 'Touro', 'pending', '2026-12-01 10:00:00.123456+00');`);
// O que a tela do admin faz: publica só se a data ainda é a que foi lida.
const aprovar = async lida => (await db.query(`update ads set status = 'active' where id = 1 and updated_at = $1 returning id`, [lida])).rows.length === 1;

const antes = (await linha()).u;
await db.exec(`update ads set title_pt = 'GOLPE'`);
reg('defeito antes da migration: a edição não mexe na data', (await linha()).u === antes);
await db.exec(`update ads set title_pt = 'Touro'`);

await db.exec(mig); await db.exec(mig);
let lida = (await linha()).u;
await db.exec('update ads set views_count = views_count + 1');
await db.exec('update ads set featured = true');
const r = await linha();
reg('visita e destaque não contam como mudança', r.u === lida && r.v === 1, r);

await db.exec(`update ads set title_pt = 'GOLPE'`);
reg('editado depois de lido: não aprova', !(await aprovar(lida)) && (await linha()).status === 'pending');
await db.query('update ads set updated_at = $1', [lida]);
reg('repor a data antiga não adianta', (await linha()).u !== lida && !(await aprovar(lida)));
await db.query(`update ads set title_pt = 'GOLPE 2', updated_at = $1`, [lida]);
reg('nem na mesma gravação da edição', (await linha()).u !== lida && !(await aprovar(lida)));
lida = (await linha()).u;
reg('lido de novo: aprova', await aprovar(lida) && (await linha()).status === 'active');
reg('duas aprovações da mesma leitura: a segunda não vale', !(await aprovar(lida)));
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
