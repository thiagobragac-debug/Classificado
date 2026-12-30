// Exercita a migration 20261226160000 num Postgres em memoria (PGlite).
//   PGLITE_DIR=<pasta com node_modules> node scripts/validacao/selo-e-auditoria-pglite.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.PGLITE_DIR ?? path.join(aqui, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(dir, 'node_modules/@electric-sql/pglite/dist/index.js')).href);
const db = new PGlite();
const ADM = '99999999-9999-9999-9999-999999999999';
await db.exec(`
  create schema auth; create table auth.users (id uuid primary key);
  create table public.plans (id int primary key, features jsonb, features_es jsonb);
  create table public.admin_audit_log (id serial primary key, admin_id uuid not null references auth.users(id) on delete set null, action text not null);
  insert into auth.users values ('${ADM}'); insert into public.admin_audit_log (admin_id, action) values ('${ADM}', 'ban');
  insert into public.plans values
    (1, '["Suporte por email"]', '["Soporte por correo electrónico"]'),
    (2, '["Vídeo no anúncio","Suporte por email","Selo de Vendedor Verificado"]', '["Video en el anuncio","Soporte por correo electrónico","Sello de Vendedor Verificado"]'),
    (3, '["Vídeo no anúncio","Suporte por email","Selo Verificado + Banner Premium"]', '["Sello Verificado + Banner Premium"]'),
    (4, '["Selo de qualidade da fazenda"]', null);
`);
let ok = 0, ruim = 0;
const reg = (n, c, e = '') => { if (c) ok++; else ruim++; console.log(c ? 'ok    ' : 'FALHOU', n, c ? '' : JSON.stringify(e)); };
const excluir = () => db.exec(`delete from auth.users where id='${ADM}'`).then(() => true, () => false);
reg('antes: excluir admin que ja agiu falha', !(await excluir()));
const sql = fs.readFileSync(path.join(aqui, '../../supabase/migrations/20261226160000_selo_so_por_identidade.sql'), 'utf8');
await db.exec(sql); await db.exec(sql); // precisa poder ser reaplicada
const p = (await db.query('select * from public.plans order by id')).rows;
const igual = (n, a, b) => reg(n, JSON.stringify(a) === JSON.stringify(b), a);
igual('gratis nao muda', p[0].features, ['Suporte por email']);
igual('pro perde so o selo', p[1].features, ['Vídeo no anúncio', 'Suporte por email']);
igual('pro em espanhol', p[1].features_es, ['Video en el anuncio', 'Soporte por correo electrónico']);
igual('premium mantem o banner', p[2].features, ['Vídeo no anúncio', 'Suporte por email', 'Banner Premium']);
igual('premium em espanhol', p[2].features_es, ['Banner Premium']);
igual('texto parecido do admin fica', p[3].features, ['Selo de qualidade da fazenda']);
reg('lista vazia no banco continua vazia', p[3].features_es === null, p[3].features_es);
reg('depois: excluir admin funciona', await excluir());
const log = (await db.query('select admin_id, action from public.admin_audit_log')).rows;
reg('o registro da acao fica guardado', log.length === 1 && log[0].admin_id === null && log[0].action === 'ban', log);
console.log(`${ok} ok, ${ruim} falha(s)`); process.exit(ruim ? 1 : 0);
