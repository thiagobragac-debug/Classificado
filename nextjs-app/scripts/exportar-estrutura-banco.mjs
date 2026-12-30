// Gera supabase/estrutura-inicial.sql a partir do catálogo do banco (só leitura; sem dados de
// pessoas). Serve para recriar o banco do zero: as migrations deste repositório são ajustes
// sobre tabelas que nasceram no painel do Supabase, então sozinhas não bastam.
// Uso: node scripts/exportar-estrutura-banco.mjs <última migration aplicada, ex.: 20261229120000>
//      (lê .env.local; ENV_FILE muda o caminho)
import fs from 'node:fs';
const ULTIMA = process.argv[2];
if (!/^\d{14}$/.test(ULTIMA || '')) throw new Error('Informe a última migration já aplicada no banco (14 dígitos).');
const env = Object.fromEntries(fs.readFileSync(process.env.ENV_FILE || '.env.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]; }));
const ref = new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0];
const consulta = async query => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: { authorization: 'Bearer ' + env.SUPABASE_ACCESS_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ query, read_only: true }) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
};
const CONSULTAS = {
  ext: `select extname n, nspname s from pg_extension e join pg_namespace n on n.oid=extnamespace where extname not in('plpgsql','pg_stat_statements') order by 1`,
  enums: `select t.typname n, string_agg(quote_literal(enumlabel),', ' order by enumsortorder) v from pg_enum e join pg_type t on t.oid=enumtypid where typnamespace='public'::regnamespace group by 1 order by 1`,
  seqs: `select sequencename n, data_type::text t, increment_by i, (select a.attrelid::regclass::text||'.'||quote_ident(a.attname) from pg_depend d join pg_attribute a on a.attrelid=d.refobjid and a.attnum=d.refobjsubid where d.objid=(quote_ident(schemaname)||'.'||quote_ident(sequencename))::regclass and d.deptype='a') dono, (select d.deptype='i' from pg_depend d where d.objid=(quote_ident(schemaname)||'.'||quote_ident(sequencename))::regclass and d.deptype in('i','a') limit 1) ident from pg_sequences where schemaname='public' order by 1`,
  cols: `select c.relname t, a.attname n, format_type(a.atttypid,a.atttypmod) y, a.attnotnull nn, pg_get_expr(d.adbin,d.adrelid) d, a.attgenerated g, a.attidentity i from pg_class c join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where c.relnamespace='public'::regnamespace and c.relkind in('r','p') order by 1,a.attnum`,
  rel: `select relname t, relrowsecurity r, relforcerowsecurity f, relkind::text k, obj_description(oid) o, relacl::text acl from pg_class where relnamespace='public'::regnamespace and relkind in('r','p','v','m') order by 1`,
  cons: `select conrelid::regclass::text t, conname n, contype::text y, pg_get_constraintdef(oid) d from pg_constraint where connamespace='public'::regnamespace and conrelid<>0 and contype in('p','u','c','f','x') order by array_position(array['p','u','x','c','f'],contype::text),1,2`,
  idx: `select indexdef d from pg_indexes i where schemaname='public' and not exists(select 1 from pg_constraint c where c.conindid=(quote_ident(i.schemaname)||'.'||quote_ident(i.indexname))::regclass and c.contype in('p','u','x')) order by indexname`,
  funs: `select p.oid::regprocedure::text s, pg_get_functiondef(p.oid) d, p.proacl::text acl, l.lanname l from pg_proc p join pg_language l on l.oid=prolang where pronamespace='public'::regnamespace and prokind in('f','p') and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') order by proname, 1`,
  views: `select relname n, relkind::text k, pg_get_viewdef(oid) d, reloptions::text o from pg_class where relnamespace='public'::regnamespace and relkind in('v','m') order by oid`,
  trg: `select pg_get_triggerdef(t.oid) d from pg_trigger t join pg_class c on c.oid=tgrelid where not tgisinternal and (relnamespace='public'::regnamespace or tgfoid in(select oid from pg_proc where pronamespace='public'::regnamespace)) order by c.relname, tgname`,
  pols: `select schemaname s, tablename t, policyname n, permissive p, array_to_string(roles,', ') r, cmd c, qual q, with_check w from pg_policies where schemaname in('public','storage') order by 1,2,3`,
  cgr: `select c.relname t, a.attname n, a.attacl::text acl from pg_attribute a join pg_class c on c.oid=attrelid where relnamespace='public'::regnamespace and attacl is not null order by 1,2`,
  buckets: `select id, public, file_size_limit l, allowed_mime_types::text m from storage.buckets order by 1`,
  cron: `select jobname n, schedule s, command c from cron.job order by 1`,
  pub: `select tablename t from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' order by 1`,
  defacl: `select pg_get_userbyid(defaclrole) r, defaclobjtype::text o, defaclacl::text acl from pg_default_acl where defaclnamespace='public'::regnamespace`,
};
// Dados de referência do site (nada de usuário, anúncio ou configuração secreta).
const REFERENCIA = ['paises', 'estados', 'categories', 'subcategories', 'plans', 'institutional_pages'];

