// Exercita 20270101120000 (entrega e leitura no chat) sobre a estrutura completa do banco.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/mensagem-entregue-pglite.mjs
import fs from 'node:fs';
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const [VEND, COMP, OUTRO] = [1, 2, 3].map(n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: 'aal2' })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const NOVA = '20270101120000_mensagem_entregue.sql';
for (const m of fs.readdirSync(new URL('../../supabase/migrations/', import.meta.url)).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
for (const u of [VEND, COMP, OUTRO]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), '{"name":"Teste"}')`, [u, `${u[0]}@teste.local`]);
  await db.query(`insert into profiles (id, name) values ($1, 'Teste') on conflict (id) do nothing`, [u]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${u[0]}@teste.local`]);
}
const AD = await como(VEND, `insert into ads (user_id, category_id, title_pt, description, price, city, status) values ('${VEND}', '${await um('select id from categories limit 1')}', 'Touro', 'x', 10, 'Uberaba', 'pending') returning id`);
await db.exec(`alter table ads disable trigger user; update ads set status = 'active'; alter table ads enable trigger user;`);
const enviar = (de, para, col = '', val = '') => como(de, `insert into messages (ad_id, sender_id, receiver_id, content${col}) values ('${AD}', '${de}', '${para}', 'oi'${val}) returning id`);
const ver = async i => (await db.query('select delivered_at e, read_at l, created_at c from messages where id = $1', [i])).rows[0];

const massa = await enviar(COMP, VEND), lida = await enviar(COMP, VEND);
await db.query('update messages set read_at = created_at where id = $1', [massa]);
await db.query(`update messages set read_at = created_at + interval '1 hour' where id = $1`, [lida]);
await db.exec(migration(NOVA)); await db.exec(migration(NOVA));
reg('antiga lida de verdade vira entregue; a marcada em massa, não', !!(await ver(lida)).e && !(await ver(massa)).e);

const m1 = await enviar(COMP, VEND, ', delivered_at, read_at', ', now(), now()');
reg('quem envia não consegue mandar já entregue ou lida', !(await ver(m1)).e && !(await ver(m1)).l, await ver(m1));
await como(COMP, 'select marcar_mensagens_entregues()'); await como(OUTRO, 'select marcar_mensagens_entregues()');
reg('remetente e terceiro não marcam a entrega', !(await ver(m1)).e);
reg('visitante não executa', String(await como(null, 'select marcar_mensagens_entregues()', 'anon')).startsWith('42501'));
reg('ninguém grava direto na tabela', String(await como(VEND, `update messages set delivered_at = now() where id = '${m1}' returning 1`)).startsWith('42501'));
await como(VEND, 'select marcar_mensagens_entregues()');
const a = await ver(m1);
reg('destinatário abre o site: entregue e ainda não lida', !!a.e && !a.l, a);
reg('segunda visita não regrava', (await como(VEND, 'select marcar_mensagens_entregues()')) === 0);
await como(VEND, `select marcar_conversa_lida('${AD}', '${COMP}')`);
const b = await ver(m1);
reg('abriu a conversa: lida, com a hora da entrega mantida', !!b.l && +b.e === +a.e, b);
const m2 = await enviar(COMP, VEND); await como(VEND, `select marcar_conversa_lida('${AD}', '${COMP}')`);
reg('lida direto também conta como entregue', !!(await ver(m2)).e && !!(await ver(m2)).l);
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
