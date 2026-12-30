// Exercita 20261231110000 e 20261231120000 (pausa da equipe, avaliações, tamanhos, situação da
// verificação) sobre a estrutura completa do banco, em memória.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-8-pglite.mjs
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANA, BIA, CAIO, ADM] = [1, 2, 3, 4].map(id);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: 'aal2' })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const falhou = (v, cod) => String(v).startsWith(cod);

await db.exec(migration('20261230110000_limites_avaliacoes_termino_e_exclusao.sql'));
for (const [u, n] of [[ANA, 'ana'], [BIA, 'bia'], [CAIO, 'caio'], [ADM, 'adm']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${n}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
const cat = await um('select id from categories limit 1');
const criar = async dono => {
  const ad = await como(dono, `insert into ads (user_id, category_id, title_pt, price, status) values ('${dono}', '${cat}', 'Touro', 10, 'pending') returning id`);
  await como(ADM, `update ads set status = 'active' where id = '${ad}' returning id`);
  return ad;
};
const mudar = (quem, ad, set, papel) => como(quem, `update ads set ${set} where id = '${ad}' returning status`, papel);
const marca = ad => um('select pausado_pela_equipe from ads where id = $1', [ad]);

const AD = await criar(BIA);
await mudar(ADM, AD, `status = 'paused'`);
reg('defeito antes: vendedor reativa o que o admin pausou', await mudar(BIA, AD, `status = 'active'`) === 'active');
await db.query(`insert into messages (ad_id, sender_id, receiver_id, content) values ($1, $2, $3, 'Ainda tem?')`, [AD, ANA, BIA]);
const avaliar = (extra = '', valor = '') => `insert into seller_reviews (seller_id, reviewer_id, rating, comment${extra}) values ('${BIA}', '${ANA}', 5, 'ok'${valor}) returning rating`;
await como(ANA, avaliar());
reg('defeito antes: avaliação migra para outro vendedor', await como(ANA, `update seller_reviews set seller_id = '${CAIO}' where reviewer_id = '${ANA}' returning rating`) === 5);
await db.exec('delete from seller_reviews');
await db.exec(`update profiles set kyc_status = 'rejected' where id = '${CAIO}'`);
await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
await db.exec(`update profiles set kyc_status = 'rejected' where id = '${CAIO}'`);
await db.query(`select set_config('request.jwt.claims', '', false)`);
reg('defeito antes: visitante lê verificação recusada', await como(null, `select kyc_status from profiles where id = '${CAIO}'`, 'anon') === 'rejected');

const m = migration('20261231110000_correcoes_rodada_8.sql');
await db.exec(m); await db.exec(m);
reg('primeira migration aplicada duas vezes', true);
reg('entre as duas, o site antigo ainda lê a coluna', await como(null, `select kyc_status from profiles where id = '${CAIO}'`, 'anon') === 'rejected');

// 1. Pausa
reg('vendedor pausa e reativa o próprio', await mudar(BIA, AD, `status = 'paused'`) === 'paused' && await marca(AD) === false && await mudar(BIA, AD, `status = 'active'`) === 'active');
reg('admin pausa: fica marcado', await mudar(ADM, AD, `status = 'paused'`) === 'paused' && await marca(AD) === true);
reg('vendedor não reativa', falhou(await mudar(BIA, AD, `status = 'active'`), '42501'));
reg('vendedor não tira a marca', falhou(await mudar(BIA, AD, `pausado_pela_equipe = false`), '42501') && await marca(AD) === true);
reg('nem tirando a marca junto com a reativação', falhou(await mudar(BIA, AD, `status = 'active', pausado_pela_equipe = false`), '42501'));
reg('vendedor edita e envia para análise; a marca fica', await mudar(BIA, AD, `status = 'pending', title_pt = 'Touro 2', pausado_pela_equipe = false`) === 'pending' && await marca(AD) === true);
reg('na análise não publica nem pausa', falhou(await mudar(BIA, AD, `status = 'active'`), '42501') && falhou(await mudar(BIA, AD, `status = 'paused'`), '42501'));
reg('admin aprova: a marca sai e o vendedor volta a mandar', await mudar(ADM, AD, `status = 'active'`) === 'active' && await marca(AD) === false
  && await mudar(BIA, AD, `status = 'paused'`) === 'paused' && await mudar(BIA, AD, `status = 'active'`) === 'active');
const DOADM = await criar(ADM);
reg('admin pausa e reativa o próprio anúncio', await mudar(ADM, DOADM, `status = 'paused'`) === 'paused' && await marca(DOADM) === false && await mudar(ADM, DOADM, `status = 'active'`) === 'active');
await mudar(null, AD, `status = 'paused'`, 'service_role');
reg('pausa automática do servidor não prende o vendedor', await mudar(BIA, AD, `status = 'active'`) === 'active');
const NASCE = await como(BIA, `insert into ads (user_id, category_id, title_pt, price, status, pausado_pela_equipe) values ('${BIA}', '${cat}', 'Novo', 1, 'pending', true) returning pausado_pela_equipe`);
reg('anúncio novo nunca nasce marcado', NASCE === false, NASCE);

// 2. Avaliações
reg('avalia normalmente', await como(ANA, avaliar()) === 5);
reg('corrige nota e comentário', await como(ANA, `update seller_reviews set rating = 4, comment = 'bom' where reviewer_id = '${ANA}' returning rating`) === 4);
for (const c of [`seller_id = '${CAIO}'`, `reviewer_id = '${CAIO}'`, `created_at = '2020-01-01'`])
  reg(`não muda ${c.split(' ')[0]}`, falhou(await como(ANA, `update seller_reviews set ${c} where reviewer_id = '${ANA}' returning rating`), '42501'));
reg('apaga a própria', await como(ANA, `delete from seller_reviews where reviewer_id = '${ANA}' returning rating`) === 4);
reg('não escolhe a data', falhou(await como(ANA, avaliar(', created_at', `, '2020-01-01'`)), '42501'));
reg('leitura continua pública', await como(null, 'select count(*) from seller_reviews', 'anon') === 0);

// 3. Tamanhos
reg('comentário enorme recusado', falhou(await como(ANA, avaliar().replace(`'ok'`, `repeat('a', 5000)`)), '23514'));
reg('denúncia enorme recusada', falhou(await como(null, `insert into reports (ad_id, reason) values ('${AD}', repeat('a', 5000))`, 'anon'), '23514'));
reg('denúncia normal entra', !falhou(await como(null, `insert into reports (ad_id, reason) values ('${AD}', 'Outro')`, 'anon'), '2'));
for (const c of ['phone_whatsapp', 'street', 'complement', 'neighborhood', 'number', 'zip_code'])
  reg(`${c} enorme recusado`, falhou(await como(ANA, `update user_secrets set ${c} = repeat('9', 5000) where id = '${ANA}' returning id`), '23514'));
reg('dados normais entram', await como(ANA, `update user_secrets set phone_whatsapp = '(31) 99999-0000', street = 'Rua A' where id = '${ANA}' returning street`) === 'Rua A');

// 4. Situação da verificação
const k = migration('20261231120000_kyc_status_privado.sql');
await db.exec(k); await db.exec(k);
for (const [quem, papel] of [[null, 'anon'], [ANA, 'authenticated']]) {
  reg(`${papel}: coluna fechada`, falhou(await como(quem, `select kyc_status from profiles where id = '${CAIO}'`, papel), '42501'));
  reg(`${papel}: nem filtrando por ela`, falhou(await como(quem, `select count(*) from profiles where kyc_status = 'rejected'`, papel), '42501'));
  reg(`${papel}: nome e selo continuam`, await como(quem, `select name || verified from profiles where id = '${CAIO}'`, papel) === 'caiofalse');
}
reg('cada um lê a própria situação', await como(CAIO, 'select meu_kyc_status()') === 'rejected' && await como(ANA, 'select meu_kyc_status()') === 'none');
reg('visitante não chama a função', falhou(await como(null, 'select meu_kyc_status()', 'anon'), '42501'));
reg('dono ainda salva o perfil', await como(CAIO, `update profiles set bio = 'oi' where id = '${CAIO}' returning bio`) === 'oi');
reg('servidor lê tudo', await como(null, `select kyc_status from profiles where id = '${CAIO}'`, 'service_role') === 'rejected');
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