const b = Object.fromEntries(await Promise.all(Object.entries(CONSULTAS).map(async ([k, s]) => [k, await consulta(s)])));
const dados = await Promise.all(REFERENCIA.map(async t => [t, await consulta(`select * from public.${t} order by 1`)]));
const id = n => /^[a-z_][a-z0-9_]*$/.test(n) ? n : '"' + n.replaceAll('"', '""') + '"';
const lit = v => v === null ? 'null' : "'" + String(v).replaceAll("'", "''") + "'";
const colunas = Object.groupBy(b.cols, c => c.t);
const L = [];
const secao = (t, linhas) => L.push('', `-- ─── ${t} ───`, ...linhas);

const LETRAS = { r: 'select', a: 'insert', w: 'update', d: 'delete', D: 'truncate', x: 'references', t: 'trigger', m: 'maintain', X: 'execute', U: 'usage' };
const PAPEIS = ['', 'anon', 'authenticated', 'service_role', 'supabase_auth_admin'];
// Zera e reaplica: as permissões padrão do Supabase dariam acesso demais.
const permissoes = (acl, alvo, col) => (acl || '').replace(/^\{|\}$/g, '').split(',').filter(Boolean).flatMap(item => {
  const [quem, resto] = item.replaceAll('"', '').split('=');
  if (!PAPEIS.includes(quem)) return [];
  const p = [...resto.split('/')[0]].filter(x => LETRAS[x] && x !== 'm').map(x => LETRAS[x] + (col ? ` (${col})` : ''));
  return p.length ? [`grant ${p.join(', ')} on ${alvo} to ${quem || 'public'};`] : [];
});

secao('extensões', b.ext.filter(e => !['supabase_vault'].includes(e.n)).map(e => `create extension if not exists ${id(e.n)}${['pg_cron', 'pg_net'].includes(e.n) ? '' : ` with schema ${e.s}`};`));
secao('tipos', b.enums.map(e => `create type public.${id(e.n)} as enum (${e.v});`));
secao('sequências', b.seqs.filter(s => !s.ident).map(s => `create sequence public.${id(s.n)} as ${s.t} increment by ${s.i};`));
secao('funções usadas por colunas e regras (corpos conferidos só ao executar)', ['set check_function_bodies = off;']);
secao('tabelas', b.rel.filter(r => 'rp'.includes(r.k)).flatMap(r => [
  `create table public.${id(r.t)} (`,
  colunas[r.t].map(c => `  ${id(c.n)} ${c.y}` + (c.g ? ` generated always as (${c.d}) stored` : c.i ? ` generated ${c.i === 'a' ? 'always' : 'by default'} as identity` : c.d ? ` default ${c.d}` : '') + (c.nn ? ' not null' : '')).join(',\n'),
  ');', ...(r.r ? [`alter table public.${id(r.t)} enable row level security;`] : []), ...(r.f ? [`alter table public.${id(r.t)} force row level security;`] : [])]));
