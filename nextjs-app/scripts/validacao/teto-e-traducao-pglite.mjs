// Exercita 20261231100000 (teto de lance, tradução dos anúncios, texto da desistência) em memória.
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANA, BIA] = [1, 2].map(id);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel })]);
  await db.exec(`set role ${papel}`);
  try { return await um(q); } catch (e) { return `${e.code}:${e.message}`; } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); }
};
for (const m of ['20261230100000_data_de_alteracao_do_anuncio.sql', '20261230110000_limites_avaliacoes_termino_e_exclusao.sql']) await db.exec(migration(m));
for (const [u, n] of [[ANA, 'ana'], [BIA, 'bia']]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), $3)`, [u, `${n}@teste.local`, JSON.stringify({ name: n })]);
  await db.query(`insert into profiles (id, name) values ($1, $2) on conflict (id) do nothing`, [u, n]);
  await db.query(`insert into user_secrets (id, email, phone_whatsapp) values ($1, $2, '31999990000') on conflict (id) do update set phone_whatsapp = excluded.phone_whatsapp`, [u, `${n}@teste.local`]);
}
const ev = await um(`insert into auction_events (title, date, status, step) values ('L', now(), 'live', 50) returning id`);
const lote = async (n, min) => um(`insert into auction_lots (auction_id, lot_number, title, min_bid) values ('${ev}', '${n}', 'Lote', ${min}) returning id`);
const lance = (quem, l, v) => como(quem, `select place_lot_bid_atomic('${l}', ${v})`);
const L0 = await lote('0', 1000);
reg('defeito antes: 1º lance de 10x é aceito', (await lance(ANA, L0, 10000)).success === true);

await db.exec(`insert into institutional_pages (id, title, group_name, content, content_es) values ('termos', 'Termos', 'Legal', 'Basta pedir pelo e-mail contato@tauzeclass.com.br.', 'Alcanza con pedirlo a contato@tauzeclass.com.br.') on conflict (id) do update set content = excluded.content, content_es = excluded.content_es`);
const m = migration('20261231100000_teto_de_lance_traducao_e_desistencia.sql');
await db.exec(m); await db.exec(m);
reg('aplicada duas vezes', true);
reg('Termos citam o botão', /painel, aba Assinatura/.test(await um(`select content from institutional_pages where id = 'termos'`)) && /pestaña Suscripción/.test(await um(`select content_es from institutional_pages where id = 'termos'`)));

const L1 = await lote('1', 1000), L2 = await lote('2', 20000), L3 = await lote('3', 0);
const r = await lance(ANA, L1, 10000);
reg('10x agora é recusado, com o teto', r.success === false && Number(r.max_valid) === 2000 && /^Lance deve ser de no máximo [\d.]+$/.test(r.error), r);
reg('no teto passa', (await lance(ANA, L1, 2000)).success === true);
reg('o seguinte parte do lance atual', Number((await lance(BIA, L1, 99999)).max_valid) === 3000);
reg('lote caro: metade a mais', Number((await lance(ANA, L2, 90000)).max_valid) === 30000);
reg('lote sem valor inicial: até 10 mil', Number((await lance(ANA, L3, 10001)).max_valid) === 10000 && (await lance(ANA, L3, 8000)).success === true);

// Duas contas combinadas subindo sempre no teto.
const L4 = await lote('4', 10000);
let topo = 0, n = 0;
for (; n < 12; n++) { const x = await lance(n % 2 ? BIA : ANA, L4, 1e8); const t = Number(x.max_valid); if (!(await lance(n % 2 ? BIA : ANA, L4, t)).success) break; topo = t; if (topo >= 30000) break; }
reg('em sequência, para no triplo', topo === 30000, { topo, n });
const freio = await lance(n % 2 ? ANA : BIA, L4, 1e8);
reg('dali em diante, até 5%, com aviso próprio', Number(freio.max_valid) === 31500 && /^O preço deste lote subiu muito.* 31500(\.0+)?$/.test(freio.error), freio);
reg('o lance mínimo nunca é recusado', (await lance(n % 2 ? ANA : BIA, L4, 30050)).success === true);
await db.query(`update auction_lot_bids set created_at = now() - interval '11 minutes' where lot_id = $1`, [L4]);
reg('passados 10 minutos, volta a subir normalmente', Number((await lance(n % 2 ? BIA : ANA, L4, 1e8)).max_valid) === 45075);

const cat = await um('select id from categories limit 1');
const AD = await como(null, `insert into ads (user_id, category_id, title_pt, description, price, status) values ('${ANA}', '${cat}', 'Touro Nelore', 'Manso', 10, 'active') returning id`, 'service_role');
const ler = c => um(`select ${c} from ads where id = '${AD}'`);
const antes = String(await ler('updated_at'));
await como(null, `update ads set title_es = 'Toro Nelore', description_es = 'Mansísimo' where id = '${AD}' returning id`, 'service_role');
reg('servidor grava a tradução sem mexer na data', (await ler('title_es')) === 'Toro Nelore' && String(await ler('updated_at')) === antes);
reg('a busca acha pela descrição em espanhol', await um(`select search_vector @@ to_tsquery('portuguese', 'mansisimo') from ads where id = '${AD}'`) === true);
await como(ANA, `update ads set description_es = 'golpe', title_es = 'golpe' where id = '${AD}' returning id`);
reg('vendedor não troca a tradução', (await ler('description_es')) === 'Mansísimo' && (await ler('title_es')) === 'Toro Nelore');
await como(ANA, `update ads set price = 20, status = 'pending' where id = '${AD}' returning id`);
reg('mudar o preço mantém a tradução', Number(await ler('price')) === 20 && (await ler('title_es')) === 'Toro Nelore');
await como(ANA, `update ads set description = 'Bravo', status = 'pending', description_es = 'golpe' where id = '${AD}' returning id`);
reg('mudar o texto apaga a tradução antiga', (await ler('description_es')) === null && (await ler('title_es')) === null && (await ler('description')) === 'Bravo');
const novo = await como(BIA, `insert into ads (user_id, category_id, title_pt, title_es, description_es, price, status) values ('${BIA}', '${cat}', 'Vaca', 'golpe', 'golpe', 10, 'pending') returning id`);
reg('anúncio novo nasce sem tradução do vendedor', (await um(`select coalesce(title_es, '') || coalesce(description_es, '') from ads where id = $1`, [novo])) === '', novo);
console.log(falhas ? `${falhas} falha(s)` : 'TUDO OK'); process.exit(falhas ? 1 : 0);
