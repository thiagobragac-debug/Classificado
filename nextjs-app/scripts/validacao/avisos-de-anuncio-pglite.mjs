// Exercita 20261228160000 num Postgres em memória. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/avisos-de-anuncio-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const mig = fs.readFileSync(new URL('../../supabase/migrations/20261228160000_avisos_de_anuncio.sql', import.meta.url), 'utf8');
let falhas = 0;
const reg = (n, ok) => { console.log(ok ? 'OK   ' : 'FALHA', n); if (!ok) falhas++; };
const AD = '11111111-0000-0000-0000-000000000000';
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create function is_admin() returns boolean language sql stable as $$ select current_setting('t.admin', true) = 's' $$;
  create table ads (id uuid primary key); insert into ads values ('${AD}');`);
await db.exec(mig); await db.exec(mig);
const como = async (papel, admin, sql) => {
  await db.exec(`set t.admin = '${admin}'; set role ${papel}`);
  try { return (await db.query(sql)).rows.length } catch { return 'negado' } finally { await db.exec('reset role') }
};
const ins = `insert into avisos_anuncio (ad_id, decisao, enviado) values ('${AD}', 'aprovado', true) returning id`;
const sel = 'select * from avisos_anuncio';
reg('servidor grava', await como('service_role', 'n', ins) === 1);
reg('administrador lê', await como('authenticated', 's', sel) === 1);
reg('usuário comum não vê nada', await como('authenticated', 'n', sel) === 0);
reg('visitante não lê', await como('anon', 'n', sel) === 'negado');
reg('nem o administrador grava pela tela', await como('authenticated', 's', ins) === 'negado');
await db.exec(`delete from ads`);
reg('apagar o anúncio apaga o registro', (await db.query(sel)).rows.length === 0);
process.exit(falhas ? 1 : 0);
