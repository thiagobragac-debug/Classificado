// Exercita 20261231130000 (fotos de terceiros, vídeo, tamanhos, lista de cadastrados, lances de
// conta bloqueada, registro do admin) sobre a estrutura completa do banco, em memória.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-9-pglite.mjs
import fs from 'node:fs';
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
const NOVA = '20261231130000_correcoes_rodada_9.sql';
const pasta = new URL('../../supabase/migrations/', import.meta.url);
for (const m of fs.readdirSync(pasta).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
for (const [u, n] of [[ANA, 'ana'], [BIA, 'bia'], [CAIO, 'caio'], [ADM, 'adm']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${n}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
const cat = await um('select id from categories limit 1');
const B = 'https://teste.supabase.co/storage/v1/object/public/ad-images/', V = B.replace('ad-images', 'ad-videos');
const anunciar = (dono, fotos, status = 'pending', extra = '', valor = '') => como(dono, `insert into ads (user_id, category_id, title_pt, price, status, images${extra}) values ('${dono}', '${cat}', 'Touro', 10, '${status}', array[${fotos.map(f => `'${f}'`)}]::text[]${valor}) returning id`);
const envelhecer = ad => db.exec(`set session_replication_role = replica; update ads set status = 'deleted', updated_at = now() - interval '181 days' where id = '${ad}'; set session_replication_role = default`);
const arquivar = async () => (await db.query('select * from arquivar_anuncios_antigos(50)')).rows[0];
const visiveis = (quem, papel) => como(quem, `select string_agg(name, ',' order by name) from profiles`, papel);

const FOTO = `${B}${BIA}/draft/a.v2.webp`, CAPA = `${B}${ADM}/banners/b.webp`;
const vitima = await anunciar(BIA, [FOTO]);
await como(ADM, `update ads set status = 'active' where id = '${vitima}' returning id`);
await db.query(`insert into banners (name, position, image_url, link_url, status) values ('b', 'home_top', $1, 'https://x.com', 'active')`, [CAPA]);
const ataque = await anunciar(ANA, [`${FOTO}?x=1`, CAPA]);
reg('defeito antes: anúncio aceita foto de outra pessoa', !falhou(ataque, '42501'), ataque);
await db.exec('begin'); await envelhecer(ataque);
reg('defeito antes: a rotina manda apagar a foto da vítima e o banner', (await arquivar())?.fotos_sem_uso.length === 2);
await db.exec('rollback');
reg('defeito antes: visitante lista quem nunca anunciou', String(await visiveis(null, 'anon')).includes('caio'));
await como(ADM, `update ads set price = 11 where id = '${vitima}' returning id`);
reg('defeito antes: ação do admin sem registro', await um('select count(*)::int from admin_audit_log') === 0);

const m = migration(NOVA);
await db.exec(m); await db.exec(m);
reg('migration aplicada duas vezes', true);

// 1 e 2. Mídias
await envelhecer(ataque);
const r1 = await arquivar();
reg('o anúncio malicioso já gravado não apaga nada de ninguém', r1.anuncio_id === ataque && r1.fotos_sem_uso.length === 0 && r1.video_sem_uso === null, r1);
for (const f of [`${FOTO}`, `${B}${ANA}/draft/x.webp?x=1`, `${B}${ANA}/draft/x%2e.webp`, `${B}${ANA}/../${BIA}/a.webp`]) reg('foto recusada: ' + f.slice(B.length + 30), falhou(await anunciar(ANA, [f]), '42501'));
const minhas = [`${B}${ANA}/draft/1.v2.webp`, `${B}${ANA}/draft/2.v2.webp`, `${B}${ANA}/draft/lote.webp`];
const meu = await anunciar(ANA, minhas);
reg('foto da própria pasta é aceita', !falhou(meu, '42501'), meu);
await db.exec(`set session_replication_role = replica; update ads set images = images || array['${CAPA}'], video_url = '${V}draft/${ANA}/v.mp4' where id = '${meu}'; set session_replication_role = default`);
reg('foto antiga fora do padrão continua valendo ao editar', !falhou(await como(ANA, `update ads set title_pt = 'Touro bom', images = array['${CAPA}'] || images[1:3] where id = '${meu}' returning id`), '42501'));
await db.exec(`insert into auction_events (id, title, slug, date, status, organizer) values ('${id(7)}', 'L', 'l', now(), 'live', 'O')`);
await db.exec(`insert into auction_lots (id, auction_id, lot_number, title, min_bid, images) values ('${id(8)}', '${id(7)}', '1', 'T', 100, array['${minhas[2]}?v=2'])`);
await envelhecer(meu);
const r2 = await arquivar();
reg('apaga as próprias, menos a usada no leilão e o banner', JSON.stringify(r2.fotos_sem_uso.sort()) === JSON.stringify(minhas.slice(0, 2)), r2);
reg('o vídeo também sai', r2.video_sem_uso === `${V}draft/${ANA}/v.mp4`, r2);
reg('usuário comum não chama o arquivamento', falhou(await como(ANA, 'select arquivar_anuncios_antigos(1)'), '42501'));
await db.exec(`set session_replication_role = replica; update user_secrets set plan = 'premium', plan_id = (select id from plans order by price desc limit 1) where id = '${CAIO}'; set session_replication_role = default`);
reg('vídeo na pasta de outra pessoa é recusado', falhou(await anunciar(CAIO, [], 'pending', ', video_url', `, '${V}draft/${BIA}/v.mp4'`), '42501'));
const comVideo = await anunciar(CAIO, [], 'draft', ', video_url', `, '${V}draft/${CAIO}/v.mp4'`);
reg('vídeo próprio é aceito', !falhou(comVideo, '42501') && !falhou(comVideo, '23514'), comVideo);

// 3. Tamanhos
reg('endereço gigante é recusado', falhou(await anunciar(ANA, [`${B}${ANA}/${'a'.repeat(25000)}.webp`]), '23514'));
reg('30 fotos de tamanho normal cabem', await um(`select octet_length(array(select '${B}${ANA}/draft/1234567890123_abcdefghijk.v2.webp' from generate_series(1, 30))::text) < 20000`));
reg('documento gigante é recusado', falhou(await db.exec(`set session_replication_role = replica; insert into verification_requests (user_id, cpf_cnpj) values ('${CAIO}', repeat('1', 500))`).catch(e => e.code), '23514'));
await db.exec('set session_replication_role = default');

// 4. Perfis: Bia tem anúncio ativo; Caio só rascunho; Ana só excluídos.
reg('visitante só vê quem anuncia', await visiveis(null, 'anon') === 'bia', await visiveis(null, 'anon'));
reg('cada um vê o próprio perfil e os anunciantes', await visiveis(CAIO) === 'bia,caio', await visiveis(CAIO));
await db.query(`insert into messages (ad_id, sender_id, receiver_id, content) values ($1, $2, $3, 'Oi')`, [vitima, ANA, BIA]);
reg('na conversa, os dois se veem', await visiveis(BIA) === 'ana,bia' && await visiveis(ANA) === 'ana,bia', await visiveis(BIA));
reg('quem está fora da conversa não vê', await visiveis(CAIO) === 'bia,caio');
reg('admin vê todos', await visiveis(ADM) === 'adm,ana,bia,caio');
await db.query('update user_secrets set is_blocked = true where id = $1', [BIA]);
reg('anunciante bloqueado some', await visiveis(null, 'anon') === null);
await db.query('update user_secrets set is_blocked = false where id = $1', [BIA]);

// 5. Lances de conta bloqueada
const lance = (u, v) => db.query(`insert into auction_lot_bids (lot_id, user_id, amount) values ($1, $2, $3)`, [id(8), u, v]);
await lance(BIA, 100); await lance(CAIO, 150); await lance(ANA, 200); await lance(CAIO, 250);
await db.exec(`update auction_lots set current_bid = 250`);
reg('usuário comum não anula', falhou(await como(ANA, `select anular_lances_da_conta('${CAIO}')`), '42501'));
const an = await como(ADM, `select anular_lances_da_conta('${CAIO}')`);
reg('saem todos os lances da conta e o lote volta ao maior que sobrou', an.lotes === 1 && an.lances === 2 && Number(await um('select current_bid from auction_lots')) === 200, an);
await db.exec(`update auction_events set status = 'closed'`);
reg('leilão encerrado não é mexido', (await como(ADM, `select anular_lances_da_conta('${ANA}')`)).lances === 0);
await db.exec('delete from auction_lot_bids');
await db.exec(`update auction_lots set current_bid = null`);

// 6. Registro do admin
const ultimo = async () => (await db.query('select action, target_id, details, admin_id from admin_audit_log order by created_at desc, ctid desc limit 1')).rows[0];
const total = () => um('select count(*)::int from admin_audit_log');
await como(ADM, `update ads set status = 'rejected' where id = '${vitima}' returning id`);
let u = await ultimo();
reg('recusar anúncio fica registrado, com antes e depois', u.action === 'ads.update' && u.target_id === vitima && u.admin_id === ADM && JSON.stringify(u.details.status) === '["active","rejected"]', u);
await como(ADM, `update plans set price = price + 1 where price > 0 returning id`);
u = await ultimo(); reg('mudar plano fica registrado', u.action === 'plans.update' && !!u.details.price, u);
await como(ADM, `insert into api_keys (partner_name, email, secret_hash) values ('P', 'p@p.local', 'segredo') returning id`);
u = await ultimo(); reg('chave de API registrada sem o segredo', u.action === 'api_keys.insert' && !JSON.stringify(u).includes('segredo'), u);
await como(ADM, `delete from auction_lots where id = '${id(8)}' returning id`);
u = await ultimo(); reg('excluir lote fica registrado', u.action === 'auction_lots.delete' && u.details.title?.[0] === 'T', u);
const n = await total();
await como(ADM, `update ads set views_count = views_count + 1 where id = '${vitima}' returning id`);
await como(CAIO, `update ads set title_pt = 'Outro' where id = '${comVideo}' returning id`);
await db.exec(`update plans set updated_at = now()`).catch(() => {});
reg('visita, usuário comum e rotina não geram registro', await total() === n);
reg('usuário comum não lê o registro', !await como(CAIO, 'select action from admin_audit_log limit 1'));
reg('funções sem uso saíram', await um(`select count(*)::int from pg_proc where proname in ('can_post_ad', 'get_localized_auctions', 'get_popular_tags')`) === 0);

console.log(falhas ? `${falhas} falha(s)` : 'tudo certo');
process.exit(falhas ? 1 : 0);
