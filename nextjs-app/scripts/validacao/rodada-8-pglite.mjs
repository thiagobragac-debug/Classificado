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
// 5. Fotos e vídeos (antes da segunda migration o site antigo ainda envia com a sessão)
const envia = (quem, balde, nome) => como(quem, `insert into storage.objects (bucket_id, name, owner) values ('${balde}', '${nome}', '${quem}') returning name`);
await db.exec(`insert into storage.objects (bucket_id, name) values ('ad-images', '${BIA}/draft/servidor.webp')`);
reg('site antigo ainda envia foto entre as duas', await envia(BIA, 'ad-images', `${BIA}/draft/a.webp`) === `${BIA}/draft/a.webp`);
reg('vendedor vê e apaga a foto gravada pelo servidor', await como(BIA, `delete from storage.objects where name = '${BIA}/draft/servidor.webp' returning name`) === `${BIA}/draft/servidor.webp`);
reg('ninguém vê a foto do outro pela listagem', await como(CAIO, `select count(*) from storage.objects where bucket_id = 'ad-images'`) === 0);
await db.exec(`update user_secrets set plan_id = (select id::text from plans where has_video limit 1) where id = '${BIA}'`);
const temVideo = await um(`select plan_id is not null from user_secrets where id = '${BIA}'`);
if (!temVideo) { await db.exec(`update plans set has_video = true`); await db.exec(`update user_secrets set plan_id = (select id::text from plans limit 1) where id = '${BIA}'`); }
const VID = `draft/${BIA}/1_a.mp4`, URLV = 'https://teste.supabase.co/storage/v1/object/public/ad-videos/';
const planoVideo = await um(`select exists(select 1 from user_secrets u join plans p on p.id::text = u.plan_id and p.has_video where u.id = '${BIA}')`);
if (planoVideo) {
  reg('envia vídeo novo', await envia(BIA, 'ad-videos', VID) === VID);
  await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  await db.query('update ads set video_url = $1 where id = $2', [URLV + VID, AD]);
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  await db.exec(`delete from storage.objects where bucket_id = 'ad-videos'`);
  reg('não reenvia por cima do vídeo em uso', falhou(await envia(BIA, 'ad-videos', VID), '42501'));
  reg('outro nome segue livre', await envia(BIA, 'ad-videos', `draft/${BIA}/2_b.mp4`) !== undefined);
} else reg('plano com vídeo disponível para o teste', false);
for (const v of ['1_a.mp4?x=1', '1%5Fa.mp4', './1_a.mp4', '1_a.mp4#t'])
  reg(`endereço de vídeo disfarçado recusado: ${v}`, falhou(await como(null, `update ads set video_url = '${URLV}draft/${BIA}/${v}' where id = '${AD}' returning id`, 'service_role'), '23514'));

// 6. CPF: o perfil não revela, a aprovação recusa
await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
await db.exec(`update user_secrets set document_number = '52998224725' where id = '${ANA}'`);
await db.exec(`update profiles set kyc_status = 'approved', verified = true where id = '${ANA}'`);
await db.query(`select set_config('request.jwt.claims', '', false)`);
reg('gravar CPF já verificado não dá erro que revele', await como(BIA, `update user_secrets set document_number = '529.982.247-25' where id = '${BIA}' returning 1`) === 1);
reg('aprovar o segundo com o mesmo CPF é recusado', falhou(await como(null, `update profiles set kyc_status = 'approved' where id = '${BIA}' returning id`, 'service_role'), '23505'));

// 7. Exclusão de conta
const imp = u => um('select impedimento_exclusao($1)', [u]);
const LEI = await um(`insert into auction_events (title, slug, date, ends_at, status) values ('L', 'l', now() - interval '2 days', now() - interval '1 hour', 'live') returning id`);
const LOTE = await um(`insert into auction_lots (auction_id, lot_number, title, current_bid) values ($1, '1', 'Lote', 100) returning id`, [LEI]);
const LANCE = await um('insert into auction_lot_bids (lot_id, user_id, amount) values ($1, $2, 100) returning id', [LOTE, CAIO]);
await db.query('update auction_lots set current_bid = 100 where id = $1', [LOTE]);
reg('maior lance ao vivo impede', await imp(CAIO) === 'maior_lance_em_leilao_ao_vivo');
await db.query(`update auction_events set status = 'closed' where id = $1`, [LEI]);
reg('venceu e ainda não foi avisado impede', await imp(CAIO) === 'venceu_leilao_recente');
await db.query('update auction_lot_bids set winner_notified_at = now() where id = $1', [LANCE]);
reg('avisado hoje ainda impede', await imp(CAIO) === 'venceu_leilao_recente');
reg('e a exclusão no banco também recusa', String(await como(null, `select anonimizar_conta('${CAIO}')`, 'service_role')).includes('venceu_leilao_recente'));
await db.query(`update auction_lot_bids set winner_notified_at = now() - interval '8 days' where id = $1`, [LANCE]);
reg('uma semana depois do aviso libera', await imp(CAIO) === null);
const comprar = q => db.query(`insert into subscriptions (user_id, plan, status, price, created_at) values ($1, 'PRO', 'pending', 1, now() - ${q}::interval)`, [CAIO]);
await comprar(`'1 minute'`); reg('compra em andamento impede', await imp(CAIO) === 'compra_em_andamento');
await db.exec(`update subscriptions set created_at = now() - interval '1 hour'`); reg('compra abandonada não prende', await imp(CAIO) === null);
const exc = await como(null, `select anonimizar_conta('${CAIO}')`, 'service_role');
reg('conta excluída', !/^[0-9A-Z]{5}:/.test(String(exc)) && await um(`select name from profiles where id = '${CAIO}'`) === 'Conta excluída', exc);
await db.exec(`update profiles set name = 'caio', kyc_status = 'rejected' where id = '${CAIO}'`).catch(() => {});
await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
await db.exec(`update profiles set name = 'caio', kyc_status = 'rejected' where id = '${CAIO}'`);
await db.exec(`update profiles set is_blocked = false where id = '${CAIO}'; update user_secrets set is_blocked = false where id = '${CAIO}'`);
await db.exec(`update user_secrets set document_number = null where id = '${ANA}'; update profiles set kyc_status = 'none' where id = '${ANA}'`);
await db.query(`select set_config('request.jwt.claims', '', false)`);