secao('dono das sequências', b.seqs.filter(s => s.dono && !s.ident).map(s => `alter sequence public.${id(s.n)} owned by public.${s.dono.replace(/^public\./, '')};`));
secao('dados de referência', dados.flatMap(([t, linhas]) => linhas.length
  ? [`insert into public.${t} select * from json_populate_recordset(null::public.${t}, ${lit(JSON.stringify(linhas, null, 0).replaceAll('},{', '},\n{'))});`] : []));
// "create or replace" na ordem do catálogo não respeita dependências entre funções SQL,
// mas com check_function_bodies desligado a ordem não importa.
secao('funções', b.funs.flatMap(f => [f.d.replaceAll('\r\n', '\n').trim() + ';', `revoke all on function ${f.s.includes('.') ? f.s : 'public.' + f.s} from public, anon, authenticated, service_role;`,
  ...(f.acl ? permissoes(f.acl, `function ${f.s.includes('.') ? f.s : 'public.' + f.s}`) : [`grant execute on function public.${f.s} to public;`])]));
secao('chaves e restrições', b.cons.map(c => `alter table ${c.t.includes('.') ? c.t : 'public.' + c.t} add constraint ${id(c.n)} ${c.d};`));
secao('visões', b.views.map(v => `create ${v.k === 'm' ? 'materialized ' : ''}view public.${id(v.n)}${v.o ? ` with (${v.o.slice(1, -1)})` : ''} as\n${v.d.trim()}`));
secao('índices', b.idx.map(i => i.d + ';'));
secao('gatilhos', b.trg.map(t => t.d + ';'));
secao('baldes de arquivos', b.buckets.map(k => `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values (${lit(k.id)}, ${lit(k.id)}, ${k.public}, ${k.l ?? 'null'}, ${lit(k.m)}) on conflict (id) do nothing;`));
secao('regras de acesso (RLS)', b.pols.map(p => `create policy ${'"' + p.n.replaceAll('"', '""') + '"'} on ${p.s}.${id(p.t)} as ${p.p.toLowerCase()} for ${p.c.toLowerCase()} to ${p.r}` + (p.q ? ` using (${p.q})` : '') + (p.w ? ` with check (${p.w})` : '') + ';'));
secao('permissões', [...b.rel.flatMap(r => [`revoke all on public.${id(r.t)} from public, anon, authenticated, service_role;`, ...permissoes(r.acl, `public.${id(r.t)}`)]),
  ...b.cgr.flatMap(c => permissoes(c.acl, `public.${id(c.t)}`, id(c.n))),
  'grant usage on schema public to anon, authenticated, service_role;', 'grant usage, select on all sequences in schema public to authenticated, service_role;']);
secao('atualização em tempo real', b.pub.map(p => `alter publication supabase_realtime add table public.${id(p.t)};`));
secao('rotinas agendadas', b.cron.map(c => `select cron.schedule(${lit(c.n)}, ${lit(c.s)}, ${lit(c.c)});`));

const sql = `-- Estrutura do banco do Tauze Class, extraída em ${new Date().toISOString().slice(0, 10)} por scripts/exportar-estrutura-banco.mjs.
-- NÃO aplicar em banco existente. Para um projeto Supabase novo e vazio:
--   1. rode este arquivo; 2. rode só as migrations posteriores a ${ULTIMA}.
-- Fora daqui: usuários, anúncios, platform_settings (chaves), cidades, arquivos do Storage e
-- os segredos do Vault.
${L.join('\n')}
`;
const suspeitos = sql.match(/(eyJ[\w-]{20,}|sb_secret_\w+|sk_(live|test)_\w+|sbp_\w{20,}|whsec_\w+|re_[A-Za-z0-9]{20,}|[\w.+-]+@[\w-]+\.[\w.]+)/g);
if (suspeitos) console.warn('ATENÇÃO, possível segredo ou e-mail (não versionar sem conferir):', [...new Set(suspeitos)].map(s => s.slice(0, 14) + '…'));
fs.writeFileSync('supabase/estrutura-inicial.sql', sql);
console.log(Object.entries(b).map(([k, v]) => `${k}: ${v.length}`).join(', '), '|', Math.round(sql.length / 1024), 'KB');
