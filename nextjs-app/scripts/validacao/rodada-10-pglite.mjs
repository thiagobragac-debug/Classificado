// Exercita 20261231140000 (tamanhos, endereço do anúncio, vendedor em análise, telefone, KYC, limites,
// desistências, registro do admin, avisos de cobrança, leilão antigo) sobre a estrutura completa do banco.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/rodada-10-pglite.mjs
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
const cod = (v, c) => String(v).startsWith(c);
const NOVA = '20261231140000_correcoes_rodada_10.sql';
const pasta = new URL('../../supabase/migrations/', import.meta.url);
for (const m of fs.readdirSync(pasta).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
for (const [u, n] of [[ANA, 'ana'], [BIA, 'bia'], [CAIO, 'caio'], [ADM, 'adm']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${n}@teste.local`]);
}
await db.query('update user_secrets set is_admin = true where id = $1', [ADM]);
await db.query(`update user_secrets set phone_whatsapp = '34999990000' where id = $1`, [BIA]);
const cat = await um('select id from categories limit 1');
const anunciar = (dono, extra = '', valor = '') => como(dono, `insert into ads (user_id, category_id, title_pt, price, status${extra}) values ('${dono}', '${cat}', 'Touro', 10, 'pending'${valor}) returning id`);
const mudar = (quem, ad, set) => como(quem, `update ads set ${set} where id = '${ad}' returning slug`);
const visivel = async (n, quem = null, papel = 'anon') => await como(quem, `select count(*)::int from profiles where name = '${n}'`, papel) === 1;

const adBia = await anunciar(BIA);
await mudar(ADM, adBia, `status = 'active'`);
reg('defeito antes: o dono troca o endereço do anúncio', await mudar(BIA, adBia, `status = 'pending', slug = 'a&b'`) === 'a&b');
reg('defeito antes: vendedor some enquanto a edição é analisada', !await visivel('bia'));
await mudar(ADM, adBia, `status = 'active', slug = 'touro-bia'`);
reg('defeito antes: país sem limite de tamanho', !cod(await como(ANA, `update profiles set country = repeat('x', 200) where id = '${ANA}' returning 1`), '23514'));
await db.exec(`update profiles set country = 'Brasil' where id = '${ANA}'`);

const m = migration(NOVA);
const antes = await um(`select updated_at::text from ads where id = '${adBia}'`);
await db.exec(m); await db.exec(m);
reg('migration aplicada duas vezes, sem contar como alteração do anúncio', await um(`select updated_at::text from ads where id = '${adBia}'`) === antes);
reg('o que já estava no ar recebeu a data de publicação', !!await um(`select publicado_em from ads where id = '${adBia}'`));
reg('os gatilhos continuam ligados', await um(`select count(*)::int from pg_trigger where tgrelid = 'ads'::regclass and not tgisinternal and tgenabled <> 'O'`) === 0);

// 1. Tamanhos
const x = n => `repeat('x', ${n})`;
for (const [n, q] of [['país do perfil', `update profiles set country = ${x(101)} where id = '${ANA}' returning 1`], ['complemento do endereço', `insert into profile_secrets (id, complement) values ('${ANA}', ${x(201)}) on conflict (id) do update set complement = excluded.complement returning 1`]]) reg(`recusado: ${n} grande demais`, cod(await como(ANA, q), '23514'), await como(ANA, q));
for (const [c, v] of [['currency', x(11)], ['subcategory_id', x(101)], ['country', x(101)], ['tags_pt', `array_fill('a'::text, array[21])`], ['tags_pt', `array[${x(3000)}]`], ['tags_es', `array[${x(3000)}]`]]) reg(`recusado: anúncio com ${c} grande demais`, cod(await anunciar(ANA, `, ${c}`, `, ${v}`), '23514'));
reg('20 palavras-chave de 60 letras passam', !cod(await anunciar(ANA, ', tags_pt', `, array_fill(${x(60)}, array[20])`), '23'));

// 2. Endereço do anúncio
reg('o dono não troca mais o endereço', await mudar(BIA, adBia, `status = 'pending', slug = 'outro'`) === 'touro-bia');
reg('o admin troca, no formato certo', await mudar(ADM, adBia, `slug = 'touro-novo'`) === 'touro-novo' && cod(await mudar(ADM, adBia, `slug = 'a&b'`), '23514'));

// 3. Vendedor em análise
reg('continua visível enquanto a edição é analisada', await visivel('bia'));
reg('quem nunca foi publicado segue fora', !await visivel('ana'));
reg('o dono não se declara publicado', await (async () => { const a = await anunciar(CAIO, ', publicado_em', ', now()'); await mudar(CAIO, a, 'publicado_em = now()'); return !await visivel('caio') && await um(`select publicado_em from ads where id = '${a}'`) === null; })());
await mudar(ADM, adBia, `status = 'rejected'`);
reg('edição recusada: sai do ar', !await visivel('bia'));
await mudar(ADM, adBia, `status = 'active'`);
await mudar(BIA, adBia, `status = 'paused'`);
reg('pausar e reativar continua funcionando', await mudar(BIA, adBia, `status = 'active'`) === 'touro-novo');

// 4. KYC
const kyc = (u, a, extra = "'cpf'") => como(u, `insert into verification_requests (user_id, document_front, document_back, selfie, type) values ('${u}', '${a}', '${u}/2.jpg', '${u}/3.jpg', ${extra}) returning id`);
for (const p of [`${ANA}/../${BIA}/1.jpg`, `${ANA}/%2e%2e/${BIA}/1.jpg`, `${ANA}/1.jpg?x`, `${ANA}/1.jpg#x`, `${BIA}/1.jpg`]) reg('documento recusado: ' + p.slice(37), cod(await kyc(ANA, p), '42501'));
reg('tipo grande demais recusado', cod(await kyc(ANA, `${ANA}/1.jpg`, x(31)), '23514'));
reg('documento da própria pasta aceito', !/^\d{5}:/.test(await kyc(ANA, `${ANA}/1735600000_front.jpg`)));

// 5 e 6. Telefone e verificação de terceiros
reg('usuário comum vê o telefone', await como(ANA, `select get_seller_phone('${adBia}')`) === '34999990000');
await db.query('update user_secrets set is_blocked = true where id = $1', [ANA]);
reg('bloqueado não vê', await como(ANA, `select get_seller_phone('${adBia}')`) === null);
await db.query('update user_secrets set is_blocked = false where id = $1', [ANA]);
await db.exec(`set session_replication_role = replica; update profiles set kyc_status = 'approved' where id = '${BIA}'; set session_replication_role = default`);
const ver = u => como(u, `select usuario_kyc_aprovado('${BIA}')`);
reg('verificação: só a própria pessoa e o admin', await ver(BIA) === true && await ver(ADM) === true && await ver(ANA) === false);
reg('documento do verificado continua travado', cod(await como(BIA, `update user_secrets set document_number = '1' where id = '${BIA}' returning 1`), '42501'));

// 7. Limites
const criarExcluir = async () => { const a = await anunciar(CAIO); if (cod(a, 'P0001')) return a; await mudar(CAIO, a, `status = 'deleted'`); return 'ok'; };
let criados = 0, ult; while ((ult = await criarExcluir()) === 'ok' && criados < 60) criados++;
reg('criar e excluir em série para em 30 por dia', criados === 29 && String(ult).includes('novos por dia'), [criados, ult]); // com o do teste 3, 30
reg('o admin não tem esse limite', !/^\w{5}:/.test(await anunciar(ADM)));
const falar = () => como(ANA, `insert into messages (sender_id, receiver_id, ad_id, content) values ('${ANA}', '${BIA}', '${adBia}', 'oi') returning id`);
let ok = 0, msg; for (let i = 0; i < 9; i++) { msg = await falar(); if (!String(msg).includes('Rate limit')) ok++; }
reg('mensagens: 8 por hora para a mesma pessoa', ok === 8, [ok, msg]);
reg('trava de pedidos simultâneos nas mensagens e denúncias', await um(`select count(*)::int from pg_proc where proname in ('check_message_rate_limit', 'check_report_rate_limit') and prosrc like '%pg_advisory_xact_lock%'`) === 2);
const den = await como(CAIO, `insert into reports (ad_id, reporter_id, reason) values ('${adBia}', '${CAIO}', 'Golpe ou fraude')`);
reg('denúncia continua funcionando', await um('select count(*)::int from reports') === 1, den);

// 8. Desistências depois do vencimento
await db.exec(`update user_secrets set plan = 'pro' where id = '${BIA}'; set session_replication_role = replica; update profiles set plan_expires_at = now() - interval '1 day' where id = '${BIA}'; set session_replication_role = default`);
const sub = (n, st, cancel) => db.query(`insert into subscriptions (id, user_id, plan, price, gateway, status, billing_cycle, cancel_at_period_end, current_period_start, current_period_end) values ($1, $2, 'Produtor PRO', 79, 'pagarme', $3, 'monthly', $4, now() - interval '31 days', now() - interval '1 day')`, [id(n), BIA, st, cancel]);
await sub(5, 'cancelled', false); await sub(6, 'cancelled', true); await sub(7, 'active', false);
await db.exec(`select enforce_plan_expiration('${BIA}')`);
const st = Object.fromEntries((await db.query('select left(id::text, 1) i, status from subscriptions')).rows.map(r => [r.i, r.status]));
reg('a desistência continua registrada; as vencidas vencem', st[5] === 'cancelled' && st[6] === 'expired' && st[7] === 'expired', st);
reg('o plano voltou ao grátis', await um(`select plan::text from user_secrets where id = '${BIA}'`) === 'free');

// 9. Registro do admin
await db.exec(`insert into contact_messages (id, name, email, subject, message) values ('${id(8)}', 'Zé', 'ze@x.local', 'Oi', 'segredo do zé')`);
await como(ADM, `update contact_messages set status = 'resolved', resolved_at = now() where id = '${id(8)}' returning 1`);
await como(ADM, `insert into platform_settings (key, value) values ('teste_cfg', 'valor privado') on conflict (key) do update set value = excluded.value returning 1`);
const log = (await db.query(`select action, target_id, details::text d from admin_audit_log where target_type in ('contact_messages', 'platform_settings') order by action`)).rows;
reg('mensagens e configurações ficam registradas, sem o conteúdo', log.length === 2 && log[1].target_id === 'teste_cfg' && !/segredo|privado|Zé/.test(JSON.stringify(log)) && log[0].d.includes('resolved_at'), log);

// 10. Aviso de cobrança ao admin
await db.query(`insert into webhook_failures (gateway, reason, details) values ('pagarme', 'plan_difference_refunded', $1), ('pagarme', 'sem_vinculo', '{}'), ('pagarme', 'gateway_id_not_saved', '{"subscriptionId":"abcdef12-x"}')`, [JSON.stringify({ subscriptionId: id(7) })]);
await db.query(`update subscriptions set status = 'active' where id = $1`, [id(7)]);
reg('o site antigo não recebe o tipo novo', !JSON.stringify(await um(`select pendencias_admin(now() - interval '1 hour')`)).includes('cobranca'));
const p = await um(`select pendencias_admin(now() - interval '1 hour', true)`);
const cob = p.novos.filter(n => n.tipo === 'cobranca').map(n => n.titulo).sort();
reg('falhas de cobrança chegam ao aviso do admin; as sem ação, não', cob.length === 2 && cob[0].startsWith('Assinatura abcdef12: compra') && cob[1].startsWith('bia: diferença'), cob);
await db.query(`update subscriptions set status = 'cancelled' where id = $1`, [id(7)]);
await db.exec(`insert into webhook_failures (gateway, reason, details) select 'pagarme', r, '{"subscriptionId":"${id(6)}"}' from unnest(array['payment_on_superseded_subscription', 'replaced_subscription_cancel_failed', 'refund_cancel_failed', 'plan_difference_excess']) r`);
const cob2 = (await um(`select pendencias_admin(now() - interval '1 hour', true)`)).novos.filter(n => n.tipo === 'cobranca').map(n => n.titulo);
reg('diferença devolvida na desistência não vira aviso; os quatro motivos novos, sim', cob2.length === 5 && !cob2.some(t => /diferença de plano devolvida|pagamento a devolver/.test(t)), cob2);
reg('pendências só para o servidor', cod(await como(ANA, 'select pendencias_admin(now(), true)'), '42501') && cod(await como(null, 'select pendencias_admin(now())', 'anon'), '42501'));

// 11 e 12. Leilão antigo e funções sem uso
reg('leilão antigo só leitura', cod(await como(ANA, `insert into auctions (ad_id) values ('${adBia}') returning id`), '42501') && !cod(await como(null, 'select count(*) from auctions', 'anon'), '42501'));
reg('funções sem uso saíram', await um(`select count(*)::int from pg_proc where proname in ('place_bid_atomic', 'get_platform_stats', 'search_ads', 'search_ads_ids_within_radius', 'increment_ad_views', 'get_sellers_ranked')`) === 0);
reg('lance por lote continua de pé', await um(`select count(*)::int from pg_proc where proname = 'place_lot_bid_atomic'`) === 1);

// 13. Recuperação de senha
const marca = async (sessao, marcar) => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: ANA, role: 'authenticated', session_id: sessao })]);
  await db.exec('set role authenticated');
  try { await db.query('insert into pending_password_recovery (session_id, user_id) values ($1, $2)', [marcar, ANA]); return 'ok'; } catch (e) { return e.code; }
  finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); }
};
reg('recuperação: marca a própria sessão, e só ela', await marca(id(9), id(9)) === 'ok' && await marca(id(9), id(8)) === '42501' && await marca(id(9), id(9)) === '23505');

