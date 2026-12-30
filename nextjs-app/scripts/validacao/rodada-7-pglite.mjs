// Exercita 20261230110000 (limites, avaliações, CPF, término do leilão, exclusão de conta) sobre a
// estrutura completa do banco, em memória. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-7-pglite.mjs
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANA, BIA, CAIO, ADM] = [1, 2, 3, 4].map(id);
// Roda como a API do site faria: papel + token da pessoa. Devolve o valor ou o código do erro.
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const falhou = (v, cod) => String(v).startsWith(cod);

for (const [u, n] of [[ANA, 'ana'], [BIA, 'bia'], [CAIO, 'caio'], [ADM, 'adm']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do update set email = excluded.email`, [u, `${n}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
const cat = await um('select id from categories limit 1');
const anuncio = (dono, titulo, extra = '', valores = '') =>
  `insert into ads (user_id, category_id, title_pt, price, status${extra}) values ('${dono}', '${cat}', ${titulo}, 10, 'pending'${valores}) returning id`;

reg('defeito antes: título de 200 mil letras entra', /^[0-9a-f-]{36}$/.test(await como(BIA, anuncio(BIA, `repeat('a', 200000)`))));
await db.exec('delete from ads');
const CPF = '52998224725';
await db.query('update user_secrets set document_number = $1 where id = $2', [CPF, CAIO]);
reg('defeito antes: CPF ocupado barra a dona', falhou(await como(ANA, `update user_secrets set document_number = '${CPF}' where id = '${ANA}' returning id`), '23505'));

const m = migration('20261230110000_limites_avaliacoes_termino_e_exclusao.sql');
await db.exec(m); await db.exec(m);
reg('migration aplicada duas vezes', true);

// 1 e 2: textos e fila
reg('título enorme recusado', falhou(await como(BIA, anuncio(BIA, `repeat('a', 200000)`)), '23514'));
reg('descrição enorme recusada', falhou(await como(BIA, anuncio(BIA, `'Touro'`, ', description', `, repeat('a', 2000000)`)), '23514'));
reg('nome de perfil enorme recusado', falhou(await como(BIA, `update profiles set name = repeat('a', 9999) where id = '${BIA}' returning id`), '23514'));
let ok = 0, barrado = '';
for (let i = 0; i < 12; i++) { const r = await como(BIA, anuncio(BIA, `'Touro ${i}'`)); if (/^[0-9a-f-]{36}$/.test(r)) ok++; else barrado = r; }
reg('fila de análise para em 10 no plano Grátis', ok === 10 && /anuncios em analise/.test(barrado), { ok, barrado });
reg('editar um que já está em análise continua possível', /^[0-9a-f-]{36}$/.test(await como(BIA, `update ads set title_pt = 'Touro novo' where title_pt = 'Touro 0' returning id`)));
reg('o servidor não é limitado', /^[0-9a-f-]{36}$/.test(await como(null, anuncio(BIA, `'Do servidor'`), 'service_role')));

// 3 e 4: contato e avaliação
await db.query(`update user_secrets set phone_whatsapp = '31999990000' where id = $1`, [BIA]);
await como(null, `update ads set status = 'active' where title_pt = 'Touro 1' returning id`, 'service_role');
const AD = await um(`select id from ads where title_pt = 'Touro 1'`);
const avaliar = quem => `insert into seller_reviews (seller_id, reviewer_id, rating) values ('${BIA}', '${quem}', 5) returning rating`;
reg('avaliar sem ter falado: recusado', falhou(await como(ANA, avaliar(ANA)), '42501'));
reg('abre o WhatsApp do vendedor', await como(ANA, `select get_seller_phone('${AD}')`) === '31999990000');
reg('depois disso avalia', await como(ANA, avaliar(ANA)) === 5);
await db.query(`insert into messages (ad_id, sender_id, receiver_id, content) values ($1, $2, $3, 'Ainda tem?')`, [AD, CAIO, BIA]);
reg('quem conversou no chat avalia', await como(CAIO, avaliar(CAIO)) === 5);
reg('a lista de contatos não é pública', falhou(await como(ANA, 'select count(*) from contatos_vendedor'), '42501'));
await db.exec(`insert into auth.users (id, email) select gen_random_uuid(), 'v' || g || '@teste.local' from generate_series(1, 41) g;
  insert into profiles (id, name) select id, 'v' from auth.users where email like 'v%@teste.local' on conflict (id) do nothing;
  insert into contatos_vendedor (user_id, seller_id) select '${CAIO}', id from auth.users where email like 'v%@teste.local' limit 40;`);
reg('41º vendedor no mesmo dia: barrado', /limite_diario/.test(await como(CAIO, `select get_seller_phone('${AD}')`)));
await db.exec(`update contatos_vendedor set created_at = now() - interval '25 hours'`);
reg('no dia seguinte volta a funcionar', await como(CAIO, `select get_seller_phone('${AD}')`) === '31999990000');

// 5: CPF
const gravarCpf = u => `update user_secrets set document_number = '${CPF}' where id = '${u}' returning document_number`;
reg('CPF gravado por outro não barra a dona', await como(ANA, gravarCpf(ANA)) === CPF);
await como(null, `update profiles set kyc_status = 'approved' where id = '${ANA}' returning id`, 'service_role');
reg('identidade conferida reserva o CPF', falhou(await como(BIA, gravarCpf(BIA)), '23505'));
reg('com pontos também', falhou(await como(BIA, gravarCpf(BIA).replace(CPF, '529.982.247-25')), '23505'));
reg('segunda aprovação com o mesmo CPF: recusada', falhou(await como(null, `update profiles set kyc_status = 'approved' where id = '${CAIO}' returning id`, 'service_role'), '23505'));
reg('a dona segue editando o endereço', await como(ANA, `update user_secrets set street = 'Rua A' where id = '${ANA}' returning street`) === 'Rua A');

// 6: leilão
const ev = await um(`insert into auction_events (title, date, status, min_bid, step) values ('Leilão', now() - interval '1 hour', 'live', 100, 10) returning id`);
const lote = await um(`insert into auction_lots (auction_id, lot_number, title, min_bid) values ($1, '1', 'Lote', 100) returning id`, [ev]);
const lance = (u, v) => como(u, `select place_lot_bid_atomic('${lote}', ${v})`);
let r = await lance(ANA, 200);
reg('lance sem telefone: recusado com o caminho', r.success === false && /telefone/.test(r.error), r);
await db.query(`update user_secrets set phone_whatsapp = '(31) 98888-0000' where id = $1`, [ANA]);
r = await lance(ANA, 200); reg('com telefone: aceito', r.success === true, r);
await db.query(`update auction_events set ends_at = now() - interval '1 minute' where id = $1`, [ev]);
r = await lance(BIA, 300); reg('depois do término: recusado', r.success === false && /terminou/.test(r.error), r);
await db.exec('select advance_scheduled_auctions()');
reg('encerra na hora marcada', await um('select status from auction_events where id = $1', [ev]) === 'closed');
await db.exec(`insert into auction_events (title, date, status) values ('Sem fim novo', now() - interval '47 hours', 'live'), ('Sem fim velho', now() - interval '49 hours', 'live'), ('Demonstração', '2030-12-14', 'live')`);
await db.exec('select advance_scheduled_auctions()');
reg('sem término: 48 h como antes, e o de demonstração segue no ar', await um(`select string_agg(status, ',' order by title) from auction_events where title <> 'Leilão'`) === 'live,live,closed');
reg('término antes do início: recusado', await db.query(`insert into auction_events (title, date, ends_at) values ('x', now(), now() - interval '1 day')`).then(() => false, e => e.code === '23514'));

// 7: exclusão
await db.query(`insert into transactions (user_id, ad_id, amount, plan_type) values ($1, $2, 10, 'pro')`, [BIA, AD]).catch(e => reg('transação de teste', false, e.message));
await db.query(`insert into subscriptions (user_id, plan, status, price) values ($1, 'Produtor PRO', 'expired', 49)`, [BIA]);
await db.query(`insert into contact_messages (name, email, subject, message) values ('Bia', 'BIA@teste.local', 'x', 'meus dados')`);
await db.query(`insert into auth.identities (user_id, provider) values ($1, 'google')`, [BIA]);
reg('pessoa comum não chama a exclusão', falhou(await como(ANA, `select anonimizar_conta('${BIA}')`), '42501'));
const excluir = u => como(null, `select anonimizar_conta('${u}')`, 'service_role');
reg('administrador não é excluído', /conta_de_administrador/.test(await excluir(ADM)));
await db.query(`update auction_events set status = 'live', ends_at = null where id = $1`, [ev]);
reg('maior lance em leilão ao vivo: recusa', /maior_lance/.test(await excluir(ANA)));
await db.query(`update auction_events set status = 'closed' where id = $1`, [ev]);
await db.query(`insert into subscriptions (user_id, plan, status, price) values ($1, 'Produtor PRO', 'active', 49)`, [ANA]);
reg('com assinatura em curso: recusa', /assinatura_em_curso/.test(await excluir(ANA)));
await db.query(`update subscriptions set status = 'cancelled' where user_id = $1`, [ANA]);
await db.exec(`update messages set content = 'segredo' where sender_id = '${CAIO}'`);
for (const u of [ANA, BIA, CAIO]) { const v = await excluir(u); reg('exclui a conta', !/:/.test(String(v)), v); }
reg('excluir de novo não quebra', !/:/.test(String(await excluir(BIA))));
const sobra = (await db.query(`select
  (select count(*) from ads where user_id in ('${ANA}','${BIA}','${CAIO}'))::int anuncios,
  (select count(*) from auth.users where email in ('ana@teste.local','bia@teste.local','caio@teste.local'))::int emails,
  (select count(*) from auth.identities)::int google,
  (select count(*) from user_secrets where id in ('${ANA}','${BIA}','${CAIO}') and (email is not null or document_number is not null or phone_whatsapp is not null or street is not null))::int dados,
  (select count(*) from profiles where id in ('${ANA}','${BIA}','${CAIO}') and name <> 'Conta excluída')::int nomes,
  (select count(*) from contact_messages where email ilike 'bia%')::int contato`)).rows[0];
reg('nenhum dado pessoal sobra', Object.values(sobra).every(v => v === 0), sobra);
reg('cobranças, transação e lances ficam', await um(`select (select count(*) from subscriptions) || '/' || (select count(*) from transactions) || '/' || (select count(*) from auction_lot_bids)`) === '2/1/1');
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