// Quem desiste repetidamente espera a equipe: só o servidor vê os pedidos, e o admin é avisado.
await db.exec(`insert into liberacoes_assinatura (user_id, desistencias) values ('${CAIO}', 2)`);
await db.exec(`insert into webhook_failures (gateway, event_type, reason, details) values ('pagarme', 'x', 'withdraw_repeated', '{"userId":"${CAIO}"}')`);
for (const [quem, papel] of [[null, 'anon'], [CAIO, 'authenticated'], [ADM, 'authenticated']]) reg(`liberação: ${papel} não lê direto`, falhou(await como(quem, 'select count(*) from liberacoes_assinatura', papel), '42501'));
reg('liberação: dono não se libera', falhou(await como(CAIO, `update liberacoes_assinatura set decisao = 'liberada' returning 1`), '42501'));
const pend = await como(null, "select pendencias_admin(now() - interval '1 hour')", 'service_role');
reg('liberação: entra nas pendências e nas novidades', pend.pendentes?.assinatura === 1 && ['assinatura', 'desistencia'].every(t => pend.novos.some(n => n.tipo === t && n.titulo === 'caio')), pend);
reg('pendências seguem só do servidor', falhou(await como(CAIO, 'select pendencias_admin(now())'), '42501'));
await db.exec("update liberacoes_assinatura set decisao = 'recusada'");
reg('liberação: decidida sai das pendências', (await como(null, 'select pendencias_admin(now())', 'service_role')).pendentes?.assinatura === undefined);
await db.exec(`insert into institutional_pages (id, title, group_name, content, content_es) values ('privacidade', 'P', 'G', '<ul><li data-i18n="inst_tpl_html_381"><strong data-i18n="inst_tpl_379">Logs de acesso:</strong></li></ul>', '<ul><li data-i18n="inst_tpl_html_381"><strong data-i18n="inst_tpl_379">Registros de acceso:</strong></li></ul>') on conflict (id) do update set content = excluded.content, content_es = excluded.content_es`);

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
reg('vendedor não envia mais foto direto', falhou(await envia(BIA, 'ad-images', `${BIA}/draft/c.webp`), '42501'));
reg('nem miniatura', falhou(await envia(BIA, 'ad-images', `${BIA}/draft/a.v2.thumb.webp`), '42501'));
reg('admin segue enviando banner', await envia(ADM, 'ad-images', `${ADM}/banners/x.webp`) !== undefined && !falhou(await envia(ADM, 'ad-images', `${ADM}/banners/y.webp`), '42501'));
reg('privacidade: prazo dos documentos entra uma vez, nos dois idiomas', await um(`select (length(content) - length(replace(content, '180 dias', ''))) = 8 and (length(content_es) - length(replace(content_es, '180 días', ''))) = 8 from institutional_pages where id = 'privacidade'`) === true);
reg('rotina de documentos cadastrada uma vez', await um(`select count(*) from rotinas_diarias where rota = 'purge-kyc-docs'`) === 1);

// Busca por distância: 320 anúncios em volta de Brasília, um longe e um rascunho perto.
await db.exec('alter table ads disable trigger user');
await db.exec(`insert into ads (user_id, category_id, title_pt, slug, price, status, lat, lng) select '${CAIO}', '${cat}', 'Perto ' || n, 'perto-' || n, 1, 'active', -15.8 + n * 0.0005, -47.9 from generate_series(1, 320) n`);
await db.exec(`insert into ads (user_id, category_id, title_pt, slug, price, status, lat, lng) values ('${CAIO}', '${cat}', 'Longe', 'longe', 1, 'active', -23.5, -46.6), ('${CAIO}', '${cat}', 'Rascunho perto', 'rasc', 1, 'draft', -15.8, -47.9)`);
await db.exec('alter table ads enable trigger user');
const raio = (km, onde = '') => `select count(*)::int from ads_no_raio(-15.8, -47.9, ${km}) ${onde}`;
reg('raio: passa dos 300', await como(null, raio(100), 'anon') === 320, await como(null, raio(100), 'anon'));
reg('raio: respeita a distância', await como(null, raio(1000), 'anon') === 321 && await como(null, raio(1), 'anon') < 100);
reg('raio: rascunho não aparece', await como(CAIO, raio(100, "where title_pt like 'Rascunho%'")) === 0);
reg('raio: valor absurdo devolve vazio', await como(null, raio(-1), 'anon') === 0 && await como(null, raio(99999), 'anon') === 0);
await db.exec(`update profiles set is_blocked = true where id = '${CAIO}'; update user_secrets set is_blocked = true where id = '${CAIO}'`).catch(async () => {
  await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false)`);
  await db.exec(`update profiles set is_blocked = true where id = '${CAIO}'; update user_secrets set is_blocked = true where id = '${CAIO}'`);
});
reg('raio: vendedor bloqueado some', await como(null, raio(100), 'anon') === 0);
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
