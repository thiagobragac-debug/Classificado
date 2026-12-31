// Exercita 20261231160000 (arquivos, prova da denúncia, exclusão, leilões, auditoria, busca do admin) sobre a
// estrutura completa do banco. Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-13-pglite.mjs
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
const NOVA = '20261231160000_correcoes_rodada_13.sql';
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
const PLANO = await um(`update plans set has_video = true, has_banner = false where name ilike '%pro%' returning id`);
await db.query('update user_secrets set plan_id = $1 where id = $2', [PLANO, GOLP]);
const anunciar = async (dono, campos = {}) => {
  const c = { title_pt: 'Touro barato', description: 'pix antecipado', price: 10, ...campos };
  const a = await como(dono, `insert into ads (user_id, category_id, title_pt, description, price, city, status) values ('${dono}', '${cat}', '${c.title_pt}', '${c.description}', ${c.price}, 'Uberaba', 'pending') returning id`);
  await como(ADM, `update ads set status = 'active' where id = '${a}' returning 1`);
  return a;
};
const enviar = (u, b, n) => como(u, `insert into storage.objects (bucket_id, name, owner) values ('${b}', '${n}', '${u}') returning name`);
const mover = (u, de, para, b) => como(u, `update storage.objects set name = '${para}'${b ? `, bucket_id = '${b}'` : ''} where name = '${de}' returning name`);
const moveu = async (u, de, para, b) => (await mover(u, de, para, b)) === para;
const servidor = q => como(null, q, 'service_role');

// Defeitos antes da migration
await enviar(GOLP, 'kyc-docs', `${GOLP}/a.jpg`);
reg('defeito antes: move documento para a pasta da vítima', await moveu(GOLP, `${GOLP}/a.jpg`, `${VIT}/a.jpg`));
const LEIL = await um(`insert into auction_events (title, date, status, accepts_bids) values ('Sem término', now() - interval '72 hours', 'live', true) returning id`);
const LOTE = await um(`insert into auction_lots (auction_id, lot_number, title, min_bid) values ('${LEIL}', '1', 'Boi', 100) returning id`);
await db.exec(`update user_secrets set phone_whatsapp = '34999998888' where id in ('${COMP}', '${VIT}')`);
const lance = (u, l, v) => como(u, `select place_lot_bid_atomic('${l}', ${v})`);
reg('defeito antes: lance 72 h depois do início', (await lance(COMP, LOTE, 100)).success === true);

const m = migration(NOVA);
const cancelado = async (nome) => {
  const e = await um(`insert into auction_events (title, date, status) values ('${nome}', now() - interval '90 days', 'cancelled') returning id`);
  const l = await um(`insert into auction_lots (auction_id, lot_number, title, min_bid) values ('${e}', '1', 'Boi', 100) returning id`);
  return um(`insert into auction_lot_bids (lot_id, user_id, amount) values ('${l}', '${COMP}', 100) returning id`);
};
const antigo = await cancelado('Cancelado há meses');
await db.exec(m);
const recente = await cancelado('Cancelado depois');
await db.exec(m);
const avisado = b => um(`select cancel_notified_at is not null from auction_lot_bids where id = '${b}'`);
reg('cancelamento antigo não gera e-mail agora', await avisado(antigo) === true);
reg('reaplicar não cala um aviso que ainda falta', await avisado(recente) === false);
reg('migration aplicada duas vezes', true);

