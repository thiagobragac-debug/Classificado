// Exercita a migration 20261226170000 num Postgres em memoria (PGlite).
//   PGLITE_DIR=<pasta com node_modules> node scripts/validacao/dias-extras-pglite.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.PGLITE_DIR ?? path.join(aqui, '..', '..');
const { PGlite } = await import(pathToFileURL(path.join(dir, 'node_modules/@electric-sql/pglite/dist/index.js')).href);
const db = new PGlite();
await db.exec(`create table public.subscriptions (id uuid primary key default gen_random_uuid(), status text, price numeric);
  insert into public.subscriptions (status, price) values ('expired', 79), ('expired', 149);`);
const sql = fs.readFileSync(path.join(aqui, '../../supabase/migrations/20261226170000_dias_extras_no_plano_novo.sql'), 'utf8');
await db.exec(sql); await db.exec(sql); // precisa poder ser reaplicada
let ok = 0, ruim = 0;
const reg = (n, c, e = '') => { if (c) ok++; else ruim++; console.log(c ? 'ok    ' : 'FALHOU', n, c ? '' : JSON.stringify(e)); };
const antigas = (await db.query('select * from public.subscriptions')).rows;
reg('linhas antigas ficam, com as colunas vazias', antigas.length === 2 && antigas.every(r => r.credit_from === null && r.paid_price === null), antigas);
const A = '11111111-1111-1111-1111-111111111111';
const usar = () => db.query(`insert into public.subscriptions (status, credit_from) values ('pending', '${A}') returning id`).then(r => r.rows[0].id, e => e.code);
const uma = await usar();
reg('primeiro uso dos dias passa', uma.length === 36, uma);
reg('segundo uso dos mesmos dias e barrado (23505)', (await usar()) === '23505');
await db.exec(`update public.subscriptions set credit_from = null where id = '${uma}'`);
reg('dias devolvidos podem ser usados de novo', (await usar()).length === 36);
await db.exec(`insert into public.subscriptions (status) values ('active'), ('active')`);
reg('assinaturas sem dias trazidos nao se bloqueiam', true);
console.log(`${ok} ok, ${ruim} falha(s)`); process.exit(ruim ? 1 : 0);
