// Exercita 20261226200000_correcoes_teste_independente.sql num Postgres em memoria.
// Uso: PGLITE_DIR=<pasta com node_modules> node scripts/validacao/teste-independente-pglite.mjs
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { PGlite } = await import('@electric-sql/pglite').catch(() =>
  import(pathToFileURL(`${process.env.PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`).href));
const db = new PGlite();
const id = n => `${String(n).repeat(8)}-0000-0000-0000-000000000000`;
const [V, W, ADM] = [1, 2, 9].map(id), PL = id('d'), ad = n => id(n);
await db.exec(`
  create role anon; create role authenticated; create role service_role; create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '${ADM}'::uuid $$;
  create type ad_status as enum ('draft','pending','active','paused','deleted');
  create table profiles (id uuid primary key, name text, country text, created_at timestamptz default now());
  create table user_secrets (id uuid primary key, email text, is_blocked boolean, plan text, plan_id text, phone_whatsapp text);
  create table plans (id uuid primary key, max_ads int, price numeric, is_active boolean, sort_order int);
  create table ads (id uuid primary key, user_id uuid, status ad_status, updated_at timestamptz);
  create table ad_quota_pending (user_id uuid, max_ads int);
  create table reports (id serial primary key, ad_id uuid, reporter_id uuid, created_at timestamptz default now());
  create table rate_limit_hits (bucket text, hit_at timestamptz default now());
  create function public.check_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer) returns boolean language plpgsql as $$
    begin
      if (select count(*) from public.rate_limit_hits where bucket = p_bucket and hit_at > now() - make_interval(secs => p_window_seconds)) >= p_limit then return false; end if;
      insert into public.rate_limit_hits (bucket) values (p_bucket); return true;
    end $$;
  insert into profiles values ('${V}','Vera','BR'),('${W}','Wil','Argentina'),('${ADM}','Adm','Brasil');
  insert into user_secrets values ('${V}','v@x',false,'free',null,'5511999'),('${W}','w@x',true,'pro','${PL}','5411999');
  insert into plans values ('${PL}',15,49,true,2),('${id('f')}',1,0,true,1);
  insert into ads values ('${ad('a')}','${V}','active'),('${ad('b')}','${V}','active'),('${ad('c')}','${V}','pending'),('${ad('e')}','${W}','active');
  insert into ad_quota_pending values ('${V}',1);`);
const sql = fs.readFileSync(new URL('../../supabase/migrations/20261226200000_correcoes_teste_independente.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
await db.exec(`create trigger t before insert on reports for each row execute function check_report_rate_limit()`);
let falhas = 0;
const reg = (n, ok, x = '') => { console.log(ok ? 'OK   ' : 'FALHA', n, ok ? '' : JSON.stringify(x)); if (!ok) falhas++; };
const como = (u, ip) => db.query(`select set_config('t.uid',$1,false), set_config('request.headers',$2,false)`, [u, ip ? JSON.stringify({ 'cf-connecting-ip': ip }) : '']);
const q = async (s, p) => (await db.query(s, p)).rows;
const erro = async (s, p) => { try { await db.query(s, p); return ''; } catch (e) { return e.message; } };

await como(V);
reg('lista vazia recusada', (await erro(`select apply_ad_quota_grace_selection('{}')`)).includes('pelo menos um'));
reg('lista nula recusada', (await erro(`select apply_ad_quota_grace_selection(null)`)).includes('pelo menos um'));
reg('nada foi pausado', (await q(`select 1 from ads where status='active' and user_id='${V}'`)).length === 2);
reg('acima do limite recusada', (await erro(`select apply_ad_quota_grace_selection($1)`, [[ad('a'), ad('b')]])).includes('permite apenas'));
reg('anúncio alheio recusado', (await erro(`select apply_ad_quota_grace_selection($1)`, [[ad('e')]])).includes('não pertencem'));
await db.query(`select apply_ad_quota_grace_selection($1)`, [[ad('a')]]);
reg('mantém só o escolhido', (await q(`select id from ads where status='active' and user_id='${V}'`)).map(r => r.id).join() === ad('a'));

reg('telefone de vendedor ativo', (await q(`select get_seller_phone('${ad('a')}') t`))[0].t === '5511999');
reg('telefone de bloqueado não sai', (await q(`select get_seller_phone('${ad('e')}') t`))[0].t === null);
await como('');
reg('sem login não vê telefone', (await q(`select get_seller_phone('${ad('a')}') t`))[0].t === null);

const pais = async p => (await q(`select id from admin_filtrar_usuarios('','',$1,'',50,0)`, [p])).length;
reg('filtro Brasil acha nome e sigla', await pais('Brasil') === 2 && await pais('Argentina') === 1 && await pais('') === 3 && await pais('Uruguai') === 0);

const denunciar = () => erro(`insert into reports (ad_id) values ('${ad('a')}')`);
await como('', '1.1.1.1');
let ok = 0; for (let i = 0; i < 12; i++) if (!(await denunciar())) ok++;
reg('um visitante para em 10 por hora', ok === 10, ok);
await como('', '2.2.2.2');
reg('outro visitante ainda denuncia o mesmo anúncio', (await denunciar()) === '');
let pre = 0; for (let i = 0; i < 7; i++) if ((await q(`select rpc_check_report_rate_limit('${ad('a')}') r`))[0].r) pre++;
reg('pré-checagem por visitante: 5 por minuto', pre === 5, pre);
await como('');
reg('sem cabeçalho vale o limite antigo', (await denunciar()).includes('Rate limit exceeded'));
await db.query(`select set_config('request.headers','lixo',false)`);
reg('cabeçalho inválido não quebra', (await denunciar()).includes('Rate limit exceeded'));

await como(V);
reg('aviso de limite é só do admin', (await erro(`select * from admin_anuncios_acima_do_limite('{}')`)).includes('Acesso negado'));
await como(ADM);
const r = await q(`select * from admin_anuncios_acima_do_limite($1)`, [[ad('b'), ad('c'), ad('e')]]);
reg('aponta quem passa do limite', r.length === 1 && r[0].nome === 'Vera' && Number(r[0].ativos) === 1 && Number(r[0].aprovando) === 2 && r[0].maximo === 1, r);
console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