// 1. Arquivos
await enviar(GOLP, 'kyc-docs', `${GOLP}/b.jpg`); await enviar(GOLP, 'avatars', `${GOLP}/b.jpg`);
reg('documento não vai para outra pasta', !await moveu(GOLP, `${GOLP}/b.jpg`, `${VIT}/b.jpg`));
reg('foto de perfil não vai para outra pasta', !await moveu(GOLP, `${GOLP}/b.jpg`, `${VIT}/${GOLP}/b.jpg`));
reg('foto de perfil não vira banner sem plano', !await moveu(GOLP, `${GOLP}/b.jpg`, `${GOLP}/c.jpg`, 'profile-banners'));
reg('vídeo só na própria pasta', cod(await enviar(GOLP, 'ad-videos', `draft/${VIT}/v.mp4`), '42501') && await enviar(GOLP, 'ad-videos', `draft/${GOLP}/v.mp4`) === `draft/${GOLP}/v.mp4`);
await db.exec(`insert into storage.objects (bucket_id, name, owner) select 'avatars', '${VIT}/x' || g, '${GOLP}' from generate_series(1, 70) g`);
reg('arquivo alheio não ocupa a cota da vítima', await enviar(VIT, 'avatars', `${VIT}/meu.jpg`) === `${VIT}/meu.jpg`);
await db.exec(`insert into storage.objects (bucket_id, name, owner) select 'ad-images', '${VIT}/s' || g, null from generate_series(1, 700) g`);
reg('foto que o servidor gravou para a pessoa conta', await servidor(`select conta_no_teto_de_arquivos('${VIT}', 'ad-images')`) === true);
for (const n of ['doc', 'verso', 'selfie']) await enviar(COMP, 'kyc-docs', `${COMP}/${n}.jpg`);
const apagar = (u, n) => como(u, `delete from storage.objects where name = '${n}' returning name`);
await como(COMP, `insert into verification_requests (user_id, document_front, document_back, selfie, status, cpf_cnpj, type) values ('${COMP}', '${COMP}/doc.jpg', '${COMP}/verso.jpg', '${COMP}/selfie.jpg', 'pending', '52998224725', 'cpf')`);
reg('pedido de verificação enviado', await um(`select count(*)::int from verification_requests where user_id = '${COMP}'`) === 1);
reg('documento em análise não é apagado', await apagar(COMP, `${COMP}/doc.jpg`) === undefined);
await db.exec(`update verification_requests set status = 'rejected' where user_id = '${COMP}'`);
reg('recusado, pode apagar', await apagar(COMP, `${COMP}/doc.jpg`) === `${COMP}/doc.jpg`);

// 2. Denúncia
const AD = await anunciar(GOLP);
await db.exec(`insert into storage.objects (bucket_id, name, owner) values ('ad-images', '${GOLP}/1_golpe.webp', null), ('ad-images', '${GOLP}/2_outra.webp', null)`);
await db.exec(`alter table ads disable trigger user; update ads set images = array['https://x/storage/v1/object/public/ad-images/${GOLP}/1_golpe.webp'] where id = '${AD}'; alter table ads enable trigger user`);
await como(VIT, `insert into reports (ad_id, reporter_id, reason, ad_snapshot) values ('${AD}', '${VIT}', 'Golpe', '{"title_pt":"forjado"}')`);
await como(GOLP, `update ads set title_pt = 'limpo', description = 'limpo', images = '{}', status = 'pending' where id = '${AD}' returning 1`);
const foto = await um(`select ad_snapshot from reports where ad_id = '${AD}'`);
reg('denúncia guarda o anúncio original, não o que o navegador manda', foto?.title_pt === 'Touro barato' && foto.description === 'pix antecipado' && foto.images.length === 1, foto);
reg('foto denunciada não é apagada pelo dono', await apagar(GOLP, `${GOLP}/1_golpe.webp`) === undefined);
reg('as outras fotos dele são', await apagar(GOLP, `${GOLP}/2_outra.webp`) === `${GOLP}/2_outra.webp`);
reg('quem não é admin não lê a cópia', await como(GOLP, 'select count(*)::int from reports') === 0);
const anonimo = () => como(null, `insert into reports (ad_id, reason) values ('${AD}', 'x')`, 'anon');
const barreira = u => servidor(`select impedimento_exclusao('${u}')`);
reg('denúncia identificada segura a exclusão', await barreira(GOLP) === 'denuncia_em_analise');
await db.exec(`update reports set status = 'dismissed'`);
await anonimo(); reg('a primeira anônima também', await barreira(GOLP) === 'denuncia_em_analise');
await db.exec(`update reports set status = 'dismissed'`);
await anonimo(); reg('anônima repetida depois da análise não prende', await um(`select count(*)::int from reports where status = 'pending'`) === 1 && await barreira(GOLP) === null, await barreira(GOLP));