// 14 e 15. Armazenamento
const enviar = (u, balde, nome) => como(u, `insert into storage.objects (bucket_id, name, owner) values ('${balde}', '${nome}', '${u}') returning 1`);
reg('banner sem plano recusado', cod(await enviar(ANA, 'profile-banners', `${ANA}/b.webp`), '42501'));
await db.exec(`update user_secrets set plan_id = (select id::text from plans where has_banner limit 1) where id = '${CAIO}'`);
const b1 = await enviar(CAIO, 'profile-banners', `${CAIO}/b.webp`);
reg('banner com o plano aceito', b1 === 1, b1);
reg('avatar aceito', await enviar(ANA, 'avatars', `${ANA}/a.webp`) === 1);
await db.exec(`insert into storage.objects (bucket_id, name, owner, created_at) select 'avatars', '${ANA}/v' || g || '.webp', '${ANA}', now() - interval '3 days' from generate_series(1, 59) g`);
reg('teto de arquivos da conta', cod(await enviar(ANA, 'avatars', `${ANA}/z.webp`), '42501') && await enviar(CAIO, 'avatars', `${CAIO}/z.webp`) === 1);
const teto = u => um(`select conta_no_teto_de_arquivos('${u}', 'ad-images')`);
await db.exec(`insert into storage.objects (bucket_id, name) select 'ad-images', '${ANA}/draft/f' || g || '.webp' from generate_series(1, 599) g`);
const quase = await teto(ANA);
await db.exec(`insert into storage.objects (bucket_id, name) values ('ad-images', '${ANA}/draft/ultima.webp')`);
reg('fotos: teto de 600 arquivos no grátis, contando os gravados pelo servidor', quase === false && await teto(ANA) === true && await teto(CAIO) === false);
const guardar = (n, criado) => db.query(`insert into storage.objects (bucket_id, name, created_at) values ('ad-images', $1, $2)`, [n, criado]);
await db.exec(`delete from storage.objects where name like '%/draft/%'`);
await guardar(`${BIA}/draft/antiga.v2.webp`, '2026-06-01');
await guardar(`${BIA}/draft/nova.v2.webp`, new Date());
reg('limpeza: arquivos de antes de 2027 e os recentes ficam', (await db.query('select * from arquivos_sem_uso()')).rows.length === 0);
// O mesmo filtro com as datas recuadas, para provar o que ele separa sem esperar 60 dias.
await db.exec((await um(`select pg_get_functiondef('arquivos_sem_uso(int)'::regprocedure)`)).replace('2027-01-01', '2026-01-01'));
await db.exec(`set session_replication_role = replica; update ads set images = array['https://x.supabase.co/storage/v1/object/public/ad-images/${BIA}/draft/emuso.v2.webp'] where id = '${adBia}'; set session_replication_role = default`);
for (const n of [`${BIA}/draft/emuso.v2.webp`, `${BIA}/draft/emuso.v2.thumb.webp`, `${BIA}/draft/sobra.v2.webp`, `${BIA}/draft/sobra.v2.thumb.webp`, 'capas/admin.webp']) await guardar(n, '2026-07-01');
const sobras = (await db.query('select nome from arquivos_sem_uso()')).rows.map(r => r.nome.split('/').pop()).sort();
reg('limpeza: só o que nenhuma tabela cita', sobras.join() === 'antiga.v2.webp,sobra.v2.thumb.webp,sobra.v2.webp', sobras);
reg('limpeza e teto só para o servidor', cod(await como(ANA, 'select count(*) from arquivos_sem_uso()'), '42501') && cod(await como(ANA, `select conta_no_teto_de_arquivos('${ANA}', 'avatars')`), '42501'));

// 16 e 17
reg('um pedido em análise por vez, mesmo com cliques simultâneos', await um(`select count(*)::int from pg_indexes where indexname in ('reports_uma_em_analise', 'verificacao_uma_em_analise') and indexdef like '%UNIQUE%'`) === 2);
await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, 'longo@teste.local', now(), $2)`, [id(9), JSON.stringify({ name: 'n'.repeat(200) })]);
await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [id(9), 'n'.repeat(200)]);
reg('nome de 200 letras cria a conta', (await um(`select slug from profiles where id = '${id(9)}'`))?.length === 159);

console.log(falhas ? `${falhas} falha(s)` : 'tudo certo');
process.exit(falhas ? 1 : 0);
