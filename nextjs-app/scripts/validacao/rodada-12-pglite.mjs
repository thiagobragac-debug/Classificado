// Exercita 20261231150000 (exclusão que preserva a prova, conta fora do ar, avisos de cobrança) sobre a
// estrutura completa do banco. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-12-pglite.mjs
import fs from 'node:fs';
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [GOLP, VIT, COMP, ADM, OUTRO] = [1, 2, 3, 4, 5].map(id);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: 'aal2' })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const cod = (v, c) => String(v).startsWith(c);
const NOVA = '20261231150000_correcoes_rodada_12.sql';
const pasta = new URL('../../supabase/migrations/', import.meta.url);
for (const m of fs.readdirSync(pasta).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
await db.exec(`create table auth.one_time_tokens(id uuid default gen_random_uuid(), user_id uuid, relates_to text);
  alter table auth.users add column email_change text default '', add column recovery_token text default ''`);
for (const [u, n] of [[GOLP, 'golp'], [VIT, 'vit'], [COMP, 'comp'], [ADM, 'adm'], [OUTRO, 'outro']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${n}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
const cat = await um('select id from categories limit 1');
const anunciar = async dono => {
  const a = await como(dono, `insert into ads (user_id, category_id, title_pt, description, price, city, status) values ('${dono}', '${cat}', 'Touro do Golpista', 'fale com Joao', 10, 'Uberaba', 'pending') returning id`);
  await como(ADM, `update ads set status = 'active' where id = '${a}' returning 1`);
  return a;
};
const msg = (de, para, ad, t) => como(de, `insert into messages (ad_id, sender_id, receiver_id, content) values ('${ad}', '${de}', '${para}', '${t}') returning content`);
const bloquear = (u, v) => db.exec(`update user_secrets set is_blocked = ${v} where id = '${u}'; update profiles set is_blocked = ${v} where id = '${u}'`);
const excluir = u => como(null, `select anonimizar_conta('${u}')`, 'service_role');
const barreira = u => como(null, `select impedimento_exclusao('${u}')`, 'service_role');

const AD = await anunciar(GOLP), AD2 = await anunciar(OUTRO), LIVRE = await anunciar(GOLP);
await msg(VIT, GOLP, AD, 'tenho interesse');
await msg(GOLP, VIT, AD, 'mande pix');
await bloquear(GOLP, true);
reg('defeito antes: conta bloqueada recebe mensagem', await msg(VIT, GOLP, AD, 'antes') === 'antes');
await bloquear(GOLP, false);
await como(VIT, `insert into reports (ad_id, reporter_id, reason) values ('${AD}', '${VIT}', 'Golpe ou fraude')`);
reg('defeito antes: denúncia pendente não segura a exclusão', await barreira(GOLP) === null);

const m = migration(NOVA);
await db.exec(m); await db.exec(m);
reg('migration aplicada duas vezes', true);

// Conta fora do ar
await bloquear(GOLP, true);
reg('bloqueada não recebe mensagem', cod(await msg(VIT, GOLP, AD, 'oi'), '42501'));
await bloquear(GOLP, false);
reg('desbloqueada volta a receber', await msg(VIT, GOLP, AD, 'voltou') === 'voltou');

// Denúncia segura a exclusão
reg('denúncia pendente segura a exclusão', await barreira(GOLP) === 'denuncia_em_analise');
reg('e a função recusa mesmo chamada direto', cod(await excluir(GOLP), 'P0001:denuncia_em_analise'));
reg('quem denunciou não fica preso', await barreira(VIT) === null);
await como(ADM, `update reports set status = 'resolved' where ad_id = '${AD}' returning 1`);

// Exclusão preserva a prova
await db.exec(`insert into favorites (user_id, ad_id) values ('${VIT}', '${AD}');
  insert into contact_messages (name, email, phone, subject, message) values ('Golp', 'golp@teste.local', '34', 'CPF 123 do Golp', 'x'), ('Vit', 'vit@teste.local', '34', 'Assunto da vit', 'y');
  insert into admin_audit_log (admin_id, action, target_type, target_id, details) values ('${ADM}', 'invite_user', 'user', '${GOLP}', '{"email":"golp@teste.local"}'), ('${ADM}', 'invite_user', 'user', '${VIT}', '{"email":"vit@teste.local"}');
  insert into auth.one_time_tokens (user_id, relates_to) values ('${GOLP}', 'golp@teste.local'), ('${VIT}', 'vit@teste.local');
  update auth.users set email_change = 'novo@golp.local', recovery_token = 'abc' where id = '${GOLP}'`);
const r = await excluir(GOLP);
reg('exclui depois da análise', !/^\w{5}:/.test(String(r)), r);
reg('a denúncia continua', await um(`select count(*)::int from reports where ad_id = '${AD}'`) === 1);
const conversa = (await db.query(`select content from messages where ad_id = '${AD}' order by created_at`)).rows.map(x => x.content);
reg('a vítima mantém o que escreveu; o que o excluído escreveu sai', conversa.filter(c => c.includes('removida')).length === 1 && conversa.includes('tenho interesse'), conversa);
reg('e lê a própria conversa', await como(VIT, `select count(*)::int from messages where ad_id = '${AD}'`) === conversa.length);
const a = (await db.query(`select * from ads where id = '${AD}'`)).rows[0];
reg('o anúncio ficou vazio e fora do ar', a.status === 'deleted' && a.title_pt === 'Anúncio removido' && !a.description && !a.city && a.price === null && a.images.length === 0 && !JSON.stringify(a).includes('Joao'), a);
reg('o anúncio sem conversa nem denúncia foi apagado', await um(`select count(*)::int from ads where id = '${LIVRE}'`) === 0);
reg('favorito do anúncio saiu', await um(`select count(*)::int from favorites where ad_id = '${AD}'`) === 0);
const resto = JSON.stringify((await db.query(`select (select jsonb_agg(c) from contact_messages c) c, (select jsonb_agg(l) from admin_audit_log l) l, (select jsonb_agg(t) from auth.one_time_tokens t) t, (select jsonb_agg(u) from auth.users u) u`)).rows);
reg('nenhum e-mail nem assunto do excluído sobrou', !/golp@teste|novo@golp|CPF 123|"abc"/.test(resto), resto);
reg('os dados dos outros ficaram', /vit@teste\.local/.test(resto) && /Assunto da vit/.test(resto));
reg('não dá para responder a conta excluída', cod(await msg(VIT, GOLP, AD, 'ei'), '42501'));
await como(GOLP, `update profiles set name = 'Joao', city = 'Uberaba' where id = '${GOLP}' returning 1`);
await como(GOLP, `update user_secrets set phone_whatsapp = '34999990000' where id = '${GOLP}' returning 1`);
reg('acesso antigo não regrava o nome nem o telefone', await um(`select p.name || coalesce(p.city, '') || coalesce(s.phone_whatsapp, '') from profiles p join user_secrets s on s.id = p.id where p.id = '${GOLP}'`) === 'Conta excluída');
reg('os outros seguem editando o perfil', await como(VIT, `update profiles set city = 'Passos' where id = '${VIT}' returning city`) === 'Passos');
await msg(COMP, OUTRO, AD2, 'vende?');
reg('comprador que saiu também não recebe resposta', !/^\w{5}:/.test(String(await excluir(COMP))) && cod(await msg(OUTRO, COMP, AD2, 'sim'), '42501'));

// Avisos de cobrança
for (const x of ['payment_after_cancel', 'chargeback_past_cycle', 'plan_difference_to_refund', 'block_cancel_failed'])
  await db.query(`insert into webhook_failures (gateway, event_type, reason, details) values ('pagarme', 'x', $1, $2)`, [x, JSON.stringify({ userId: VIT })]);
const p = await um(`select pendencias_admin(now() - interval '1 hour', true)`);
const titulos = p.novos.filter(n => n.tipo === 'cobranca').map(n => n.titulo);
reg('as quatro situações novas chegam ao admin com texto próprio', titulos.length === 4 && !titulos.some(t => t.includes('pagamento a devolver')), titulos);
reg('funções internas fechadas ao público', cod(await como(VIT, `select anonimizar_conta('${VIT}')`), '42501') && cod(await como(null, `select conta_excluida('${VIT}')`, 'anon'), '42501'));

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO CERTO');
process.exit(falhas ? 1 : 0);