// 3. Leilões
reg('sem término marcado, 48 h depois não há mais lance', (await lance(VIT, LOTE, 200)).error === 'Este leilão já terminou.');
reg('quem está na frente não apaga o telefone', cod(await como(COMP, `update user_secrets set phone_whatsapp = null where id = '${COMP}' returning 1`), '42501:telefone_preso'));
reg('nem troca por zeros', cod(await como(COMP, `update user_secrets set phone_whatsapp = '00000000' where id = '${COMP}' returning 1`), '42501:telefone_preso'));
reg('mas troca por outro válido', await como(COMP, `update user_secrets set phone_whatsapp = '34988887777' where id = '${COMP}' returning phone_whatsapp`) === '34988887777');
reg('quem não deu lance apaga', await como(VIT, `update user_secrets set phone_whatsapp = null where id = '${VIT}' returning 'ok'`) === 'ok');
await servidor('select advance_scheduled_auctions()');
reg('sem o segredo, o leilão fecha do mesmo jeito', await um(`select status::text from auction_events where id = '${LEIL}'`) === 'closed' && await um('select count(*)::int from net.pedidos') === 0);
await db.exec(`insert into vault.decrypted_secrets values ('cron_secret', 'z'); update auction_events set status = 'live' where id = '${LEIL}'`);
await servidor('select advance_scheduled_auctions()'); await servidor('select advance_scheduled_auctions()');
reg('fechou com lance: pede o aviso ao vencedor, uma vez', await um(`select count(*)::int from net.pedidos where url like '%notify-auction-winners'`) === 1);

