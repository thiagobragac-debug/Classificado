// Sobe a estrutura inteira do banco (supabase/estrutura-inicial.sql) num Postgres em memória,
// com o mínimo do Supabase em volta (auth, storage, vault, cron). Nada sai da máquina.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const DIR = process.env.PGLITE_DIR ? pathToFileURL(process.env.PGLITE_DIR + '/node_modules/').href : '';
const importar = async caminho => import(DIR ? DIR + '@electric-sql/pglite/dist/' + caminho + '.js' : '@electric-sql/pglite' + (caminho === 'index' ? '' : '/' + caminho));

export async function subirBanco() {
  const { PGlite } = await importar('index');
  const extensions = {};
  for (const n of ['cube', 'earthdistance', 'pg_trgm', 'pgcrypto', 'unaccent', 'uuid_ossp']) extensions[n] = (await importar('contrib/' + n))[n];
  const db = new PGlite({ extensions });
  await db.exec(`create role anon;
create role supabase_auth_admin;
create role authenticator;
create role supabase_admin;
create role authenticated;
create role service_role bypassrls;
create schema extensions;
create schema auth;
create schema storage;
create schema vault;
create schema net;
create schema cron;
grant usage on schema public,extensions,auth,storage to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role,authenticated,anon;
alter default privileges in schema public grant all on functions to service_role;
create table auth.users(id uuid primary key default gen_random_uuid(),email text unique,encrypted_password text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{"provider":"email"}',email_confirmed_at timestamptz,last_sign_in_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),banned_until timestamptz,phone text);
create table auth.identities(id uuid default gen_random_uuid(),user_id uuid,provider text);
create table auth.sessions(id uuid default gen_random_uuid(),user_id uuid,updated_at timestamptz);
create table auth.refresh_tokens(id bigserial,user_id text);
create table auth.mfa_factors(id uuid default gen_random_uuid(),user_id uuid,status text,factor_type text);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
create function auth.role() returns text language sql stable as $$select auth.jwt()->>'role'$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,owner_id text,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
alter table storage.objects enable row level security;
grant all on storage.objects,storage.buckets to anon,authenticated,service_role;
create function storage.foldername(name text) returns text[] language sql immutable as $$select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1]$$;
create function storage.filename(name text) returns text language sql immutable as $$select (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)]$$;
create function storage.extension(name text) returns text language sql immutable as $$select reverse(split_part(reverse(name),'.',1))$$;
create table vault.decrypted_secrets(name text,decrypted_secret text);
create table net._http_response(id bigint,status_code int,content text,timed_out boolean,error_msg text);
create table net.pedidos(id bigserial,url text,headers jsonb);
create function net.http_get(url text,params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds int default 5000) returns bigint language sql as $$insert into net.pedidos(url,headers) values(url,headers) returning id$$;
create function cron.schedule(a text,b text,c text) returns bigint language sql as $$select 1::bigint$$;
create publication supabase_realtime;`);
  await db.exec(fs.readFileSync(new URL('../../../supabase/estrutura-inicial.sql', import.meta.url), 'utf8').replace(/create extension if not exists pg_(cron|net);/g, ''));
  return db;
}

export const migration = nome => fs.readFileSync(new URL('../../../supabase/migrations/' + nome, import.meta.url), 'utf8');
