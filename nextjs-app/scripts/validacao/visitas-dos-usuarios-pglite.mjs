// Exercita 20270101130000 (acessos dos usuários) sobre a estrutura completa do banco.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/visitas-dos-usuarios-pglite.mjs
import fs from 'node:fs';
import { subirBanco, migration } from './lib/banco-em-memoria.mjs';
const db = await subirBanco();
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const um = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
const [ANA, BETO, CAIO] = [1, 2, 3].map(n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`);
const como = async (uid, q, papel = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ iss: 'https://teste.supabase.co/auth/v1', sub: uid || undefined, role: papel, aal: 'aal2' })]);
  await db.exec(`set role ${papel}`);
  try { return (await db.query(q)).rows; } catch (e) { return `${e.code}:${e.message}`; } finally {
    await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`);
  }
};
const servidor = q => como(null, q, 'service_role');
const NOVA = '20270101130000_visitas_dos_usuarios.sql';
for (const m of fs.readdirSync(new URL('../../supabase/migrations/', import.meta.url)).sort()) if (m > '20261229120000~' && m < NOVA) await db.exec(migration(m));
await db.exec(migration(NOVA)); await db.exec(migration(NOVA));
for (const u of [ANA, BETO, CAIO]) {
  await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, $2, now(), '{"name":"Teste"}')`, [u, `${u[0]}@teste.local`]);
  await db.query(`insert into profiles (id, name) values ($1, 'Teste') on conflict (id) do nothing`, [u]);
  await db.query(`insert into user_secrets (id, email) values ($1, $2) on conflict (id) do nothing`, [u, `${u[0]}@teste.local`]);
}
const visitar = (u, a = 'celular') => como(u, `select registrar_visita('${a}')`);
const quantas = u => um('select count(*)::int from visitas_usuario where user_id = $1', [u]);
const acessos = async u => (await servidor(`select * from admin_acessos(array['${u}']::uuid[])`))[0];
const filtrar = async a => (await servidor(`select id from admin_filtrar_usuarios('', '', '', '', 50, 0, '${a}')`)).map(l => l.id[0]).sort().join('');

reg('quem nunca entrou não tem último acesso', (await acessos(ANA)).ultimo === null);
await visitar(ANA); await visitar(ANA); await visitar(ANA, 'computador');
reg('usar o site em seguida é uma visita só', (await quantas(ANA)) === 1);
await db.query(`update visitas_usuario set inicio = now() - interval '2 hours', fim = now() - interval '29 minutes'`); await visitar(ANA);
reg('29 minutos parada: mesma visita', (await quantas(ANA)) === 1);
await db.query(`update visitas_usuario set fim = now() - interval '31 minutes'`); await visitar(ANA, 'qualquer coisa');
reg('31 minutos parada: visita nova, aparelho desconhecido vira computador', (await quantas(ANA)) === 2 && (await um(`select aparelho from visitas_usuario order by id desc limit 1`)) === 'computador');
await db.query(`insert into visitas_usuario (user_id, inicio, fim, aparelho) values ($1, now() - interval '3 days', now() - interval '3 days', 'celular'), ($1, now() - interval '40 days', now() - interval '40 days', 'celular')`, [ANA]);
const a = await acessos(ANA);
reg('conta só os últimos 30 dias', Number(a.visitas) === 3 && Number(a.dias) >= 2 && !!a.ultimo, a);

await db.query(`update auth.users set last_sign_in_at = now() - interval '5 days' where id = $1`, [BETO]);
reg('sem visita registrada, vale o último login', !!(await acessos(BETO)).ultimo && Number((await acessos(BETO)).visitas) === 0);
await db.query(`insert into auth.sessions (user_id, updated_at) values ($1, now() - interval '40 days')`, [CAIO]);
reg('filtros: hoje, 7 dias, 30 dias e parados', [await filtrar('hoje'), await filtrar('7d'), await filtrar('30d'), await filtrar('parados')].join() === '1,12,12,3', [await filtrar('hoje'), await filtrar('7d'), await filtrar('30d'), await filtrar('parados')]);
reg('sem filtro de acesso traz todos, pelas duas assinaturas', (await filtrar('')) === '123' && (await servidor(`select id from admin_filtrar_usuarios('', '', '', '', 50, 0)`)).length === 3);
const r = (await servidor('select * from admin_acessos_resumo()'))[0];
reg('resumo conta pessoas, não visitas', [r.hoje, r.sete, r.trinta].map(Number).join() === '1,2,2', r);

await db.query(`insert into visitas_usuario (user_id, inicio, fim, aparelho) values ($1, now() - interval '1 minute', now(), 'celular')`, [BETO]);
const painel = async d => (await servidor(`select admin_acessos_painel(${d}) j`))[0].j;
const p7 = await painel(7), p180 = await painel(180);
reg('painel: totais do período', [p7.pessoas, p7.visitas, p180.visitas].join() === '2,4,5', p7);
reg('painel: todos os dias e horas, mesmo sem visita', p7.por_dia.length === 7 && p180.por_dia.length === 180 && p7.por_hora.length === 24);
reg('painel: dias e horas somam o total', p7.por_dia.reduce((t, x) => t + x.visitas, 0) === p7.visitas && p7.por_hora.reduce((t, n) => t + n, 0) === p7.visitas);
const pessoas = await servidor("select * from admin_acessos_pessoas(7, '', 50, 0)");
reg('por pessoa: quem mais visita vem primeiro', pessoas.map(x => x.id[0] + ':' + x.visitas).join() === '1:3,2:1' && Number(pessoas[0].total) === 2, pessoas);
const lista = await servidor("select * from admin_acessos_visitas(180, '1@TESTE', 2, 0)");
reg('visita por visita: busca por e-mail, página e total', lista.length === 2 && lista.every(x => x.user_id === ANA) && Number(lista[0].total) === 4 && +lista[0].inicio >= +lista[1].inicio, lista);

const negado = v => String(v).startsWith('42501');
reg('usuário comum não lê nem grava visitas', negado(await como(ANA, 'select * from visitas_usuario')) && negado(await como(ANA, `insert into visitas_usuario (user_id, aparelho) values ('${BETO}', 'celular')`)));
reg('usuário comum não consulta acessos de ninguém', (await Promise.all([`select * from admin_acessos(array['${BETO}']::uuid[])`, 'select * from admin_acessos_resumo()', `select ultimo_acesso('${BETO}')`, 'select admin_acessos_painel(7)', "select * from admin_acessos_pessoas(7, '', 9, 0)", "select * from admin_acessos_visitas(7, '', 9, 0)", `select * from admin_filtrar_usuarios('', '', '', '', 50, 0, 'hoje')`].map(q => como(ANA, q)))).every(negado));
reg('visitante sem conta não registra', negado(await como(null, `select registrar_visita('celular')`, 'anon')));
await db.query('update user_secrets set is_blocked = true where id = $1', [BETO]); await db.query('delete from visitas_usuario where user_id = $1', [BETO]); await visitar(BETO);
reg('conta bloqueada não registra', (await quantas(BETO)) === 0);
await servidor(`select anonimizar_conta('${ANA}')`);
reg('conta excluída perde o histórico', (await quantas(ANA)) === 0 && (await um('select name from profiles where id = $1', [ANA])) === 'Conta excluída');
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
