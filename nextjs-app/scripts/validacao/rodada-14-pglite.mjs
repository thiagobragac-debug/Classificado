// Exercita 20261231180000 e 20261231190000 (verificação, denúncia, situação do anúncio, nome público) sobre a
// estrutura completa do banco. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-14-pglite.mjs
import fs from 'node:fs';
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [VEND, NOVO, OUTRO, ADM] = [1, 2, 3, 4].map(id);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: 'aal2' })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const visitante = q => como(null, q, 'anon');
const cod = (v, c) => String(v).startsWith(c);
const [NOVA, DEPOIS] = ['20261231180000_correcoes_rodada_14.sql', '20261231190000_nome_completo_privado.sql'];
const pasta = new URL('../../supabase/migrations/', import.meta.url);
for (const m of fs.readdirSync(pasta).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
for (const [u, n, e] of [[VEND, 'Maria Aparecida', 'Fazenda Boa Vista'], [NOVO, 'Joao da Silva', ''], [OUTRO, 'Outro', null], [ADM, 'Adm', null]]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${u[0]}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query('update profiles set name = $2, display_name = $3 where id = $1', [u, n, e]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${u[0]}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
const cat = await um('select id from categories limit 1');
const criar = (dono, status) => como(dono, `insert into ads (user_id, category_id, title_pt, description, price, city, status) values ('${dono}', '${cat}', 'Touro', 'x', 10, 'Uberaba', '${status}') returning id`);
const pedir = u => como(u, `insert into verification_requests (user_id, document_front, document_back, selfie, type, cpf_cnpj, status)
  values ('${u}', '${u}/a.jpg', '${u}/b.jpg', '${u}/c.jpg', 'cpf', '52998224725', 'pending') returning status`);
const situacao = u => como(u, 'select meu_kyc_status()');
const visivel = async u => (await visitante(`select count(*)::int from profiles where id = '${u}'`)) === 1;
const FOTO = `${VEND}/touro.webp`;
const denuncia = (quem, nome) => como(quem, `select arquivo_de_denuncia('${nome}')`);

const AD = await criar(VEND, 'pending');
await como(ADM, `update ads set status = 'active' where id = '${AD}' returning 1`);
await db.query('alter table ads disable trigger user');
await db.query('update ads set images = $2 where id = $1', [AD, [`https://x.supabase.co/storage/v1/object/public/ad-images/${FOTO}`]]);
await db.query('alter table ads enable trigger user');
await como(OUTRO, `insert into reports (ad_id, reporter_id, reason) values ('${AD}', '${OUTRO}', 'Golpe ou fraude') returning 1`);

// Defeitos antes da migration
await pedir(OUTRO);
reg('defeito antes: pedido enviado e o perfil segue "não enviado"', (await situacao(OUTRO)) !== 'pending');
reg('defeito antes: o código do vendedor revela a denúncia', (await denuncia(NOVO, `${VEND}/`)) === true);
const R = await criar(NOVO, 'draft');
await como(NOVO, `update ads set status = 'expired' where id = '${R}' returning 1`);
reg('defeito antes: perfil nunca aprovado fica público', await visivel(NOVO));
reg('defeito antes: visitante lê o nome completo', (await visitante(`select name from profiles where id = '${VEND}'`)) === 'Maria Aparecida');

await db.exec(migration(NOVA));
await db.exec(migration(NOVA)); // repetir não pode quebrar

reg('pedido antigo parado passa a "em análise"', (await situacao(OUTRO)) === 'pending');
reg('pedido novo: em análise', (await pedir(NOVO)) === 'pending' && (await situacao(NOVO)) === 'pending');
await como(null, `update verification_requests set status = 'rejected' where user_id = '${NOVO}' returning 1`, 'service_role');
await como(null, `update profiles set kyc_status = 'rejected' where id = '${NOVO}' returning 1`, 'service_role');
reg('recusado continua recusado até reenviar', (await situacao(NOVO)) === 'rejected');
reg('reenviou: em análise', (await pedir(NOVO)) === 'pending' && (await situacao(NOVO)) === 'pending');
for (const v of ['approved', 'pending']) {
  await como(VEND, `update profiles set kyc_status = '${v}' where id = '${VEND}' returning 1`);
  reg(`ninguém se marca "${v}" sem pedido`, (await situacao(VEND)) !== v);
}
await como(null, `update profiles set kyc_status = 'approved', verified = true where id = '${OUTRO}' returning 1`, 'service_role');
await como(OUTRO, `update profiles set bio = 'oi' where id = '${OUTRO}' returning 1`);
reg('quem já foi aprovado não volta para análise', (await situacao(OUTRO)) === 'approved');

reg('denúncia: terceiro não descobre nem com o arquivo inteiro', (await denuncia(NOVO, `${VEND}/`)) === false && (await denuncia(NOVO, FOTO)) === false);
reg('denúncia: a foto do próprio dono segue protegida', (await denuncia(VEND, FOTO)) === true);

reg('perfil nunca aprovado deixa de ser público', !(await visivel(NOVO)));
reg('perfil com anúncio no ar segue público', await visivel(VEND));
const P = await criar(NOVO, 'pending');
reg('dono não marca como vencido', cod(await como(NOVO, `update ads set status = 'expired' where id = '${P}' returning 1`), '42501'));
for (const s of ['paused', 'expired', 'active']) reg(`dono não cria anúncio já "${s}"`, cod(await criar(NOVO, s), '42501'));
reg('dono segue pausando e reativando o que está no ar', (await como(VEND, `update ads set status = 'paused' where id = '${AD}' returning status`)) === 'paused'
  && (await como(VEND, `update ads set status = 'active' where id = '${AD}' returning status`)) === 'active');
reg('a rotina do sistema segue vencendo anúncios', (await um(`update ads set status = 'expired' where id = $1 returning status`, [AD])) === 'expired');
reg('vencido que já esteve no ar mantém o perfil público', await visivel(VEND));
reg('dono renova o vencido', (await como(VEND, `update ads set status = 'pending' where id = '${AD}' returning status`)) === 'pending');
let n = 0; for (; n < 40; n++) if (cod(await criar(NOVO, 'pending'), 'P0001')) break;
reg('a fila de análise para em 10', n + 1 === 10, n);

await db.exec(migration(DEPOIS));
const nomes = async u => [await visitante(`select nome_publico from profiles where id = '${VEND}'`), await como(u, `select nome_publico from profiles where id = '${VEND}'`)];
reg('visitante e logado leem só o nome da fazenda', (await nomes(OUTRO)).every(x => x === 'Fazenda Boa Vista'));
reg('nome completo negado a visitante, a logado e ao administrador pelo navegador', (await Promise.resolve([
  await visitante(`select name from profiles where id = '${VEND}'`), await como(OUTRO, `select name from profiles where id = '${VEND}'`), await como(ADM, `select name from profiles where id = '${VEND}'`)])).every(x => cod(x, '42501')));
await como(ADM, `update ads set status = 'active' where id = '${AD}' returning 1`);
await db.query('update profiles set verified = true where id = $1', [VEND]);
for (const [n, q] of [['vendedores em destaque', "select name from get_localized_top_sellers(null, null, null, 4)"], ['busca', "select seller_name from search_ads('Touro')"],
  ['visão de destaque', 'select name from top_sellers_view'], ['visão de perfis', `select name from public_profiles where id = '${VEND}'`]])
  reg(`${n}: nome da fazenda, para visitante e logado`, (await visitante(q)) === 'Fazenda Boa Vista' && (await como(OUTRO, q)) === 'Fazenda Boa Vista', await visitante(q));
reg('sem nome de exibição, vale o nome', (await um('select nome_publico from profiles where id = $1', [NOVO])) === 'Joao da Silva');
reg('a própria pessoa lê e altera o nome dela', (await como(VEND, 'select meu_nome()')) === 'Maria Aparecida'
  && (await como(VEND, `update profiles set name = 'Maria A.' where id = '${VEND}' returning 1`)) === 1 && (await como(VEND, 'select meu_nome()')) === 'Maria A.');
reg('visitante não chama meu_nome', cod(await visitante('select meu_nome()'), '42501'));
reg('o servidor lê o nome completo', (await como(null, `select name from profiles where id = '${VEND}'`, 'service_role')) === 'Maria A.');
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