// 4. Exclusão sem rastro
const JO = id(6);
await db.exec(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('${JO}', 'jo@teste.local', now(), '{"name":"Joao Silva"}');
  insert into profiles (id, name) values ('${JO}', 'Joao Silva') on conflict do nothing; insert into user_secrets (id, email) values ('${JO}', 'jo@teste.local') on conflict do nothing;
  update user_secrets set phone_whatsapp = '34977776666' where id = '${JO}'`);
const ADJ = await anunciar(JO, { title_pt: 'Fazenda do Joao Silva 34977776666', description: 'fale com Joao Silva' });
await como(ADM, `update ads set description = 'texto do admin' where id = '${ADJ}' returning 1`);
await como(ADM, `update profiles set name = 'Joao S. Silva' where id = '${JO}' returning 1`);
await como(VIT, `insert into messages (ad_id, sender_id, receiver_id, content) values ('${ADJ}', '${VIT}', '${JO}', 'oi')`);
await como(VIT, `insert into reports (ad_id, reporter_id, reason) values ('${ADJ}', '${VIT}', 'x')`); await db.exec(`update reports set status = 'resolved'`);
await db.exec(`insert into contact_messages (name, phone, subject, message) values ('Joao', '+55 (34) 97777-6666', 'so telefone', 'z')`);
const sobra = async () => { const n = []; for (const { t } of (await db.query(`select format('%I.%I', schemaname, tablename) t from pg_tables where schemaname in ('public', 'auth')`)).rows)
  if (await um(`select exists (select 1 from ${t} x where x::text ~* 'joao|97777|jo@teste')`)) n.push(t); return n; };
reg('antes da exclusão os dados estão lá', (await sobra()).length >= 5);
reg('conta excluída', !cod(await servidor(`select anonimizar_conta('${JO}')`), 'P0001'));
reg('nome, telefone e e-mail não sobram em tabela nenhuma', (await sobra()).length === 0, await sobra());
reg('o registro ainda diz quem mexeu', await um(`select count(*)::int from admin_audit_log where target_id = '${ADJ}' and admin_id = '${ADM}'`) >= 1);

// 5. Administração
await db.exec(`insert into subscriptions (id, user_id, plan, price, status) values ('${id(7)}', '${VIT}', 'PRO', 79, 'active'); insert into seller_reviews (id, reviewer_id, seller_id, rating) values ('${id(8)}', '${VIT}', '${OUTRO}', 1)`);
await como(ADM, `update subscriptions set price = 1 where id = '${id(7)}' returning 1`);
await como(ADM, `delete from seller_reviews where id = '${id(8)}' returning 1`);
reg('mudança de cobrança e avaliação apagada ficam registradas', await um(`select count(*)::int from admin_audit_log where action in ('subscriptions.update', 'seller_reviews.delete')`) === 2);
const antes = await um('select count(*)::int from admin_audit_log');
await como(VIT, `update profiles set city = 'Passos' where id = '${VIT}' returning 1`); await como(ADM, `update profiles set city = 'Passos' where id = '${ADM}' returning 1`);
reg('cliente e o próprio perfil do admin não entram', await um('select count(*)::int from admin_audit_log') === antes);
await db.exec(`update profiles set display_name = 'Fazenda São José', country = 'BO' where id = '${OUTRO}'; update user_secrets set phone_whatsapp = '(34) 95555-4444' where id = '${OUTRO}'`);
const buscar = (b, p = '') => servidor(`select id from admin_filtrar_usuarios('${b}', '', '${p}', '', 10, 0)`);
reg('busca pelo nome público sem acento, pelo telefone e pela Bolívia', (await Promise.all([buscar('fazenda sao jose'), buscar('34 95555'), buscar('', 'Bolívia'), buscar('outro@')])).every(x => x === OUTRO));
reg('número curto não vira busca por telefone', await buscar('34') === undefined);
await db.exec(`update user_secrets set is_blocked = true where id = '${ADM}'`);
reg('administrador bloqueado perde os poderes', await como(ADM, 'select is_admin()') === false);
await db.exec(`update user_secrets set is_blocked = false where id = '${ADM}'`);
reg('desbloqueado volta', await como(ADM, 'select is_admin()') === true);
await db.exec(`insert into platform_settings (key, value) values ('novo_provedor_secret', 'x'), ('stripe_pub_key', 'pk') on conflict (key) do nothing`);
reg('segredo novo não é lido por visitante; chave pública é', await como(null, `select string_agg(key, ',') from platform_settings where key in ('novo_provedor_secret', 'stripe_pub_key')`, 'anon') === 'stripe_pub_key');
await db.query(`insert into webhook_failures (gateway, event_type, reason, details) values ('pagarme', 'x', 'promo_reajuste_failed', $1)`, [JSON.stringify({ userId: VIT })]);
reg('desconto que não voltou ao preço cheio avisa o admin', JSON.stringify(await um(`select pendencias_admin(now() - interval '1 hour', true)`)).includes('desconto do primeiro mês'));

// 6. Cupons
reg('cupom de 500% recusado', cod(await um(`insert into coupons (code, discount_type, discount_value) values ('X', 'percentage', 500)`).catch(e => e.code), '23514'));
const CUP = await um(`insert into coupons (code, discount_type, discount_value, usage_count) values ('Y', 'percentage', 10, 2) returning id`);
await db.exec(`insert into coupon_redemptions (coupon_id, user_id, subscription_id) values ('${CUP}', '${VIT}', '${id(7)}')`);
await servidor(`select revert_coupon_usage('${CUP}', '${VIT}')`); await servidor(`select revert_coupon_usage('${CUP}', '${VIT}')`);
reg('devolver o cupom duas vezes desconta uma', await um(`select usage_count from coupons where id = '${CUP}'`) === 1);

// 7. Página inicial
await db.exec(`update profiles set verified = true where id = '${OUTRO}'`); await anunciar(OUTRO);
reg('vendedores em destaque mostram o nome público', await como(null, `select name from get_localized_top_sellers(null, null, null, 4)`, 'anon') === 'Fazenda São José');
reg('funções internas fechadas ao público', cod(await como(VIT, `select compromisso_com_leilao('${VIT}')`), '42501') && cod(await como(VIT, `select conta_no_teto_de_arquivos('${VIT}', 'avatars')`), '42501'));

console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO CERTO');
process.exit(falhas ? 1 : 0);
