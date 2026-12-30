// Promoção uma vez por CPF/CNPJ (segredo escondido) e renovação de anúncio vencido (30/12/2026).
// Uso: PGLITE_DIR=<pasta com @electric-sql/pglite> node scripts/validacao/promocao-e-renovacao-pglite.mjs
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (nome, ok, extra = '') => { if (!ok) falhas++; console.log((ok ? 'OK    ' : 'FALHA ') + nome, ok ? '' : JSON.stringify(extra)); };
const como = async (uid, papel, q) => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: uid === ADM ? 'aal2' : 'aal1' })]);
  await db.exec('set role ' + papel);
  try { return (await db.query(q)).rows; } catch (e) { return e.message; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
for (const m of ['20261230100000_data_de_alteracao_do_anuncio.sql', '20261230110000_limites_avaliacoes_termino_e_exclusao.sql', '20261230120000_promocao_uma_vez_por_documento.sql']) await db.exec(migration(m));
await db.exec(migration('20261230120000_promocao_uma_vez_por_documento.sql')); // repetir não pode trocar o segredo nem falhar

const [ANA, BIA, ADM] = ['a', 'b', 'c'].map(c => `${c.repeat(8)}-1111-4111-8111-111111111111`);
for (const u of [ANA, BIA, ADM]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())`, [u, `${u}@teste.local`]);
  await db.query(`insert into profiles (id, name) values ($1, 'Teste') on conflict (id) do nothing`, [u]);
  await db.query(`insert into user_secrets (id) values ($1) on conflict (id) do nothing`, [u]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);

const segredo = `select value from platform_settings where key = 'promo_documento_secret'`;
const valor = (await como(null, 'service_role', segredo))[0]?.value;
reg('o servidor lê o segredo, com 64 caracteres', valor?.length === 64, valor?.length);
for (const [quem, uid, papel] of [['visitante', null, 'anon'], ['usuário', ANA, 'authenticated'], ['administrador', ADM, 'authenticated']]) {
  const r = await como(uid, papel, segredo);
  reg(`${quem} não vê o segredo`, !JSON.stringify(r).includes(valor), 'visível');
}

const anuncio = async status => (await como(null, 'service_role', `insert into ads (user_id, category_id, title_pt, description, price, status, expires_at) values ('${ANA}', (select id from categories limit 1), 'Touro', 'Animal bom', 10, '${status}', ${status === 'expired' ? "now() - interval '1 day'" : 'null'}) returning id`));
await db.exec(`insert into categories (id, name_pt, slug) values ('cat-x', 'X', 'cat-x') on conflict do nothing`).catch(() => {});
const criado = await anuncio('expired'); const id = criado[0]?.id;
reg('anúncio vencido criado', !!id, criado);
const renovar = `update ads set status = 'pending' where id = '${id}' and status = 'expired' returning status`;
reg('outra pessoa não renova', (await como(BIA, 'authenticated', renovar)).length === 0);
reg('o dono não pula a análise', typeof await como(ANA, 'authenticated', `update ads set status = 'active' where id = '${id}'`) === 'string');
const r = await como(ANA, 'authenticated', renovar);
reg('o dono renova: vai para análise', r[0]?.status === 'pending', r);
reg('renovar duas vezes não faz nada', (await como(ANA, 'authenticated', renovar)).length === 0);
const apr = await como(ADM, 'authenticated', `update ads set status = 'active', expires_at = null where id = '${id}' returning status, expires_at`);
reg('aprovado, volta sem validade', apr[0]?.status === 'active' && apr[0]?.expires_at === null, apr);
await db.query('select expire_ads()');
reg('a rotina de vencimento não o derruba de novo', (await db.query('select status from ads where id = $1', [id])).rows[0].status === 'active');
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
