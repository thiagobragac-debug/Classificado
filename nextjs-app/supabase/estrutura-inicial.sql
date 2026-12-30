-- Estrutura do banco do Tauze Class, extraída em 2026-12-30 por scripts/exportar-estrutura-banco.mjs.
-- NÃO aplicar em banco existente. Para um projeto Supabase novo e vazio:
--   1. rode este arquivo; 2. rode só as migrations posteriores a 20261229120000.
-- Fora daqui: usuários, anúncios, platform_settings (chaves), cidades, arquivos do Storage e
-- os segredos do Vault.

-- ─── extensões ───
create extension if not exists cube with schema extensions;
create extension if not exists earthdistance with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- ─── tipos ───
create type public.ad_status as enum ('pending', 'active', 'rejected', 'paused', 'expired', 'draft', 'deleted');
create type public.ad_status_type as enum ('active', 'inactive', 'pending', 'expired', 'sold');
create type public.auction_status as enum ('scheduled', 'live', 'ended', 'canceled');
create type public.banner_position as enum ('home_top', 'home_mid', 'listagem_sidebar', 'anuncio_sidebar', 'leilao_footer');
create type public.banner_status as enum ('active', 'inactive');
create type public.message_status as enum ('sent', 'read');
create type public.report_severity as enum ('low', 'medium', 'high');
create type public.report_status as enum ('pending', 'resolved', 'dismissed');
create type public.sub_plan as enum ('free', 'pro', 'premium');
create type public.sub_status as enum ('active', 'trial', 'overdue', 'canceled');

-- ─── sequências ───
create sequence public.api_request_logs_id_seq as bigint increment by 1;
create sequence public.cidades_id_seq as integer increment by 1;
create sequence public.estados_id_seq as integer increment by 1;
create sequence public.paises_id_seq as integer increment by 1;
create sequence public.rate_limit_hits_id_seq as bigint increment by 1;

-- ─── funções usadas por colunas e regras (corpos conferidos só ao executar) ───
set check_function_bodies = off;

-- ─── tabelas ───
create table public.ad_quota_pending (
  user_id uuid not null,
  max_ads integer not null,
  deadline timestamp with time zone not null,
  created_at timestamp with time zone default now() not null
);
alter table public.ad_quota_pending enable row level security;
create table public.ad_view_debounce (
  ad_id uuid not null,
  ip_hash text not null,
  viewed_at timestamp with time zone default now() not null
);
alter table public.ad_view_debounce enable row level security;
create table public.ad_views_daily (
  id uuid default extensions.uuid_generate_v4() not null,
  ad_id uuid,
  view_date date default CURRENT_DATE,
  views_count integer default 1
);
alter table public.ad_views_daily enable row level security;
create table public.admin_audit_log (
  id uuid default gen_random_uuid() not null,
  admin_id uuid,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb,
  created_at timestamp with time zone default now() not null
);
alter table public.admin_audit_log enable row level security;
create table public.ads (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  category_id text not null,
  title_pt text not null,
  title_es text,
  description text,
  price numeric(15,2),
  currency text default 'BRL'::text not null,
  price_unit_pt text,
  negotiable boolean default false not null,
  country text default 'BR'::text not null,
  state text,
  city text,
  location_text text,
  images text[] default '{}'::text[] not null,
  tags_pt text[] default '{}'::text[] not null,
  status ad_status default 'pending'::ad_status not null,
  featured boolean default false not null,
  views_count integer default 0 not null,
  expires_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  search_vector tsvector,
  video_url text,
  condition text,
  fts tsvector generated always as (to_tsvector('portuguese'::regconfig, ((((((COALESCE(title_pt, ''::text) || ' '::text) || COALESCE(title_es, ''::text)) || ' '::text) || COALESCE(description, ''::text)) || ' '::text) || COALESCE(category_id, ''::text)))) stored,
  price_unit_es text,
  tags_es text[],
  subcategory_id text,
  purpose text,
  slug text not null,
  lat double precision,
  lng double precision,
  rejection_reason text,
  ficha_animal jsonb
);
alter table public.ads enable row level security;
create table public.ads_archive (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  category_id text not null,
  title_pt text not null,
  title_es text,
  description text,
  price numeric(15,2),
  currency text default 'BRL'::text not null,
  price_unit_pt text,
  negotiable boolean default false not null,
  country text default 'BR'::text not null,
  state text,
  city text,
  location_text text,
  images text[] default '{}'::text[] not null,
  tags_pt text[] default '{}'::text[] not null,
  status ad_status default 'pending'::ad_status not null,
  featured boolean default false not null,
  views_count integer default 0 not null,
  expires_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  search_vector tsvector,
  video_url text,
  condition text,
  fts tsvector generated always as (to_tsvector('portuguese'::regconfig, ((((((COALESCE(title_pt, ''::text) || ' '::text) || COALESCE(title_es, ''::text)) || ' '::text) || COALESCE(description, ''::text)) || ' '::text) || COALESCE(category_id, ''::text)))) stored,
  archived_media_logs jsonb,
  cold_storage_url text,
  price_unit_es text,
  tags_es text[],
  subcategory_id text,
  purpose text,
  slug text,
  lat double precision,
  lng double precision,
  ficha_animal jsonb
);
alter table public.ads_archive enable row level security;
create table public.api_keys (
  id uuid default gen_random_uuid() not null,
  partner_name text not null,
  email text not null,
  secret_hash text not null,
  permissions text[] default ARRAY['read'::text],
  rate_limit integer default 100,
  is_active boolean default true,
  environment text default 'production'::text,
  metadata jsonb default '{}'::jsonb,
  last_used_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  expires_at timestamp with time zone
);
alter table public.api_keys enable row level security;
create table public.api_request_logs (
  id bigint default nextval('api_request_logs_id_seq'::regclass) not null,
  api_key_id uuid,
  method text not null,
  endpoint text not null,
  status_code integer not null,
  ip_address inet,
  user_agent text,
  duration_ms integer,
  created_at timestamp with time zone default now()
);
alter table public.api_request_logs enable row level security;
create table public.auction_bids (
  id uuid default extensions.uuid_generate_v4() not null,
  auction_id uuid not null,
  user_id uuid not null,
  amount numeric(15,2) not null,
  created_at timestamp with time zone default now() not null
);
alter table public.auction_bids enable row level security;
create table public.auction_events (
  id uuid default extensions.uuid_generate_v4() not null,
  title text not null,
  date timestamp with time zone not null,
  status text default 'scheduled'::text not null,
  youtube text,
  cover text,
  catalog text,
  min_bid numeric default 0,
  step numeric default 0,
  commission numeric default 0,
  accepts_bids boolean default true,
  created_at timestamp with time zone default now(),
  title_es text,
  slug text not null,
  organizer text,
  organizer_contact text,
  organizer_whatsapp text,
  organizer_site text
);
alter table public.auction_events enable row level security;
create table public.auction_lot_bids (
  id uuid default gen_random_uuid() not null,
  lot_id uuid not null,
  user_id uuid not null,
  amount numeric not null,
  created_at timestamp with time zone default now() not null,
  outbid_notified_at timestamp with time zone,
  winner_notified_at timestamp with time zone
);
alter table public.auction_lot_bids enable row level security;
create table public.auction_lots (
  id uuid default extensions.uuid_generate_v4() not null,
  auction_id uuid not null,
  lot_number text not null,
  title text not null,
  min_bid numeric default 0,
  image text,
  video text,
  sire text,
  dam text,
  description text,
  created_at timestamp with time zone default now(),
  current_bid numeric,
  winner_id uuid,
  title_es text,
  sire_es text,
  dam_es text,
  description_es text,
  ficha_animal jsonb,
  images text[] default '{}'::text[] not null
);
alter table public.auction_lots enable row level security;
create table public.auctions (
  id uuid default extensions.uuid_generate_v4() not null,
  ad_id uuid not null,
  start_price numeric(15,2) not null,
  current_bid numeric(15,2),
  min_increment numeric(15,2) default 100 not null,
  start_at timestamp with time zone not null,
  end_at timestamp with time zone not null,
  winner_id uuid,
  status auction_status default 'scheduled'::auction_status not null,
  created_at timestamp with time zone default now() not null
);
alter table public.auctions enable row level security;
create table public.avisos_admin (
  id boolean default true not null,
  ate timestamp with time zone not null,
  chamada_em timestamp with time zone
);
alter table public.avisos_admin enable row level security;
create table public.avisos_anuncio (
  id bigint generated always as identity not null,
  ad_id uuid not null,
  decisao text not null,
  enviado boolean not null,
  criado_em timestamp with time zone default now() not null
);
alter table public.avisos_anuncio enable row level security;
create table public.banners (
  id uuid default extensions.uuid_generate_v4() not null,
  name text not null,
  position banner_position not null,
  image_url text not null,
  link_url text not null,
  status banner_status default 'active'::banner_status not null,
  created_at timestamp with time zone default now() not null,
  target_type character varying(50) default 'global'::character varying,
  target_location character varying(255)
);
alter table public.banners enable row level security;
create table public.categories (
  id text not null,
  name_pt text not null,
  name_es text not null,
  icon text default 'more'::text not null,
  color text default '#16A34A'::text not null,
  active boolean default true not null,
  sort_order integer default 0 not null
);
alter table public.categories enable row level security;
create table public.cidades (
  id integer default nextval('cidades_id_seq'::regclass) not null,
  estado_id integer,
  nome character varying(255) not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.cidades enable row level security;
create table public.contact_messages (
  id uuid default gen_random_uuid() not null,
  name text not null,
  email text,
  phone text,
  subject text not null,
  message text not null,
  lang text default 'pt'::text not null,
  status text default 'pending'::text not null,
  created_at timestamp with time zone default now() not null,
  resolved_at timestamp with time zone,
  admin_reply text,
  replied_at timestamp with time zone,
  replied_by uuid
);
alter table public.contact_messages enable row level security;
create table public.coupon_redemptions (
  coupon_id uuid not null,
  user_id uuid not null,
  subscription_id uuid not null,
  created_at timestamp with time zone default now() not null
);
alter table public.coupon_redemptions enable row level security;
create table public.coupons (
  id uuid default gen_random_uuid() not null,
  code text not null,
  discount_type text not null,
  discount_value numeric not null,
  valid_until timestamp with time zone,
  usage_count integer default 0 not null,
  max_uses integer,
  is_active boolean default true not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  discount_value_usd numeric
);
alter table public.coupons enable row level security;
create table public.customers (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  gateway character varying(50) not null,
  gateway_customer_id character varying(255) not null,
  created_at timestamp with time zone default now()
);
alter table public.customers enable row level security;
create table public.estados (
  id integer default nextval('estados_id_seq'::regclass) not null,
  pais_id integer,
  nome character varying(255) not null,
  sigla character varying(10) not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.estados enable row level security;
create table public.eventos (
  id uuid default gen_random_uuid() not null,
  title text not null,
  date text not null,
  location_str text not null,
  lat double precision not null,
  lng double precision not null,
  organizer text,
  image text,
  link text,
  featured boolean default false,
  created_at timestamp with time zone default now(),
  title_es text,
  location_str_es text,
  organizer_es text,
  slug text not null
);
alter table public.eventos enable row level security;
create table public.favorites (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  ad_id uuid not null,
  created_at timestamp with time zone default now() not null
);
alter table public.favorites enable row level security;
create table public.institutional_pages (
  id text not null,
  title text not null,
  subtitle text,
  group_name text not null,
  icon_name text,
  content text,
  order_idx integer default 0,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  title_es text,
  subtitle_es text,
  content_es text,
  group_name_es text
);
alter table public.institutional_pages enable row level security;
create table public.invoices (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  gateway character varying(50) not null,
  gateway_invoice_id character varying(255),
  amount numeric(10,2) not null,
  currency character varying(10) default 'BRL'::character varying,
  status character varying(50) not null,
  description text,
  created_at timestamp with time zone default now()
);
alter table public.invoices enable row level security;
create table public.messages (
  id uuid default extensions.uuid_generate_v4() not null,
  ad_id uuid not null,
  sender_id uuid not null,
  receiver_id uuid not null,
  content text not null,
  status message_status default 'sent'::message_status not null,
  created_at timestamp with time zone default now() not null,
  read_at timestamp with time zone
);
alter table public.messages enable row level security;
create table public.paises (
  id integer default nextval('paises_id_seq'::regclass) not null,
  nome character varying(255) not null,
  sigla character varying(10) not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.paises enable row level security;
create table public.pending_password_recovery (
  session_id uuid not null,
  user_id uuid not null,
  created_at timestamp with time zone default now() not null
);
alter table public.pending_password_recovery enable row level security;
create table public.plans (
  id uuid default extensions.uuid_generate_v4() not null,
  name text not null,
  description text,
  price numeric(10,2) default 0,
  currency text default 'BRL'::text,
  interval text default 'mês'::text,
  max_ads integer default 3,
  max_photos integer default 5,
  highlight_count integer default 0,
  features jsonb default '[]'::jsonb,
  icon text,
  is_active boolean default true,
  sort_order integer default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now()),
  has_video boolean default false,
  has_banner boolean default false,
  promotional_price numeric,
  name_es text,
  description_es text,
  features_es jsonb,
  price_usd numeric,
  promotional_price_usd numeric
);
alter table public.plans enable row level security;
create table public.platform_settings (
  key text not null,
  value text not null,
  updated_at timestamp with time zone default now()
);
alter table public.platform_settings enable row level security;
create table public.profile_secrets (
  id uuid not null,
  document_type text,
  document_number text,
  zip_code text,
  street text,
  number text,
  complement text,
  neighborhood text,
  kyc_doc_url text,
  kyc_selfie_url text,
  account_type text,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now())
);
alter table public.profile_secrets enable row level security;
create table public.profiles (
  id uuid not null,
  name text default ''::text not null,
  avatar_url text,
  country text default 'BR'::text not null,
  state text,
  city text,
  bio text,
  plan_expires_at timestamp with time zone,
  verified boolean default false not null,
  ads_count integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  is_admin boolean default false,
  plan_id uuid,
  subscription_status text default 'active'::text,
  banner_url text,
  email_verified boolean default false,
  phone_verified boolean default false,
  kyc_status text default 'none'::text,
  display_name text,
  whatsapp_verified boolean default false,
  is_blocked boolean default false,
  slug text not null
);
alter table public.profiles enable row level security;
create table public.rate_limit_hits (
  id bigint default nextval('rate_limit_hits_id_seq'::regclass) not null,
  bucket text not null,
  hit_at timestamp with time zone default now() not null
);
alter table public.rate_limit_hits enable row level security;
create table public.render_events_log (
  id uuid default gen_random_uuid() not null,
  render_event_id text not null,
  event_type text not null,
  occurred_at timestamp with time zone not null,
  details jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null
);
alter table public.render_events_log enable row level security;
create table public.reports (
  id uuid default extensions.uuid_generate_v4() not null,
  ad_id uuid not null,
  reporter_id uuid,
  reason text not null,
  severity report_severity default 'low'::report_severity not null,
  status report_status default 'pending'::report_status not null,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);
alter table public.reports enable row level security;
create table public.rotinas_diarias (
  rota text not null,
  ordem integer not null,
  ativa boolean default true not null,
  dia date,
  tentativas integer default 0 not null,
  request_id bigint,
  chamada_em timestamp with time zone,
  sucesso_em timestamp with time zone,
  ultimo_erro text
);
alter table public.rotinas_diarias enable row level security;
create table public.search_metrics (
  id uuid default gen_random_uuid() not null,
  term text not null,
  lang text not null,
  created_at timestamp with time zone default now()
);
alter table public.search_metrics enable row level security;
create table public.seller_reviews (
  id uuid default extensions.uuid_generate_v4() not null,
  seller_id uuid,
  reviewer_id uuid,
  rating integer,
  comment text,
  created_at timestamp with time zone default now()
);
alter table public.seller_reviews enable row level security;
create table public.subcategories (
  id text not null,
  category_id text not null,
  name_pt text not null,
  name_es text,
  active boolean default true not null,
  sort_order integer default 0 not null
);
alter table public.subcategories enable row level security;
create table public.subscriptions (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid not null,
  plan text not null,
  status text not null,
  gateway text,
  price numeric,
  next_billing_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  gateway_subscription_id text,
  gateway_customer_id text,
  billing_cycle text default 'monthly'::text,
  current_period_start timestamp with time zone,
  current_period_end timestamp with time zone,
  cancel_at_period_end boolean default false,
  updated_at timestamp with time zone default now(),
  plan_changed_event_created_at bigint,
  currency text default 'BRL'::text not null,
  promo_first_cycle_pending boolean default false not null,
  promo_full_price numeric,
  promo_reajuste_attempts integer default 0 not null,
  promo_reajuste_last_error text,
  promo_reajuste_last_attempted_at timestamp with time zone,
  paid_price numeric,
  credit_from uuid,
  credit_days integer,
  credit_value numeric,
  credit_until timestamp with time zone
);
alter table public.subscriptions enable row level security;
create table public.system_health_samples (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  rss_bytes bigint not null,
  heap_used_bytes bigint not null,
  heap_total_bytes bigint not null,
  uptime_seconds integer not null,
  db_size_bytes bigint,
  source text default 'monitor-render-supabase'::text not null,
  pg_connections_active integer,
  pg_connections_max integer,
  upstash_configured boolean,
  webhook_failures_24h integer
);
alter table public.system_health_samples enable row level security;
create table public.testimonials (
  id bigint generated by default as identity not null,
  text text not null,
  author text not null,
  loc text,
  rating integer default 5,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  text_es text
);
alter table public.testimonials enable row level security;
create table public.transactions (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid,
  ad_id uuid,
  plan_type text not null,
  amount numeric not null,
  status text default 'pending'::text,
  payment_id text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  notes text
);
alter table public.transactions enable row level security;
create table public.user_secrets (
  id uuid not null,
  is_admin boolean default false,
  is_blocked boolean default false,
  plan text default 'free'::text,
  plan_id text,
  email text,
  stripe_customer_id text,
  document_number text,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now()),
  document_type text,
  zip_code text,
  street text,
  number text,
  complement text,
  neighborhood text,
  kyc_doc_url text,
  kyc_selfie_url text,
  account_type text,
  phone_whatsapp text
);
alter table public.user_secrets enable row level security;
create table public.user_verifications (
  id uuid default extensions.uuid_generate_v4() not null,
  user_id uuid,
  type text default 'pessoa_fisica'::text,
  status text default 'pending'::text,
  document_url text,
  selfie_url text,
  admin_notes text,
  submitted_at timestamp with time zone default timezone('utc'::text, now()),
  reviewed_at timestamp with time zone
);
alter table public.user_verifications enable row level security;
create table public.verification_requests (
  id uuid default gen_random_uuid() not null,
  user_id uuid,
  document_front text,
  document_back text,
  selfie text,
  status text default 'pending'::text,
  reason text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  type text default 'pessoa_fisica'::text,
  cpf_cnpj text
);
alter table public.verification_requests enable row level security;
create table public.webhook_events (
  id text not null,
  gateway text not null,
  event_type text not null,
  created_at timestamp with time zone default now()
);
alter table public.webhook_events enable row level security;
create table public.webhook_failures (
  id uuid default gen_random_uuid() not null,
  created_at timestamp with time zone default now() not null,
  gateway text not null,
  event_type text,
  reason text not null,
  details jsonb default '{}'::jsonb not null
);
alter table public.webhook_failures enable row level security;

-- ─── dono das sequências ───
alter sequence public.api_request_logs_id_seq owned by public.api_request_logs.id;
alter sequence public.cidades_id_seq owned by public.cidades.id;
alter sequence public.estados_id_seq owned by public.estados.id;
alter sequence public.paises_id_seq owned by public.paises.id;
alter sequence public.rate_limit_hits_id_seq owned by public.rate_limit_hits.id;

-- ─── dados de referência ───
insert into public.paises select * from json_populate_recordset(null::public.paises, '[{"id":1,"nome":"Argentina","sigla":"AR","created_at":"2026-07-03 19:11:24.665196+00"},
{"id":2,"nome":"Bolivia","sigla":"BO","created_at":"2026-07-03 19:11:26.968822+00"},
{"id":3,"nome":"Brazil","sigla":"BR","created_at":"2026-07-03 19:11:28.057938+00"},
{"id":4,"nome":"Chile","sigla":"CL","created_at":"2026-07-03 19:11:30.428067+00"},
{"id":5,"nome":"Colombia","sigla":"CO","created_at":"2026-07-03 19:11:31.720262+00"},
{"id":6,"nome":"Ecuador","sigla":"EC","created_at":"2026-07-03 19:11:34.720829+00"},
{"id":7,"nome":"Guyana","sigla":"GY","created_at":"2026-07-03 19:11:36.857933+00"},
{"id":8,"nome":"Paraguay","sigla":"PY","created_at":"2026-07-03 19:11:37.694197+00"},
{"id":9,"nome":"Peru","sigla":"PE","created_at":"2026-07-03 19:11:39.028817+00"},
{"id":10,"nome":"Suriname","sigla":"SR","created_at":"2026-07-03 19:11:41.162543+00"},
{"id":11,"nome":"Uruguay","sigla":"UY","created_at":"2026-07-03 19:11:41.932959+00"},
{"id":12,"nome":"Venezuela","sigla":"VE","created_at":"2026-07-03 19:11:43.385756+00"}]');
insert into public.estados select * from json_populate_recordset(null::public.estados, '[{"id":1,"pais_id":1,"nome":"Buenos Aires","sigla":"B","created_at":"2026-07-03 19:11:24.821049+00"},
{"id":2,"pais_id":1,"nome":"Catamarca","sigla":"K","created_at":"2026-07-03 19:11:24.983448+00"},
{"id":3,"pais_id":1,"nome":"Chaco","sigla":"H","created_at":"2026-07-03 19:11:25.081214+00"},
{"id":4,"pais_id":1,"nome":"Chubut","sigla":"U","created_at":"2026-07-03 19:11:25.193234+00"},
{"id":5,"pais_id":1,"nome":"Ciudad Autónoma de Buenos Aires","sigla":"C","created_at":"2026-07-03 19:11:25.295902+00"},
{"id":6,"pais_id":1,"nome":"Corrientes","sigla":"W","created_at":"2026-07-03 19:11:25.354147+00"},
{"id":7,"pais_id":1,"nome":"Córdoba","sigla":"X","created_at":"2026-07-03 19:11:25.447624+00"},
{"id":8,"pais_id":1,"nome":"Entre Ríos","sigla":"E","created_at":"2026-07-03 19:11:25.562972+00"},
{"id":9,"pais_id":1,"nome":"Formosa","sigla":"P","created_at":"2026-07-03 19:11:25.637792+00"},
{"id":10,"pais_id":1,"nome":"Jujuy","sigla":"Y","created_at":"2026-07-03 19:11:25.716425+00"},
{"id":11,"pais_id":1,"nome":"La Pampa","sigla":"L","created_at":"2026-07-03 19:11:25.794976+00"},
{"id":12,"pais_id":1,"nome":"La Rioja","sigla":"F","created_at":"2026-07-03 19:11:25.875019+00"},
{"id":13,"pais_id":1,"nome":"Mendoza","sigla":"M","created_at":"2026-07-03 19:11:25.962356+00"},
{"id":14,"pais_id":1,"nome":"Misiones","sigla":"N","created_at":"2026-07-03 19:11:26.057822+00"},
{"id":15,"pais_id":1,"nome":"Neuquén","sigla":"Q","created_at":"2026-07-03 19:11:26.136407+00"},
{"id":16,"pais_id":1,"nome":"Río Negro","sigla":"R","created_at":"2026-07-03 19:11:26.217669+00"},
{"id":17,"pais_id":1,"nome":"Salta","sigla":"A","created_at":"2026-07-03 19:11:26.294377+00"},
{"id":18,"pais_id":1,"nome":"San Juan","sigla":"J","created_at":"2026-07-03 19:11:26.375464+00"},
{"id":19,"pais_id":1,"nome":"San Luis","sigla":"D","created_at":"2026-07-03 19:11:26.459487+00"},
{"id":20,"pais_id":1,"nome":"Santa Cruz","sigla":"Z","created_at":"2026-07-03 19:11:26.579048+00"},
{"id":21,"pais_id":1,"nome":"Santa Fe","sigla":"S","created_at":"2026-07-03 19:11:26.659702+00"},
{"id":22,"pais_id":1,"nome":"Santiago del Estero","sigla":"G","created_at":"2026-07-03 19:11:26.737204+00"},
{"id":23,"pais_id":1,"nome":"Tierra del Fuego","sigla":"V","created_at":"2026-07-03 19:11:26.815845+00"},
{"id":24,"pais_id":1,"nome":"Tucumán","sigla":"T","created_at":"2026-07-03 19:11:26.889045+00"},
{"id":25,"pais_id":2,"nome":"Beni Department","sigla":"B","created_at":"2026-07-03 19:11:27.021016+00"},
{"id":26,"pais_id":2,"nome":"Chuquisaca Department","sigla":"H","created_at":"2026-07-03 19:11:27.100191+00"},
{"id":27,"pais_id":2,"nome":"Cochabamba Department","sigla":"C","created_at":"2026-07-03 19:11:27.176855+00"},
{"id":28,"pais_id":2,"nome":"La Paz Department","sigla":"L","created_at":"2026-07-03 19:11:27.258545+00"},
{"id":29,"pais_id":2,"nome":"Oruro Department","sigla":"O","created_at":"2026-07-03 19:11:27.328741+00"},
{"id":30,"pais_id":2,"nome":"Pando Department","sigla":"N","created_at":"2026-07-03 19:11:27.403446+00"},
{"id":31,"pais_id":2,"nome":"Potosí Department","sigla":"P","created_at":"2026-07-03 19:11:27.799225+00"},
{"id":32,"pais_id":2,"nome":"Santa Cruz Department","sigla":"S","created_at":"2026-07-03 19:11:27.882094+00"},
{"id":33,"pais_id":2,"nome":"Tarija Department","sigla":"T","created_at":"2026-07-03 19:11:27.959564+00"},
{"id":34,"pais_id":3,"nome":"Acre","sigla":"AC","created_at":"2026-07-03 19:11:28.096784+00"},
{"id":35,"pais_id":3,"nome":"Alagoas","sigla":"AL","created_at":"2026-07-03 19:11:28.170114+00"},
{"id":36,"pais_id":3,"nome":"Amapá","sigla":"AP","created_at":"2026-07-03 19:11:28.25346+00"},
{"id":37,"pais_id":3,"nome":"Amazonas","sigla":"AM","created_at":"2026-07-03 19:11:28.329227+00"},
{"id":38,"pais_id":3,"nome":"Bahia","sigla":"BA","created_at":"2026-07-03 19:11:28.40657+00"},
{"id":39,"pais_id":3,"nome":"Ceará","sigla":"CE","created_at":"2026-07-03 19:11:28.493529+00"},
{"id":40,"pais_id":3,"nome":"Distrito Federal","sigla":"DF","created_at":"2026-07-03 19:11:28.570097+00"},
{"id":41,"pais_id":3,"nome":"Espírito Santo","sigla":"ES","created_at":"2026-07-03 19:11:28.646124+00"},
{"id":42,"pais_id":3,"nome":"Goiás","sigla":"GO","created_at":"2026-07-03 19:11:28.726713+00"},
{"id":43,"pais_id":3,"nome":"Maranhão","sigla":"MA","created_at":"2026-07-03 19:11:28.808592+00"},
{"id":44,"pais_id":3,"nome":"Mato Grosso","sigla":"MT","created_at":"2026-07-03 19:11:28.889366+00"},
{"id":45,"pais_id":3,"nome":"Mato Grosso do Sul","sigla":"MS","created_at":"2026-07-03 19:11:28.969511+00"},
{"id":46,"pais_id":3,"nome":"Minas Gerais","sigla":"MG","created_at":"2026-07-03 19:11:29.056195+00"},
{"id":47,"pais_id":3,"nome":"Paraná","sigla":"PR","created_at":"2026-07-03 19:11:29.191449+00"},
{"id":48,"pais_id":3,"nome":"Paraíba","sigla":"PB","created_at":"2026-07-03 19:11:29.273917+00"},
{"id":49,"pais_id":3,"nome":"Pará","sigla":"PA","created_at":"2026-07-03 19:11:29.347539+00"},
{"id":50,"pais_id":3,"nome":"Pernambuco","sigla":"PE","created_at":"2026-07-03 19:11:29.42385+00"},
{"id":51,"pais_id":3,"nome":"Piauí","sigla":"PI","created_at":"2026-07-03 19:11:29.507585+00"},
{"id":52,"pais_id":3,"nome":"Rio Grande do Norte","sigla":"RN","created_at":"2026-07-03 19:11:29.584483+00"},
{"id":53,"pais_id":3,"nome":"Rio Grande do Sul","sigla":"RS","created_at":"2026-07-03 19:11:29.687463+00"},
{"id":54,"pais_id":3,"nome":"Rio de Janeiro","sigla":"RJ","created_at":"2026-07-03 19:11:29.813085+00"},
{"id":55,"pais_id":3,"nome":"Rondônia","sigla":"RO","created_at":"2026-07-03 19:11:29.887987+00"},
{"id":56,"pais_id":3,"nome":"Roraima","sigla":"RR","created_at":"2026-07-03 19:11:29.963638+00"},
{"id":57,"pais_id":3,"nome":"Santa Catarina","sigla":"SC","created_at":"2026-07-03 19:11:30.049342+00"},
{"id":58,"pais_id":3,"nome":"Sergipe","sigla":"SE","created_at":"2026-07-03 19:11:30.135+00"},
{"id":59,"pais_id":3,"nome":"São Paulo","sigla":"SP","created_at":"2026-07-03 19:11:30.212159+00"},
{"id":60,"pais_id":3,"nome":"Tocantins","sigla":"TO","created_at":"2026-07-03 19:11:30.342397+00"},
{"id":61,"pais_id":4,"nome":"Aisén del General Carlos Ibañez del Campo","sigla":"AI","created_at":"2026-07-03 19:11:30.466671+00"},
{"id":62,"pais_id":4,"nome":"Antofagasta","sigla":"AN","created_at":"2026-07-03 19:11:30.551514+00"},
{"id":63,"pais_id":4,"nome":"Arica y Parinacota","sigla":"AP","created_at":"2026-07-03 19:11:30.623099+00"},
{"id":64,"pais_id":4,"nome":"Atacama","sigla":"AT","created_at":"2026-07-03 19:11:30.696125+00"},
{"id":65,"pais_id":4,"nome":"Biobío","sigla":"BI","created_at":"2026-07-03 19:11:30.772042+00"},
{"id":66,"pais_id":4,"nome":"Coquimbo","sigla":"CO","created_at":"2026-07-03 19:11:30.840126+00"},
{"id":67,"pais_id":4,"nome":"La Araucanía","sigla":"AR","created_at":"2026-07-03 19:11:30.912104+00"},
{"id":68,"pais_id":4,"nome":"Libertador General Bernardo O''Higgins","sigla":"LI","created_at":"2026-07-03 19:11:30.996167+00"},
{"id":69,"pais_id":4,"nome":"Los Lagos","sigla":"LL","created_at":"2026-07-03 19:11:31.074225+00"},
{"id":70,"pais_id":4,"nome":"Los Ríos","sigla":"LR","created_at":"2026-07-03 19:11:31.152101+00"},
{"id":71,"pais_id":4,"nome":"Magallanes y de la Antártica Chilena","sigla":"MA","created_at":"2026-07-03 19:11:31.233182+00"},
{"id":72,"pais_id":4,"nome":"Maule","sigla":"ML","created_at":"2026-07-03 19:11:31.317431+00"},
{"id":73,"pais_id":4,"nome":"Región Metropolitana de Santiago","sigla":"RM","created_at":"2026-07-03 19:11:31.396057+00"},
{"id":74,"pais_id":4,"nome":"Tarapacá","sigla":"TA","created_at":"2026-07-03 19:11:31.479026+00"},
{"id":75,"pais_id":4,"nome":"Valparaíso","sigla":"VS","created_at":"2026-07-03 19:11:31.557962+00"},
{"id":76,"pais_id":4,"nome":"Ñuble","sigla":"NB","created_at":"2026-07-03 19:11:31.634016+00"},
{"id":77,"pais_id":5,"nome":"Amazonas","sigla":"AMA","created_at":"2026-07-03 19:11:31.761831+00"},
{"id":78,"pais_id":5,"nome":"Antioquia","sigla":"ANT","created_at":"2026-07-03 19:11:31.832646+00"},
{"id":79,"pais_id":5,"nome":"Arauca","sigla":"ARA","created_at":"2026-07-03 19:11:31.909715+00"},
{"id":80,"pais_id":5,"nome":"Archipiélago de San Andrés, Providencia y Santa Catalina","sigla":"SAP","created_at":"2026-07-03 19:11:31.989147+00"},
{"id":81,"pais_id":5,"nome":"Atlántico","sigla":"ATL","created_at":"2026-07-03 19:11:32.066883+00"},
{"id":82,"pais_id":5,"nome":"Bogotá D.C.","sigla":"DC","created_at":"2026-07-03 19:11:32.139461+00"},
{"id":83,"pais_id":5,"nome":"Bolívar","sigla":"BOL","created_at":"2026-07-03 19:11:32.209685+00"},
{"id":84,"pais_id":5,"nome":"Boyacá","sigla":"BOY","created_at":"2026-07-03 19:11:32.285632+00"},
{"id":85,"pais_id":5,"nome":"Caldas","sigla":"CAL","created_at":"2026-07-03 19:11:32.377909+00"},
{"id":86,"pais_id":5,"nome":"Caquetá","sigla":"CAQ","created_at":"2026-07-03 19:11:32.461797+00"},
{"id":87,"pais_id":5,"nome":"Casanare","sigla":"CAS","created_at":"2026-07-03 19:11:32.541557+00"},
{"id":88,"pais_id":5,"nome":"Cauca","sigla":"CAU","created_at":"2026-07-03 19:11:32.61735+00"},
{"id":89,"pais_id":5,"nome":"Cesar","sigla":"CES","created_at":"2026-07-03 19:11:32.692755+00"},
{"id":90,"pais_id":5,"nome":"Chocó","sigla":"CHO","created_at":"2026-07-03 19:11:32.77048+00"},
{"id":91,"pais_id":5,"nome":"Cundinamarca","sigla":"CUN","created_at":"2026-07-03 19:11:32.840981+00"},
{"id":92,"pais_id":5,"nome":"Córdoba","sigla":"COR","created_at":"2026-07-03 19:11:32.915049+00"},
{"id":93,"pais_id":5,"nome":"Guainía","sigla":"GUA","created_at":"2026-07-03 19:11:32.987998+00"},
{"id":94,"pais_id":5,"nome":"Guaviare","sigla":"GUV","created_at":"2026-07-03 19:11:33.056864+00"},
{"id":95,"pais_id":5,"nome":"Huila","sigla":"HUI","created_at":"2026-07-03 19:11:33.128908+00"},
{"id":96,"pais_id":5,"nome":"La Guajira","sigla":"LAG","created_at":"2026-07-03 19:11:33.225703+00"},
{"id":97,"pais_id":5,"nome":"Magdalena","sigla":"MAG","created_at":"2026-07-03 19:11:33.305539+00"},
{"id":98,"pais_id":5,"nome":"Meta","sigla":"MET","created_at":"2026-07-03 19:11:33.387296+00"},
{"id":99,"pais_id":5,"nome":"Nariño","sigla":"NAR","created_at":"2026-07-03 19:11:33.495127+00"},
{"id":100,"pais_id":5,"nome":"Norte de Santander","sigla":"NSA","created_at":"2026-07-03 19:11:33.596684+00"},
{"id":101,"pais_id":5,"nome":"Putumayo","sigla":"PUT","created_at":"2026-07-03 19:11:33.689352+00"},
{"id":102,"pais_id":5,"nome":"Quindío","sigla":"QUI","created_at":"2026-07-03 19:11:33.811757+00"},
{"id":103,"pais_id":5,"nome":"Risaralda","sigla":"RIS","created_at":"2026-07-03 19:11:33.898512+00"},
{"id":104,"pais_id":5,"nome":"Santander","sigla":"SAN","created_at":"2026-07-03 19:11:33.993755+00"},
{"id":105,"pais_id":5,"nome":"Sucre","sigla":"SUC","created_at":"2026-07-03 19:11:34.092885+00"},
{"id":106,"pais_id":5,"nome":"Tolima","sigla":"TOL","created_at":"2026-07-03 19:11:34.212132+00"},
{"id":107,"pais_id":5,"nome":"Valle del Cauca","sigla":"VAC","created_at":"2026-07-03 19:11:34.341286+00"},
{"id":108,"pais_id":5,"nome":"Vaupés","sigla":"VAU","created_at":"2026-07-03 19:11:34.459146+00"},
{"id":109,"pais_id":5,"nome":"Vichada","sigla":"VID","created_at":"2026-07-03 19:11:34.593882+00"},
{"id":110,"pais_id":6,"nome":"Azuay","sigla":"A","created_at":"2026-07-03 19:11:34.773785+00"},
{"id":111,"pais_id":6,"nome":"Bolívar","sigla":"B","created_at":"2026-07-03 19:11:34.881465+00"},
{"id":112,"pais_id":6,"nome":"Carchi","sigla":"C","created_at":"2026-07-03 19:11:34.963246+00"},
{"id":113,"pais_id":6,"nome":"Cañar","sigla":"F","created_at":"2026-07-03 19:11:35.057289+00"},
{"id":114,"pais_id":6,"nome":"Chimborazo","sigla":"H","created_at":"2026-07-03 19:11:35.170262+00"},
{"id":115,"pais_id":6,"nome":"Cotopaxi","sigla":"X","created_at":"2026-07-03 19:11:35.280755+00"},
{"id":116,"pais_id":6,"nome":"El Oro","sigla":"O","created_at":"2026-07-03 19:11:35.388016+00"},
{"id":117,"pais_id":6,"nome":"Esmeraldas","sigla":"E","created_at":"2026-07-03 19:11:35.496425+00"},
{"id":118,"pais_id":6,"nome":"Galápagos","sigla":"W","created_at":"2026-07-03 19:11:35.605046+00"},
{"id":119,"pais_id":6,"nome":"Guayas","sigla":"G","created_at":"2026-07-03 19:11:35.705251+00"},
{"id":120,"pais_id":6,"nome":"Imbabura","sigla":"I","created_at":"2026-07-03 19:11:35.798156+00"},
{"id":121,"pais_id":6,"nome":"Loja","sigla":"L","created_at":"2026-07-03 19:11:35.897091+00"},
{"id":122,"pais_id":6,"nome":"Los Ríos","sigla":"R","created_at":"2026-07-03 19:11:35.985289+00"},
{"id":123,"pais_id":6,"nome":"Manabí","sigla":"M","created_at":"2026-07-03 19:11:36.061106+00"},
{"id":124,"pais_id":6,"nome":"Morona-Santiago","sigla":"S","created_at":"2026-07-03 19:11:36.131061+00"},
{"id":125,"pais_id":6,"nome":"Napo","sigla":"N","created_at":"2026-07-03 19:11:36.20436+00"},
{"id":126,"pais_id":6,"nome":"Orellana","sigla":"D","created_at":"2026-07-03 19:11:36.271771+00"},
{"id":127,"pais_id":6,"nome":"Pastaza","sigla":"Y","created_at":"2026-07-03 19:11:36.351814+00"},
{"id":128,"pais_id":6,"nome":"Pichincha","sigla":"P","created_at":"2026-07-03 19:11:36.423121+00"},
{"id":129,"pais_id":6,"nome":"Santa Elena","sigla":"SE","created_at":"2026-07-03 19:11:36.494608+00"},
{"id":130,"pais_id":6,"nome":"Santo Domingo de los Tsáchilas","sigla":"SD","created_at":"2026-07-03 19:11:36.572623+00"},
{"id":131,"pais_id":6,"nome":"Sucumbíos","sigla":"U","created_at":"2026-07-03 19:11:36.641797+00"},
{"id":132,"pais_id":6,"nome":"Tungurahua","sigla":"T","created_at":"2026-07-03 19:11:36.712998+00"},
{"id":133,"pais_id":6,"nome":"Zamora Chinchipe","sigla":"Z","created_at":"2026-07-03 19:11:36.785853+00"},
{"id":134,"pais_id":7,"nome":"Barima-Waini","sigla":"BA","created_at":"2026-07-03 19:11:36.892641+00"},
{"id":135,"pais_id":7,"nome":"Cuyuni-Mazaruni","sigla":"CU","created_at":"2026-07-03 19:11:36.964725+00"},
{"id":136,"pais_id":7,"nome":"Demerara-Mahaica","sigla":"DE","created_at":"2026-07-03 19:11:37.036012+00"},
{"id":137,"pais_id":7,"nome":"East Berbice-Corentyne","sigla":"EB","created_at":"2026-07-03 19:11:37.125748+00"},
{"id":138,"pais_id":7,"nome":"Essequibo Islands-West Demerara","sigla":"ES","created_at":"2026-07-03 19:11:37.202577+00"},
{"id":139,"pais_id":7,"nome":"Mahaica-Berbice","sigla":"MA","created_at":"2026-07-03 19:11:37.277599+00"},
{"id":140,"pais_id":7,"nome":"Pomeroon-Supenaam","sigla":"PM","created_at":"2026-07-03 19:11:37.348571+00"},
{"id":141,"pais_id":7,"nome":"Potaro-Siparuni","sigla":"PT","created_at":"2026-07-03 19:11:37.422242+00"},
{"id":142,"pais_id":7,"nome":"Upper Demerara-Berbice","sigla":"UD","created_at":"2026-07-03 19:11:37.499042+00"},
{"id":143,"pais_id":7,"nome":"Upper Takutu-Upper Essequibo","sigla":"UT","created_at":"2026-07-03 19:11:37.626345+00"},
{"id":144,"pais_id":8,"nome":"Alto Paraguay Department","sigla":"16","created_at":"2026-07-03 19:11:37.731199+00"},
{"id":145,"pais_id":8,"nome":"Alto Paraná Department","sigla":"10","created_at":"2026-07-03 19:11:37.804828+00"},
{"id":146,"pais_id":8,"nome":"Amambay Department","sigla":"13","created_at":"2026-07-03 19:11:37.873799+00"},
{"id":147,"pais_id":8,"nome":"Boquerón Department","sigla":"19","created_at":"2026-07-03 19:11:37.941769+00"},
{"id":148,"pais_id":8,"nome":"Caaguazú","sigla":"5","created_at":"2026-07-03 19:11:38.010723+00"},
{"id":149,"pais_id":8,"nome":"Caazapá","sigla":"6","created_at":"2026-07-03 19:11:38.088196+00"},
{"id":150,"pais_id":8,"nome":"Canindeyú","sigla":"14","created_at":"2026-07-03 19:11:38.163827+00"},
{"id":151,"pais_id":8,"nome":"Central Department","sigla":"11","created_at":"2026-07-03 19:11:38.238845+00"},
{"id":152,"pais_id":8,"nome":"Concepción Department","sigla":"1","created_at":"2026-07-03 19:11:38.331325+00"},
{"id":153,"pais_id":8,"nome":"Cordillera Department","sigla":"3","created_at":"2026-07-03 19:11:38.405066+00"},
{"id":154,"pais_id":8,"nome":"Guairá Department","sigla":"4","created_at":"2026-07-03 19:11:38.482086+00"},
{"id":155,"pais_id":8,"nome":"Itapúa","sigla":"7","created_at":"2026-07-03 19:11:38.552165+00"},
{"id":156,"pais_id":8,"nome":"Misiones Department","sigla":"8","created_at":"2026-07-03 19:11:38.626564+00"},
{"id":157,"pais_id":8,"nome":"Paraguarí Department","sigla":"9","created_at":"2026-07-03 19:11:38.708065+00"},
{"id":158,"pais_id":8,"nome":"Presidente Hayes Department","sigla":"15","created_at":"2026-07-03 19:11:38.800146+00"},
{"id":159,"pais_id":8,"nome":"San Pedro Department","sigla":"2","created_at":"2026-07-03 19:11:38.869903+00"},
{"id":160,"pais_id":8,"nome":"Ñeembucú Department","sigla":"12","created_at":"2026-07-03 19:11:38.949674+00"},
{"id":161,"pais_id":9,"nome":"Amazonas","sigla":"AMA","created_at":"2026-07-03 19:11:39.065878+00"},
{"id":162,"pais_id":9,"nome":"Apurímac","sigla":"APU","created_at":"2026-07-03 19:11:39.138868+00"},
{"id":163,"pais_id":9,"nome":"Arequipa","sigla":"ARE","created_at":"2026-07-03 19:11:39.238322+00"},
{"id":164,"pais_id":9,"nome":"Ayacucho","sigla":"AYA","created_at":"2026-07-03 19:11:39.337435+00"},
{"id":165,"pais_id":9,"nome":"Cajamarca","sigla":"CAJ","created_at":"2026-07-03 19:11:39.464837+00"},
{"id":166,"pais_id":9,"nome":"Callao","sigla":"CAL","created_at":"2026-07-03 19:11:39.569141+00"},
{"id":167,"pais_id":9,"nome":"Cusco","sigla":"CUS","created_at":"2026-07-03 19:11:39.654063+00"},
{"id":168,"pais_id":9,"nome":"Huancavelica","sigla":"HUV","created_at":"2026-07-03 19:11:39.730352+00"},
{"id":169,"pais_id":9,"nome":"Huanuco","sigla":"HUC","created_at":"2026-07-03 19:11:39.799248+00"},
{"id":170,"pais_id":9,"nome":"Ica","sigla":"ICA","created_at":"2026-07-03 19:11:39.873175+00"},
{"id":171,"pais_id":9,"nome":"Junín","sigla":"JUN","created_at":"2026-07-03 19:11:39.947396+00"},
{"id":172,"pais_id":9,"nome":"La Libertad","sigla":"LAL","created_at":"2026-07-03 19:11:40.031455+00"},
{"id":173,"pais_id":9,"nome":"Lambayeque","sigla":"LAM","created_at":"2026-07-03 19:11:40.128528+00"},
{"id":174,"pais_id":9,"nome":"Lima","sigla":"LIM","created_at":"2026-07-03 19:11:40.229682+00"},
{"id":175,"pais_id":9,"nome":"Loreto","sigla":"LOR","created_at":"2026-07-03 19:11:40.299734+00"},
{"id":176,"pais_id":9,"nome":"Madre de Dios","sigla":"MDD","created_at":"2026-07-03 19:11:40.374792+00"},
{"id":177,"pais_id":9,"nome":"Moquegua","sigla":"MOQ","created_at":"2026-07-03 19:11:40.480095+00"},
{"id":178,"pais_id":9,"nome":"Pasco","sigla":"PAS","created_at":"2026-07-03 19:11:40.568576+00"},
{"id":179,"pais_id":9,"nome":"Piura","sigla":"PIU","created_at":"2026-07-03 19:11:40.638162+00"},
{"id":180,"pais_id":9,"nome":"Puno","sigla":"PUN","created_at":"2026-07-03 19:11:40.715005+00"},
{"id":181,"pais_id":9,"nome":"San Martín","sigla":"SAM","created_at":"2026-07-03 19:11:40.793514+00"},
{"id":182,"pais_id":9,"nome":"Tacna","sigla":"TAC","created_at":"2026-07-03 19:11:40.866559+00"},
{"id":183,"pais_id":9,"nome":"Tumbes","sigla":"TUM","created_at":"2026-07-03 19:11:40.934978+00"},
{"id":184,"pais_id":9,"nome":"Ucayali","sigla":"UCA","created_at":"2026-07-03 19:11:41.008457+00"},
{"id":185,"pais_id":9,"nome":"Áncash","sigla":"ANC","created_at":"2026-07-03 19:11:41.088424+00"},
{"id":186,"pais_id":10,"nome":"Brokopondo District","sigla":"BR","created_at":"2026-07-03 19:11:41.197926+00"},
{"id":187,"pais_id":10,"nome":"Commewijne District","sigla":"CM","created_at":"2026-07-03 19:11:41.27141+00"},
{"id":188,"pais_id":10,"nome":"Coronie District","sigla":"CR","created_at":"2026-07-03 19:11:41.357867+00"},
{"id":189,"pais_id":10,"nome":"Marowijne District","sigla":"MA","created_at":"2026-07-03 19:11:41.449747+00"},
{"id":190,"pais_id":10,"nome":"Nickerie District","sigla":"NI","created_at":"2026-07-03 19:11:41.518795+00"},
{"id":191,"pais_id":10,"nome":"Para District","sigla":"PR","created_at":"2026-07-03 19:11:41.594098+00"},
{"id":192,"pais_id":10,"nome":"Paramaribo District","sigla":"PM","created_at":"2026-07-03 19:11:41.667737+00"},
{"id":193,"pais_id":10,"nome":"Saramacca District","sigla":"SA","created_at":"2026-07-03 19:11:41.745942+00"},
{"id":194,"pais_id":10,"nome":"Sipaliwini District","sigla":"SI","created_at":"2026-07-03 19:11:41.820603+00"},
{"id":195,"pais_id":10,"nome":"Wanica District","sigla":"WA","created_at":"2026-07-03 19:11:41.857446+00"},
{"id":196,"pais_id":11,"nome":"Artigas Department","sigla":"AR","created_at":"2026-07-03 19:11:41.968721+00"},
{"id":197,"pais_id":11,"nome":"Canelones Department","sigla":"CA","created_at":"2026-07-03 19:11:42.03534+00"},
{"id":198,"pais_id":11,"nome":"Cerro Largo Department","sigla":"CL","created_at":"2026-07-03 19:11:42.10869+00"},
{"id":199,"pais_id":11,"nome":"Colonia Department","sigla":"CO","created_at":"2026-07-03 19:11:42.184246+00"},
{"id":200,"pais_id":11,"nome":"Durazno Department","sigla":"DU","created_at":"2026-07-03 19:11:42.258682+00"},
{"id":201,"pais_id":11,"nome":"Flores Department","sigla":"FS","created_at":"2026-07-03 19:11:42.330962+00"},
{"id":202,"pais_id":11,"nome":"Florida Department","sigla":"FD","created_at":"2026-07-03 19:11:42.405614+00"},
{"id":203,"pais_id":11,"nome":"Lavalleja Department","sigla":"LA","created_at":"2026-07-03 19:11:42.481483+00"},
{"id":204,"pais_id":11,"nome":"Maldonado Department","sigla":"MA","created_at":"2026-07-03 19:11:42.554249+00"},
{"id":205,"pais_id":11,"nome":"Montevideo Department","sigla":"MO","created_at":"2026-07-03 19:11:42.625969+00"},
{"id":206,"pais_id":11,"nome":"Paysandú Department","sigla":"PA","created_at":"2026-07-03 19:11:42.700893+00"},
{"id":207,"pais_id":11,"nome":"Rivera Department","sigla":"RV","created_at":"2026-07-03 19:11:42.779192+00"},
{"id":208,"pais_id":11,"nome":"Rocha Department","sigla":"RO","created_at":"2026-07-03 19:11:42.85438+00"},
{"id":209,"pais_id":11,"nome":"Río Negro Department","sigla":"RN","created_at":"2026-07-03 19:11:42.926397+00"},
{"id":210,"pais_id":11,"nome":"Salto Department","sigla":"SA","created_at":"2026-07-03 19:11:42.998864+00"},
{"id":211,"pais_id":11,"nome":"San José Department","sigla":"SJ","created_at":"2026-07-03 19:11:43.078002+00"},
{"id":212,"pais_id":11,"nome":"Soriano Department","sigla":"SO","created_at":"2026-07-03 19:11:43.152671+00"},
{"id":213,"pais_id":11,"nome":"Tacuarembó Department","sigla":"TA","created_at":"2026-07-03 19:11:43.22825+00"},
{"id":214,"pais_id":11,"nome":"Treinta y Tres Department","sigla":"TT","created_at":"2026-07-03 19:11:43.311298+00"},
{"id":215,"pais_id":12,"nome":"Amazonas","sigla":"Z","created_at":"2026-07-03 19:11:43.421211+00"},
{"id":216,"pais_id":12,"nome":"Anzoátegui","sigla":"B","created_at":"2026-07-03 19:11:43.520718+00"},
{"id":217,"pais_id":12,"nome":"Apure","sigla":"C","created_at":"2026-07-03 19:11:43.59673+00"},
{"id":218,"pais_id":12,"nome":"Aragua","sigla":"D","created_at":"2026-07-03 19:11:43.633337+00"},
{"id":219,"pais_id":12,"nome":"Barinas","sigla":"E","created_at":"2026-07-03 19:11:43.70676+00"},
{"id":220,"pais_id":12,"nome":"Bolívar","sigla":"F","created_at":"2026-07-03 19:11:43.788253+00"},
{"id":221,"pais_id":12,"nome":"Carabobo","sigla":"G","created_at":"2026-07-03 19:11:43.866457+00"},
{"id":222,"pais_id":12,"nome":"Cojedes","sigla":"H","created_at":"2026-07-03 19:11:43.938803+00"},
{"id":223,"pais_id":12,"nome":"Delta Amacuro","sigla":"Y","created_at":"2026-07-03 19:11:44.013274+00"},
{"id":224,"pais_id":12,"nome":"Distrito Capital","sigla":"A","created_at":"2026-07-03 19:11:44.096171+00"},
{"id":225,"pais_id":12,"nome":"Falcón","sigla":"I","created_at":"2026-07-03 19:11:44.168154+00"},
{"id":226,"pais_id":12,"nome":"Federal Dependencies of Venezuela","sigla":"W","created_at":"2026-07-03 19:11:44.240936+00"},
{"id":227,"pais_id":12,"nome":"Guárico","sigla":"J","created_at":"2026-07-03 19:11:44.292486+00"},
{"id":228,"pais_id":12,"nome":"La Guaira","sigla":"X","created_at":"2026-07-03 19:11:44.3649+00"},
{"id":229,"pais_id":12,"nome":"Lara","sigla":"K","created_at":"2026-07-03 19:11:44.433919+00"},
{"id":230,"pais_id":12,"nome":"Miranda","sigla":"M","created_at":"2026-07-03 19:11:44.503175+00"},
{"id":231,"pais_id":12,"nome":"Monagas","sigla":"N","created_at":"2026-07-03 19:11:44.575853+00"},
{"id":232,"pais_id":12,"nome":"Mérida","sigla":"L","created_at":"2026-07-03 19:11:44.651617+00"},
{"id":233,"pais_id":12,"nome":"Nueva Esparta","sigla":"O","created_at":"2026-07-03 19:11:44.724634+00"},
{"id":234,"pais_id":12,"nome":"Portuguesa","sigla":"P","created_at":"2026-07-03 19:11:44.795927+00"},
{"id":235,"pais_id":12,"nome":"Sucre","sigla":"R","created_at":"2026-07-03 19:11:44.863897+00"},
{"id":236,"pais_id":12,"nome":"Trujillo","sigla":"T","created_at":"2026-07-03 19:11:44.938694+00"},
{"id":237,"pais_id":12,"nome":"Táchira","sigla":"S","created_at":"2026-07-03 19:11:45.023524+00"},
{"id":238,"pais_id":12,"nome":"Yaracuy","sigla":"U","created_at":"2026-07-03 19:11:45.098041+00"},
{"id":239,"pais_id":12,"nome":"Zulia","sigla":"V","created_at":"2026-07-03 19:11:45.175463+00"}]');
insert into public.categories select * from json_populate_recordset(null::public.categories, '[{"id":"caprinos","name_pt":"Caprinos","name_es":"Caprinos","icon":"🐐","color":"#16a34a","active":true,"sort_order":3},
{"id":"cat-aquicult","name_pt":"Aquicultura","name_es":"Acuicultura","icon":"🐟","color":"#0891B2","active":true,"sort_order":6},
{"id":"cat-aves","name_pt":"Aves","name_es":"Aves","icon":"🐔","color":"#2563EB","active":true,"sort_order":5},
{"id":"cat-bovinos","name_pt":"Bovinos","name_es":"Bovinos","icon":"🐄","color":"#D97706","active":true,"sort_order":0},
{"id":"cat-equinos","name_pt":"Equinos","name_es":"Equinos","icon":"🐎","color":"#B45309","active":true,"sort_order":1},
{"id":"cat-genetica","name_pt":"Genética","name_es":"Genética","icon":"🧬","color":"#DB2777","active":true,"sort_order":9},
{"id":"cat-imoveis","name_pt":"Imóveis Rurais","name_es":"Inmuebles","icon":"🏡","color":"#7C3AED","active":true,"sort_order":10},
{"id":"cat-insumos","name_pt":"Insumos","name_es":"Insumos","icon":"🌱","color":"#15803D","active":true,"sort_order":7},
{"id":"cat-maquinas","name_pt":"Máquinas","name_es":"Maquinaria","icon":"🚜","color":"#1D4ED8","active":true,"sort_order":11},
{"id":"cat-outros","name_pt":"Outros","name_es":"Otros","icon":"📦","color":"#475569","active":true,"sort_order":13},
{"id":"cat-ovinos","name_pt":"Ovinos","name_es":"Ovinos","icon":"🐑","color":"#16A34A","active":true,"sort_order":4},
{"id":"cat-servicos","name_pt":"Serviços","name_es":"Servicios","icon":"🔧","color":"#C2410C","active":true,"sort_order":12},
{"id":"cat-suinos","name_pt":"Suínos","name_es":"Cerdos","icon":"🐷","color":"#EA580C","active":true,"sort_order":2},
{"id":"medicamentos","name_pt":"Medicamentos","name_es":"Medicamentos","icon":"💊","color":"#16a34a","active":true,"sort_order":8}]');
insert into public.subcategories select * from json_populate_recordset(null::public.subcategories, '[{"id":"sub-aquicultura-camarao","category_id":"cat-aquicult","name_pt":"Camarão","name_es":"Camarón","active":true,"sort_order":2},
{"id":"sub-aquicultura-equipamentos","category_id":"cat-aquicult","name_pt":"Equipamentos de Aquicultura","name_es":"Equipos de Acuicultura","active":true,"sort_order":4},
{"id":"sub-aquicultura-peixes-ornamentais","category_id":"cat-aquicult","name_pt":"Peixes Ornamentais","name_es":"Peces Ornamentales","active":true,"sort_order":3},
{"id":"sub-aquicultura-tilapia","category_id":"cat-aquicult","name_pt":"Tilápia","name_es":"Tilapia","active":true,"sort_order":1},
{"id":"sub-aves-codornas","category_id":"cat-aves","name_pt":"Codornas","name_es":"Codornices","active":true,"sort_order":5},
{"id":"sub-aves-frango-de-corte","category_id":"cat-aves","name_pt":"Frango de Corte","name_es":"Pollo de Engorde","active":true,"sort_order":1},
{"id":"sub-aves-ornamentais","category_id":"cat-aves","name_pt":"Aves Ornamentais","name_es":"Aves Ornamentales","active":true,"sort_order":3},
{"id":"sub-aves-perus","category_id":"cat-aves","name_pt":"Perus","name_es":"Pavos","active":true,"sort_order":4},
{"id":"sub-aves-poedeiras","category_id":"cat-aves","name_pt":"Poedeiras","name_es":"Ponedoras","active":true,"sort_order":2},
{"id":"sub-bovinos-angus","category_id":"cat-bovinos","name_pt":"Angus","name_es":"Angus","active":true,"sort_order":2},
{"id":"sub-bovinos-brahman","category_id":"cat-bovinos","name_pt":"Brahman","name_es":"Brahman","active":true,"sort_order":4},
{"id":"sub-bovinos-brangus","category_id":"cat-bovinos","name_pt":"Brangus","name_es":"Brangus","active":true,"sort_order":3},
{"id":"sub-bovinos-girolando","category_id":"cat-bovinos","name_pt":"Girolando","name_es":"Girolando","active":true,"sort_order":8},
{"id":"sub-bovinos-guzera","category_id":"cat-bovinos","name_pt":"Guzerá","name_es":"Guzerá","active":true,"sort_order":7},
{"id":"sub-bovinos-holandes","category_id":"cat-bovinos","name_pt":"Holandês","name_es":"Holando","active":true,"sort_order":9},
{"id":"sub-bovinos-jersey","category_id":"cat-bovinos","name_pt":"Jersey","name_es":"Jersey","active":true,"sort_order":10},
{"id":"sub-bovinos-mestico-srd","category_id":"cat-bovinos","name_pt":"Mestiço/SRD","name_es":"Mestizo/SRD","active":true,"sort_order":11},
{"id":"sub-bovinos-nelore","category_id":"cat-bovinos","name_pt":"Nelore","name_es":"Nelore","active":true,"sort_order":1},
{"id":"sub-bovinos-senepol","category_id":"cat-bovinos","name_pt":"Senepol","name_es":"Senepol","active":true,"sort_order":5},
{"id":"sub-bovinos-tabapua","category_id":"cat-bovinos","name_pt":"Tabapuã","name_es":"Tabapuá","active":true,"sort_order":6},
{"id":"sub-caprinos-anglo-nubiana","category_id":"caprinos","name_pt":"Anglo-Nubiana","name_es":"Anglo-Nubiana","active":true,"sort_order":3},
{"id":"sub-caprinos-boer","category_id":"caprinos","name_pt":"Boer","name_es":"Boer","active":true,"sort_order":1},
{"id":"sub-caprinos-moxoto-caninde","category_id":"caprinos","name_pt":"Moxotó/Canindé","name_es":"Moxotó/Canindé","active":true,"sort_order":6},
{"id":"sub-caprinos-parda-alpina","category_id":"caprinos","name_pt":"Parda Alpina","name_es":"Alpina Parda","active":true,"sort_order":5},
{"id":"sub-caprinos-saanen","category_id":"caprinos","name_pt":"Saanen","name_es":"Saanen","active":true,"sort_order":2},
{"id":"sub-caprinos-srd","category_id":"caprinos","name_pt":"SRD","name_es":"SRD","active":true,"sort_order":7},
{"id":"sub-caprinos-toggenburg","category_id":"caprinos","name_pt":"Toggenburg","name_es":"Toggenburg","active":true,"sort_order":4},
{"id":"sub-equinos-brasileiro-de-hipismo","category_id":"cat-equinos","name_pt":"Brasileiro de Hipismo","name_es":"Brasileño de Hipismo","active":true,"sort_order":6},
{"id":"sub-equinos-campolina","category_id":"cat-equinos","name_pt":"Campolina","name_es":"Campolina","active":true,"sort_order":4},
{"id":"sub-equinos-crioulo","category_id":"cat-equinos","name_pt":"Crioulo","name_es":"Criollo","active":true,"sort_order":2},
{"id":"sub-equinos-mangalarga-marchador","category_id":"cat-equinos","name_pt":"Mangalarga Marchador","name_es":"Mangalarga Marchador","active":true,"sort_order":3},
{"id":"sub-equinos-ponei","category_id":"cat-equinos","name_pt":"Pônei","name_es":"Poni","active":true,"sort_order":7},
{"id":"sub-equinos-puro-sangue-ingles","category_id":"cat-equinos","name_pt":"Puro Sangue Inglês","name_es":"Pura Sangre Inglés","active":true,"sort_order":5},
{"id":"sub-equinos-quarto-de-milha","category_id":"cat-equinos","name_pt":"Quarto de Milha","name_es":"Cuarto de Milla","active":true,"sort_order":1},
{"id":"sub-genetica-embrioes","category_id":"cat-genetica","name_pt":"Embriões","name_es":"Embriones","active":true,"sort_order":2},
{"id":"sub-genetica-material-genetico-suino","category_id":"cat-genetica","name_pt":"Material Genético Suíno","name_es":"Material Genético Porcino","active":true,"sort_order":4},
{"id":"sub-genetica-semen-bovino","category_id":"cat-genetica","name_pt":"Sêmen Bovino","name_es":"Semen Bovino","active":true,"sort_order":1},
{"id":"sub-genetica-semen-equino","category_id":"cat-genetica","name_pt":"Sêmen Equino","name_es":"Semen Equino","active":true,"sort_order":3},
{"id":"sub-imoveis-fazendas","category_id":"cat-imoveis","name_pt":"Fazendas","name_es":"Estancias","active":true,"sort_order":1},
{"id":"sub-imoveis-galpoes-e-armazens","category_id":"cat-imoveis","name_pt":"Galpões e Armazéns","name_es":"Galpones y Almacenes","active":true,"sort_order":5},
{"id":"sub-imoveis-pastagens","category_id":"cat-imoveis","name_pt":"Pastagens","name_es":"Pastos","active":true,"sort_order":4},
{"id":"sub-imoveis-sitios-e-chacaras","category_id":"cat-imoveis","name_pt":"Sítios e Chácaras","name_es":"Chacras","active":true,"sort_order":2},
{"id":"sub-imoveis-terrenos-agricolas","category_id":"cat-imoveis","name_pt":"Terrenos Agrícolas","name_es":"Terrenos Agrícolas","active":true,"sort_order":3},
{"id":"sub-insumos-defensivos-agricolas","category_id":"cat-insumos","name_pt":"Defensivos Agrícolas","name_es":"Agroquímicos","active":true,"sort_order":3},
{"id":"sub-insumos-fertilizantes","category_id":"cat-insumos","name_pt":"Fertilizantes","name_es":"Fertilizantes","active":true,"sort_order":1},
{"id":"sub-insumos-racao-animal","category_id":"cat-insumos","name_pt":"Ração Animal","name_es":"Alimento Balanceado","active":true,"sort_order":4},
{"id":"sub-insumos-sementes","category_id":"cat-insumos","name_pt":"Sementes","name_es":"Semillas","active":true,"sort_order":2},
{"id":"sub-insumos-suplementos-minerais","category_id":"cat-insumos","name_pt":"Suplementos Minerais","name_es":"Suplementos Minerales","active":true,"sort_order":5},
{"id":"sub-maquinas-caminhoes-e-utilitarios","category_id":"cat-maquinas","name_pt":"Caminhões e Utilitários","name_es":"Camiones y Utilitarios","active":true,"sort_order":6},
{"id":"sub-maquinas-colheitadeiras","category_id":"cat-maquinas","name_pt":"Colheitadeiras","name_es":"Cosechadoras","active":true,"sort_order":2},
{"id":"sub-maquinas-implementos-agricolas","category_id":"cat-maquinas","name_pt":"Implementos Agrícolas","name_es":"Implementos Agrícolas","active":true,"sort_order":3},
{"id":"sub-maquinas-irrigacao","category_id":"cat-maquinas","name_pt":"Equipamentos de Irrigação","name_es":"Equipos de Riego","active":true,"sort_order":5},
{"id":"sub-maquinas-pulverizadores","category_id":"cat-maquinas","name_pt":"Pulverizadores","name_es":"Pulverizadoras","active":true,"sort_order":4},
{"id":"sub-maquinas-tratores","category_id":"cat-maquinas","name_pt":"Tratores","name_es":"Tractores","active":true,"sort_order":1},
{"id":"sub-medicamentos-antibioticos","category_id":"medicamentos","name_pt":"Antibióticos","name_es":"Antibióticos","active":true,"sort_order":2},
{"id":"sub-medicamentos-antiparasitarios","category_id":"medicamentos","name_pt":"Antiparasitários","name_es":"Antiparasitarios","active":true,"sort_order":3},
{"id":"sub-medicamentos-vacinas","category_id":"medicamentos","name_pt":"Vacinas","name_es":"Vacunas","active":true,"sort_order":1},
{"id":"sub-medicamentos-vitaminas-e-suplementos","category_id":"medicamentos","name_pt":"Vitaminas e Suplementos","name_es":"Vitaminas y Suplementos","active":true,"sort_order":4},
{"id":"sub-outros-diversos","category_id":"cat-outros","name_pt":"Diversos / Não Classificado","name_es":"Varios / No Clasificado","active":true,"sort_order":1},
{"id":"sub-ovinos-dorper","category_id":"cat-ovinos","name_pt":"Dorper","name_es":"Dorper","active":true,"sort_order":2},
{"id":"sub-ovinos-ile-de-france","category_id":"cat-ovinos","name_pt":"Île de France","name_es":"Ile de France","active":true,"sort_order":5},
{"id":"sub-ovinos-morada-nova","category_id":"cat-ovinos","name_pt":"Morada Nova","name_es":"Morada Nova","active":true,"sort_order":6},
{"id":"sub-ovinos-santa-ines","category_id":"cat-ovinos","name_pt":"Santa Inês","name_es":"Santa Inés","active":true,"sort_order":1},
{"id":"sub-ovinos-srd","category_id":"cat-ovinos","name_pt":"SRD","name_es":"SRD","active":true,"sort_order":7},
{"id":"sub-ovinos-suffolk","category_id":"cat-ovinos","name_pt":"Suffolk","name_es":"Suffolk","active":true,"sort_order":4},
{"id":"sub-ovinos-texel","category_id":"cat-ovinos","name_pt":"Texel","name_es":"Texel","active":true,"sort_order":3},
{"id":"sub-servicos-assistencia-veterinaria","category_id":"cat-servicos","name_pt":"Assistência Veterinária","name_es":"Asistencia Veterinaria","active":true,"sort_order":2},
{"id":"sub-servicos-consultoria-agronomica","category_id":"cat-servicos","name_pt":"Consultoria Agronômica","name_es":"Consultoría Agronómica","active":true,"sort_order":3},
{"id":"sub-servicos-leiloes-e-remates","category_id":"cat-servicos","name_pt":"Leilões e Remates","name_es":"Subastas y Remates","active":true,"sort_order":4},
{"id":"sub-servicos-manutencao-de-maquinas","category_id":"cat-servicos","name_pt":"Manutenção de Máquinas","name_es":"Mantenimiento de Maquinaria","active":true,"sort_order":5},
{"id":"sub-servicos-transporte-de-animais","category_id":"cat-servicos","name_pt":"Transporte de Animais","name_es":"Transporte de Animales","active":true,"sort_order":1},
{"id":"sub-suinos-comercial-hibrido","category_id":"cat-suinos","name_pt":"Comercial/Híbrido","name_es":"Comercial/Híbrido","active":true,"sort_order":5},
{"id":"sub-suinos-duroc","category_id":"cat-suinos","name_pt":"Duroc","name_es":"Duroc","active":true,"sort_order":3},
{"id":"sub-suinos-landrace","category_id":"cat-suinos","name_pt":"Landrace","name_es":"Landrace","active":true,"sort_order":2},
{"id":"sub-suinos-large-white","category_id":"cat-suinos","name_pt":"Large White","name_es":"Large White","active":true,"sort_order":1},
{"id":"sub-suinos-pietrain","category_id":"cat-suinos","name_pt":"Pietrain","name_es":"Pietrain","active":true,"sort_order":4}]');
insert into public.plans select * from json_populate_recordset(null::public.plans, '[{"id":"11111111-1111-1111-1111-111111111111","name":"Grátis","description":"Perfeito para quem está começando a vender ocasionalmente.","price":"0.00","currency":"BRL","interval":"mês","max_ads":3,"max_photos":5,"highlight_count":0,"features":["Suporte por email"],"icon":"🌱","is_active":true,"sort_order":1,"created_at":"2026-07-07 13:46:15.469102+00","updated_at":"2026-07-07 13:46:15.469102+00","has_video":false,"has_banner":false,"promotional_price":null,"name_es":"Gratis","description_es":"Perfecto para quienes están empezando a vender ocasionalmente.","features_es":["Soporte por correo electrónico"],"price_usd":null,"promotional_price_usd":null},
{"id":"22222222-2222-2222-2222-222222222222","name":"Produtor PRO","description":"Para produtores rurais e pequenas empresas que vendem com frequência.","price":"79.00","currency":"BRL","interval":"month","max_ads":15,"max_photos":15,"highlight_count":2,"features":["Vídeo no anúncio","Suporte por email"],"icon":"🚀","is_active":true,"sort_order":2,"created_at":"2026-07-07 13:46:15.469102+00","updated_at":"2026-12-25 22:36:57.050634+00","has_video":true,"has_banner":false,"promotional_price":null,"name_es":"Productor PRO","description_es":"Para productores rurales y pequeñas empresas que venden con frecuencia.","features_es":["Video en el anuncio","Soporte por correo electrónico"],"price_usd":"15","promotional_price_usd":null},
{"id":"33333333-3333-3333-3333-333333333333","name":"Premium","description":"Para grandes produtores e empresas que querem dominar o mercado.","price":"149.00","currency":"BRL","interval":"month","max_ads":99,"max_photos":30,"highlight_count":10,"features":["Vídeo no anúncio","Suporte por email","Banner Premium"],"icon":"👑","is_active":true,"sort_order":3,"created_at":"2026-07-07 13:46:15.469102+00","updated_at":"2026-12-25 22:36:57.050634+00","has_video":true,"has_banner":true,"promotional_price":null,"name_es":"Premium","description_es":"Para grandes productores y empresas que quieren dominar el mercado.","features_es":["Video en el anuncio","Soporte por correo electrónico","Banner Premium"],"price_usd":"29","promotional_price_usd":null}]');
insert into public.institutional_pages select * from json_populate_recordset(null::public.institutional_pages, '[{"id":"ajuda","title":"Central de Ajuda","subtitle":"Como podemos ajudar você hoje?","group_name":"Ajuda & Suporte","icon_name":"help","content":"<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_1\">📢 Publicar Anúncios</h2>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_2\">Como faço para publicar um anúncio?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_5\">Clique em <strong>\"Anunciar\"</strong> no canto superior direito. Se ainda não tiver conta, o sistema solicitará o cadastro (gratuito). Em seguida: escolha a categoria (bovinos, equinos, máquinas, insumos, imóveis rurais etc.), preencha título, descrição, preço e localização, adicione fotos (a quantidade depende do seu plano) e clique em <strong data-i18n=\"inst_tpl_4\">\"Publicar\"</strong>. O anúncio passa por uma análise da nossa equipe antes de aparecer no site.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_6\">A publicação é gratuita? Existe limite de anúncios?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_8\">Sim! A publicação básica é <strong data-i18n=\"inst_tpl_7\">gratuita</strong>. Cada conta pode manter anúncios ativos conforme o plano. Anúncios expirados podem ser renovados diretamente no painel do usuário.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_9\">Quais documentos são obrigatórios ao vender animais?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_11\">Embora o Tauze Class não exija documentação para publicação, a <strong data-i18n=\"inst_tpl_10\">legislação brasileira exige</strong> do vendedor no ato da transação:</p>\r\n      <ul>\r\n        <li data-i18n=\"inst_tpl_html_13\"><strong data-i18n=\"inst_tpl_12\">GTA (Guia de Trânsito Animal)</strong> — obrigatória para movimentação entre municípios/estados (IN MAPA n° 54/2019);</li>\r\n        <li data-i18n=\"inst_tpl_html_15\"><strong data-i18n=\"inst_tpl_14\">Atestado sanitário</strong> emitido por médico-veterinário habilitado;</li>\r\n        <li data-i18n=\"inst_tpl_html_17\"><strong data-i18n=\"inst_tpl_16\">Nota Fiscal</strong> de venda do animal;</li>\r\n        <li data-i18n=\"inst_tpl_html_19\">Para reprodutores: <strong data-i18n=\"inst_tpl_18\">certificado de raça</strong> e registro na associação competente.</li>\r\n      </ul>\r\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_21\">⚠️ A ausência de GTA e nota fiscal é infração legal. Negocie apenas com vendedores que apresentem esses documentos <strong data-i18n=\"inst_tpl_20\">antes</strong> de qualquer pagamento.</div>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_22\">Posso anunciar qualquer tipo de animal ou produto?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_24\">São aceitos anúncios de animais e produtos do setor agropecuário legalmente comercializáveis. São <strong data-i18n=\"inst_tpl_23\">expressamente proibidos</strong>: animais silvestres sem licença IBAMA; produtos de origem ilícita; agrotóxicos, medicamentos veterinários e vacinas proibidos, falsificados ou sem registro. Quem anuncia esses produtos deve estar autorizado a vendê-los e exigir a receita quando a lei pedir. Anúncios em desacordo serão removidos e o usuário poderá ser banido.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_25\">Como edito ou excluo um anúncio já publicado?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_29\">Acesse o <strong data-i18n=\"inst_tpl_26\">Painel do Usuário</strong> (ícone do perfil → \"Meus Anúncios\"). Localize o anúncio e clique em <strong data-i18n=\"inst_tpl_27\">\"Editar\"</strong> ou <strong data-i18n=\"inst_tpl_28\">\"Excluir\"</strong>. Se já vendeu, pause ou exclua o anúncio.</p>\r\n    </div>\r\n  </details>\r\n</div>\r\n\r\n<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_30\">🔒 Segurança, Fraudes e Golpes</h2>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_31\">O Tauze Class garante a segurança das transações?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_35\">Não. O Tauze Class é um <strong data-i18n=\"inst_tpl_32\">mural de classificados digital</strong> — uma ferramenta tecnológica de publicação de anúncios. <strong data-i18n=\"inst_tpl_33\">Não somos parte, intermediários financeiros ou garantes</strong> de nenhuma negociação entre usuários. Toda compra e venda é de <strong data-i18n=\"inst_tpl_34\">risco e responsabilidade exclusiva das partes envolvidas</strong>.</p>\r\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_37\">⚠️ O Tauze Class <strong data-i18n=\"inst_tpl_36\">não oferece escrow, garantia de entrega, seguro de transação nem reembolso</strong> por negociações entre usuários.</div>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_38\">Como me proteger de golpes e estelionatos?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_39\">Boas práticas essenciais antes de qualquer negociação:</p>\r\n      <ul>\r\n        <li data-i18n=\"inst_tpl_html_41\">✅ <strong data-i18n=\"inst_tpl_40\">Nunca pague antecipado</strong> sem ver o animal/produto pessoalmente;</li>\r\n        <li data-i18n=\"inst_tpl_html_43\">✅ Exija <strong data-i18n=\"inst_tpl_42\">GTA, nota fiscal e documento do vendedor</strong> antes de qualquer transferência;</li>\r\n        <li data-i18n=\"inst_tpl_html_45\">✅ Prefira negociar em <strong data-i18n=\"inst_tpl_44\">local público e seguro</strong> ou solicite visita à propriedade;</li>\r\n        <li data-i18n=\"inst_tpl_html_47\">✅ Desconfie de preços <strong data-i18n=\"inst_tpl_46\">muito abaixo do mercado</strong> — principal sinal de golpe;</li>\r\n        <li data-i18n=\"inst_tpl_html_49\">✅ Confirme a identidade do vendedor por <strong data-i18n=\"inst_tpl_48\">videochamada</strong> antes de qualquer acordo;</li>\r\n        <li data-i18n=\"inst_tpl_50\">✅ Pesquise o telefone do anunciante no Google — golpistas costumam deixar rastros online.</li>\r\n      </ul>\r\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_52\">⚠️ Desconfie de qualquer pedido de <strong data-i18n=\"inst_tpl_51\">Pix antecipado, depósito ou TED</strong> sem conferência presencial do produto.</div>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_53\">Fui vítima de golpe. O que devo fazer?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_55\">Lamentamos o ocorrido. Siga estes passos <strong data-i18n=\"inst_tpl_54\">imediatamente</strong>:</p>\r\n      <ul>\r\n        <li data-i18n=\"inst_tpl_html_57\">1️⃣ <strong data-i18n=\"inst_tpl_56\">Registre Boletim de Ocorrência</strong> na Delegacia de Crimes Virtuais ou Delegacia Eletrônica do seu estado;</li>\r\n        <li data-i18n=\"inst_tpl_html_59\">2️⃣ <strong data-i18n=\"inst_tpl_58\">Bloqueie o Pix</strong> junto ao seu banco e informe a fraude (o banco pode acionar o Mecanismo Especial de Devolução — MED do BACEN);</li>\r\n        <li data-i18n=\"inst_tpl_html_62\">3️⃣ <strong data-i18n=\"inst_tpl_60\">Denuncie o anúncio</strong> em <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_61\">seguranca@tauzeclass.com.br</a> com evidências para remoção imediata;</li>\r\n        <li data-i18n=\"inst_tpl_html_64\">4️⃣ Guarde <strong data-i18n=\"inst_tpl_63\">todas as conversas, prints e comprovantes</strong> para a investigação policial.</li>\r\n      </ul>\r\n      <div class=\"faq-alert faq-alert-info\" data-i18n=\"inst_tpl_html_66\">ℹ️ O Tauze Class colaborará com investigações policiais <strong data-i18n=\"inst_tpl_65\">exclusivamente mediante ordem judicial</strong>, preservando registros conforme o Marco Civil da Internet (Lei n° 12.965/2014).</div>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_67\">O vendedor sumiu após o pagamento. O Tauze Class pode me reembolsar?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_69\"><strong data-i18n=\"inst_tpl_68\">Não.</strong> O Tauze Class não é parte da negociação, não processa valores financeiros entre usuários e não possui qualquer responsabilidade legal de reembolso. Providências que podem ajudar:</p>\r\n      <ul>\r\n        <li data-i18n=\"inst_tpl_70\">Acione seu banco para tentativa de estorno (especialmente em Pix recentes — até 80 min);</li>\r\n        <li data-i18n=\"inst_tpl_71\">Registre B.O. e acione o Ministério Público;</li>\r\n        <li data-i18n=\"inst_tpl_72\">Consulte um advogado para ação de reparação de danos contra o vendedor identificável.</li>\r\n      </ul>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_73\">Um anúncio parece falso. Como reporto?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p>Clique em \"Denunciar\" na página do anúncio ou envie e-mail para <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_74\">seguranca@tauzeclass.com.br</a> com o link do anúncio, a descrição do problema e prints como evidência. Nossa equipe analisa em até 5 dias úteis e pode remover o anúncio imediatamente em casos flagrantes.</p>\r\n    </div>\r\n  </details>\r\n</div>\r\n\r\n<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_76\">👤 Conta e Acesso</h2>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_77\">Como crio minha conta?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_81\">Clique em <strong data-i18n=\"inst_tpl_78\">\"Entrar\"</strong> no menu superior e selecione <strong data-i18n=\"inst_tpl_79\">\"Criar conta\"</strong>. Preencha nome, e-mail e senha. Se pedirmos a confirmação do e-mail, use o link que enviamos (verifique o spam). O cadastro é <strong data-i18n=\"inst_tpl_80\">gratuito</strong>.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_82\">Esqueci minha senha. Como recupero o acesso?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_85\">Na tela de login, clique em <strong data-i18n=\"inst_tpl_83\">\"Esqueci minha senha\"</strong>, informe seu e-mail e aguarde o link de redefinição (verifique o spam). O link expira em <strong data-i18n=\"inst_tpl_84\">60 minutos</strong> por segurança.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_86\">Minha conta foi suspensa. O que acontece com meus anúncios?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_88\">Contas suspensas têm todos os anúncios removidos automaticamente da listagem pública. A suspensão pode ocorrer por violação dos Termos de Uso, publicação de conteúdo proibido ou determinação judicial. Para solicitar revisão: <a href=\"mailto:contato@tauzeclass.com.br\" data-i18n=\"inst_tpl_87\">contato@tauzeclass.com.br</a>.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_89\">Como excluo minha conta e meus dados (LGPD)?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_93\">Envie solicitação para <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_90\">privacidade@tauzeclass.com.br</a> com o assunto <em data-i18n=\"inst_tpl_91\">\"Exclusão de Conta\"</em>. Respondemos em até <strong>15 dias</strong>. Confirmado o pedido, seus dados são excluídos ou anonimizados em até <strong>90 dias</strong>, salvo os que a lei manda guardar.</p>\r\n    </div>\r\n  </details>\r\n</div>\r\n\r\n<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_94\">🔍 Anúncios e Buscas</h2>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_95\">Por que meu anúncio não aparece nas buscas?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_96\">Possíveis motivos: anúncio em análise pela nossa equipe; anúncio expirado (renove no painel); filtro de localização ativo na busca; anúncio sinalizado pela moderação (verifique seu e-mail).</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_97\">Como entro em contato com um anunciante?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_100\">Entre na sua conta e envie uma <strong>mensagem pela página do anúncio</strong>. Quando o anunciante informa o WhatsApp, o botão também aparece ali. O contato é feito <strong data-i18n=\"inst_tpl_99\">diretamente entre comprador e vendedor</strong>, sem intermediação do Tauze Class. Confirme sempre a identidade do vendedor antes de negociar.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_101\">O preço no anúncio é negociável?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_102\">Isso é definido exclusivamente pelo anunciante. O Tauze Class não interfere nas condições de negociação. Entre em contato diretamente com o vendedor para verificar a possibilidade de negociação.</p>\r\n    </div>\r\n  </details>\r\n</div>\r\n\r\n<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_103\">🛡️ Privacidade e LGPD</h2>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_104\">O Tauze Class vende meus dados para terceiros?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_108\"><strong data-i18n=\"inst_tpl_105\">Não.</strong> O Tauze Class não vende, aluga, cede ou comercializa dados pessoais. Só compartilhamos dados com os serviços que fazem o site funcionar, com a leiloeira quando o seu lance é o maior de um lote e, mediante <strong>ordem judicial</strong>, com autoridades públicas. Veja a <a href=\"?page=privacidade\" data-i18n=\"inst_tpl_107\">Política de Privacidade</a> completa.</p>\r\n    </div>\r\n  </details>\r\n  <details class=\"faq-item\">\r\n    <summary data-i18n=\"inst_tpl_109\">Posso solicitar a exclusão dos meus dados pessoais?</summary>\r\n    <div class=\"faq-answer\">\r\n      <p data-i18n=\"inst_tpl_html_112\">Sim. Nos termos da <strong data-i18n=\"inst_tpl_110\">LGPD (Art. 18)</strong>, você pode solicitar exclusão, portabilidade ou correção dos seus dados a qualquer momento. Envie para <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_111\">privacidade@tauzeclass.com.br</a>. Respondemos em até 15 dias; a exclusão termina em até 90 dias.</p>\r\n    </div>\r\n  </details>\r\n</div>\r\n\r\n<div class=\"faq-section\">\r\n  <h2 data-i18n=\"inst_tpl_113\">📞 Ainda precisa de ajuda?</h2>\r\n  <p style=\"color:var(--clr-text-muted,#374151);font-size:.95rem\" data-i18n=\"inst_tpl_114\">Não encontrou o que procurava? Fale com nossa equipe:</p>\r\n  <div style=\"display:grid;gap:.75rem;margin-top:1rem\">\r\n    <a href=\"?page=contato\" style=\"display:flex;align-items:center;gap:.75rem;padding:1rem 1.25rem;border:1px solid var(--clr-border,#e5e7eb);border-radius:10px;text-decoration:none;color:var(--clr-text,#111)\">\r\n      <span style=\"font-size:1.5rem\" data-i18n=\"inst_tpl_115\">📧</span>\r\n      <div><strong data-i18n=\"inst_tpl_116\">Fale Conosco</strong><br><span style=\"font-size:.85rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_117\">contato@tauzeclass.com.br — Seg–Sex, 08h–18h</span></div>\r\n    </a>\r\n    <a href=\"?page=denuncia\" style=\"display:flex;align-items:center;gap:.75rem;padding:1rem 1.25rem;border:1px solid var(--clr-border,#e5e7eb);border-radius:10px;text-decoration:none;color:var(--clr-text,#111)\">\r\n      <span style=\"font-size:1.5rem\" data-i18n=\"inst_tpl_118\">🚨</span>\r\n      <div><strong data-i18n=\"inst_tpl_119\">Denunciar Anúncio</strong><br><span style=\"font-size:.85rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_120\">seguranca@tauzeclass.com.br — Análise em até 5 dias úteis</span></div>\r\n    </a>\r\n  </div>\r\n</div>","order_idx":1,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-28 10:24:26.795846+00","title_es":"Centro de Ayuda","subtitle_es":"¿Cómo podemos ayudarte hoy?","content_es":"<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_1\">📢 Publicar Anuncios</h2>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_2\">¿Cómo hago para publicar un anuncio?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_5\">Hacé clic en <strong>\"Anunciar\"</strong> en la esquina superior derecha. Si todavía no tenés cuenta, el sistema te pedirá que te registres (gratis). Luego: elegí la categoría (bovinos, equinos, maquinaria, insumos, inmuebles rurales, etc.), completá título, descripción, precio y ubicación, agregá fotos (la cantidad depende de tu plan) y hacé clic en <strong data-i18n=\"inst_tpl_4\">\"Publicar\"</strong>. El anuncio pasa por una revisión de nuestro equipo antes de aparecer en el sitio.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_6\">¿La publicación es gratuita? ¿Existe un límite de anuncios?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_8\">¡Sí! La publicación básica es <strong data-i18n=\"inst_tpl_7\">gratuita</strong>. Cada cuenta puede mantener anuncios activos según el plan. Los anuncios vencidos pueden renovarse directamente en el panel del usuario.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_9\">¿Qué documentos son obligatorios al vender animales?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_11\">Aunque Tauze Class no exige documentación para la publicación, la <strong data-i18n=\"inst_tpl_10\">legislación brasileña exige</strong> del vendedor en el momento de la transacción:</p>\n      <ul>\n        <li data-i18n=\"inst_tpl_html_13\"><strong data-i18n=\"inst_tpl_12\">GTA (Guía de Tránsito Animal)</strong> — obligatoria para el traslado entre municipios/estados (IN MAPA n.º 54/2019);</li>\n        <li data-i18n=\"inst_tpl_html_15\"><strong data-i18n=\"inst_tpl_14\">Certificado sanitario</strong> emitido por un médico veterinario habilitado;</li>\n        <li data-i18n=\"inst_tpl_html_17\"><strong data-i18n=\"inst_tpl_16\">Nota Fiscal</strong> de venta del animal;</li>\n        <li data-i18n=\"inst_tpl_html_19\">Para reproductores: <strong data-i18n=\"inst_tpl_18\">certificado de raza</strong> y registro en la asociación competente.</li>\n      </ul>\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_21\">⚠️ La ausencia de GTA y Nota Fiscal constituye una infracción legal. Negociá solo con vendedores que presenten esos documentos <strong data-i18n=\"inst_tpl_20\">antes</strong> de cualquier pago.</div>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_22\">¿Puedo anunciar cualquier tipo de animal o producto?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_24\">Se aceptan anuncios de animales y productos del sector agropecuario legalmente comercializables. Están <strong data-i18n=\"inst_tpl_23\">expresamente prohibidos</strong>: animales silvestres sin licencia del IBAMA; productos de origen ilícito; agroquímicos, medicamentos veterinarios y vacunas prohibidos, falsificados o sin registro. Quien anuncia estos productos debe estar autorizado a venderlos y exigir la receta cuando la ley lo pida. Los anuncios que no cumplan serán eliminados y el usuario podrá ser baneado.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_25\">¿Cómo edito o elimino un anuncio ya publicado?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_29\">Ingresá al <strong data-i18n=\"inst_tpl_26\">Panel del Usuario</strong> (ícono del perfil → \"Mis Anuncios\"). Ubicá el anuncio y hacé clic en <strong data-i18n=\"inst_tpl_27\">\"Editar\"</strong> o <strong data-i18n=\"inst_tpl_28\">\"Eliminar\"</strong>. Si ya vendiste, pausá o eliminá el anuncio.</p>\n    </div>\n  </details>\n</div>\n\n<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_30\">🔒 Seguridad, Fraudes y Estafas</h2>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_31\">¿Tauze Class garantiza la seguridad de las transacciones?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_35\">No. Tauze Class es un <strong data-i18n=\"inst_tpl_32\">mural de clasificados digital</strong> — una herramienta tecnológica de publicación de anuncios. <strong data-i18n=\"inst_tpl_33\">No somos parte, intermediarios financieros ni garantes</strong> de ninguna negociación entre usuarios. Toda compra y venta es de <strong data-i18n=\"inst_tpl_34\">riesgo y responsabilidad exclusiva de las partes involucradas</strong>.</p>\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_37\">⚠️ Tauze Class <strong data-i18n=\"inst_tpl_36\">no ofrece escrow, garantía de entrega, seguro de transacción ni reembolso</strong> por negociaciones entre usuarios.</div>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_38\">¿Cómo protegerme de estafas y fraudes?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_39\">Buenas prácticas esenciales antes de cualquier negociación:</p>\n      <ul>\n        <li data-i18n=\"inst_tpl_html_41\">✅ <strong data-i18n=\"inst_tpl_40\">Nunca pagues por adelantado</strong> sin ver el animal/producto en persona;</li>\n        <li data-i18n=\"inst_tpl_html_43\">✅ Exigí <strong data-i18n=\"inst_tpl_42\">GTA, Nota Fiscal y documento del vendedor</strong> antes de cualquier transferencia;</li>\n        <li data-i18n=\"inst_tpl_html_45\">✅ Preferí negociar en <strong data-i18n=\"inst_tpl_44\">un lugar público y seguro</strong> o solicitá una visita a la propiedad;</li>\n        <li data-i18n=\"inst_tpl_html_47\">✅ Desconfiá de precios <strong data-i18n=\"inst_tpl_46\">muy por debajo del mercado</strong> — la principal señal de estafa;</li>\n        <li data-i18n=\"inst_tpl_html_49\">✅ Confirmá la identidad del vendedor por <strong data-i18n=\"inst_tpl_48\">videollamada</strong> antes de cualquier acuerdo;</li>\n        <li data-i18n=\"inst_tpl_50\">✅ Buscá el teléfono del anunciante en Google — los estafadores suelen dejar rastros en línea.</li>\n      </ul>\n      <div class=\"faq-alert faq-alert-warn\" data-i18n=\"inst_tpl_html_52\">⚠️ Desconfiá de cualquier pedido de <strong data-i18n=\"inst_tpl_51\">Pix anticipado, depósito o TED</strong> sin verificación presencial del producto.</div>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_53\">Fui víctima de una estafa. ¿Qué debo hacer?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_55\">Lamentamos lo ocurrido. Seguí estos pasos <strong data-i18n=\"inst_tpl_54\">de inmediato</strong>:</p>\n      <ul>\n        <li data-i18n=\"inst_tpl_html_57\">1️⃣ <strong data-i18n=\"inst_tpl_56\">Registrá un Boletim de Ocorrência</strong> (denuncia policial) en la Delegacia de Crimes Virtuais o Delegacia Eletrônica de tu estado;</li>\n        <li data-i18n=\"inst_tpl_html_59\">2️⃣ <strong data-i18n=\"inst_tpl_58\">Bloqueá el Pix</strong> con tu banco e informá el fraude (el banco puede activar el Mecanismo Especial de Devolución — MED del Banco Central de Brasil, BACEN);</li>\n        <li data-i18n=\"inst_tpl_html_62\">3️⃣ <strong data-i18n=\"inst_tpl_60\">Denunciá el anuncio</strong> a <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_61\">seguranca@tauzeclass.com.br</a> con evidencias para su remoción inmediata;</li>\n        <li data-i18n=\"inst_tpl_html_64\">4️⃣ Guardá <strong data-i18n=\"inst_tpl_63\">todas las conversaciones, capturas de pantalla y comprobantes</strong> para la investigación policial.</li>\n      </ul>\n      <div class=\"faq-alert faq-alert-info\" data-i18n=\"inst_tpl_html_66\">ℹ️ Tauze Class colaborará con investigaciones policiales <strong data-i18n=\"inst_tpl_65\">exclusivamente mediante orden judicial</strong>, preservando los registros conforme al Marco Civil de Internet (Ley n.º 12.965/2014).</div>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_67\">El vendedor desapareció después del pago. ¿Tauze Class puede reembolsarme?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_69\"><strong data-i18n=\"inst_tpl_68\">No.</strong> Tauze Class no es parte de la negociación, no procesa valores financieros entre usuarios y no tiene ninguna responsabilidad legal de reembolso. Medidas que pueden ayudar:</p>\n      <ul>\n        <li data-i18n=\"inst_tpl_70\">Comunicate con tu banco para intentar la devolución (especialmente en Pix recientes — hasta 80 min);</li>\n        <li data-i18n=\"inst_tpl_71\">Registrá un B.O. y acudí al Ministerio Público;</li>\n        <li data-i18n=\"inst_tpl_72\">Consultá a un abogado para una acción de reparación de daños contra el vendedor identificable.</li>\n      </ul>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_73\">Un anuncio parece falso. ¿Cómo lo reporto?</summary>\n    <div class=\"faq-answer\">\n      <p>Hacé clic en \"Denunciar\" en la página del anuncio o enviá un correo a <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_74\">seguranca@tauzeclass.com.br</a> con el enlace del anuncio, la descripción del problema y capturas de pantalla como evidencia. Nuestro equipo lo analiza en hasta 5 días hábiles y puede remover el anuncio de inmediato en casos flagrantes.</p>\n    </div>\n  </details>\n</div>\n\n<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_76\">👤 Cuenta y Acceso</h2>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_77\">¿Cómo creo mi cuenta?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_81\">Hacé clic en <strong data-i18n=\"inst_tpl_78\">\"Ingresar\"</strong> en el menú superior y seleccioná <strong data-i18n=\"inst_tpl_79\">\"Crear cuenta\"</strong>. Completá nombre, correo electrónico y contraseña. Si te pedimos confirmar el correo, usá el enlace que te enviamos (revisá el spam). El registro es <strong data-i18n=\"inst_tpl_80\">gratuito</strong>.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_82\">Olvidé mi contraseña. ¿Cómo recupero el acceso?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_85\">En la pantalla de inicio de sesión, hacé clic en <strong data-i18n=\"inst_tpl_83\">\"Olvidé mi contraseña\"</strong>, indicá tu correo electrónico y esperá el enlace de restablecimiento (revisá el spam). El enlace vence en <strong data-i18n=\"inst_tpl_84\">60 minutos</strong> por seguridad.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_86\">Mi cuenta fue suspendida. ¿Qué pasa con mis anuncios?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_88\">Las cuentas suspendidas tienen todos sus anuncios eliminados automáticamente del listado público. La suspensión puede producirse por violación de los Términos de Uso, publicación de contenido prohibido o determinación judicial. Para solicitar una revisión: <a href=\"mailto:contato@tauzeclass.com.br\" data-i18n=\"inst_tpl_87\">contato@tauzeclass.com.br</a>.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_89\">¿Cómo elimino mi cuenta y mis datos (LGPD)?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_93\">Enviá tu solicitud a <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_90\">privacidade@tauzeclass.com.br</a> con el asunto <em data-i18n=\"inst_tpl_91\">\"Exclusión de Cuenta\"</em>. Respondemos en hasta <strong>15 días</strong>. Confirmado el pedido, tus datos se eliminan o anonimizan en hasta <strong>90 días</strong>, salvo los que la ley manda conservar.</p>\n    </div>\n  </details>\n</div>\n\n<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_94\">🔍 Anuncios y Búsquedas</h2>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_95\">¿Por qué mi anuncio no aparece en las búsquedas?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_96\">Posibles motivos: anuncio en análisis por nuestro equipo; anuncio vencido (renoválo en el panel); filtro de ubicación activo en la búsqueda; anuncio señalado por la moderación (revisá tu correo).</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_97\">¿Cómo me pongo en contacto con un anunciante?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_100\">Ingresá a tu cuenta y enviá un <strong>mensaje desde la página del anuncio</strong>. Cuando el anunciante informa su WhatsApp, el botón también aparece ahí. El contacto se realiza <strong data-i18n=\"inst_tpl_99\">directamente entre comprador y vendedor</strong>, sin intermediación de Tauze Class. Confirmá siempre la identidad del vendedor antes de negociar.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_101\">¿El precio del anuncio es negociable?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_102\">Eso lo define exclusivamente el anunciante. Tauze Class no interviene en las condiciones de negociación. Contactá directamente al vendedor para verificar la posibilidad de negociar.</p>\n    </div>\n  </details>\n</div>\n\n<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_103\">🛡️ Privacidad y LGPD</h2>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_104\">¿Tauze Class vende mis datos a terceros?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_108\"><strong data-i18n=\"inst_tpl_105\">No.</strong> Tauze Class no vende, alquila, cede ni comercializa datos personales. Solo compartimos datos con los servicios que hacen funcionar el sitio, con la casa de remates cuando tu puja es la más alta de un lote y, mediante <strong>orden judicial</strong>, con autoridades públicas. Consultá la <a href=\"?page=privacidade\" data-i18n=\"inst_tpl_107\">Política de Privacidad</a> completa.</p>\n    </div>\n  </details>\n  <details class=\"faq-item\">\n    <summary data-i18n=\"inst_tpl_109\">¿Puedo solicitar la eliminación de mis datos personales?</summary>\n    <div class=\"faq-answer\">\n      <p data-i18n=\"inst_tpl_html_112\">Sí. En los términos de la <strong data-i18n=\"inst_tpl_110\">LGPD (Art. 18)</strong>, podés solicitar la eliminación, portabilidad o corrección de tus datos en cualquier momento. Enviá tu solicitud a <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_111\">privacidade@tauzeclass.com.br</a>. Respondemos en hasta 15 días; la eliminación termina en hasta 90 días.</p>\n    </div>\n  </details>\n</div>\n\n<div class=\"faq-section\">\n  <h2 data-i18n=\"inst_tpl_113\">📞 ¿Todavía necesitás ayuda?</h2>\n  <p style=\"color:var(--clr-text-muted,#374151);font-size:.95rem\" data-i18n=\"inst_tpl_114\">¿No encontraste lo que buscabas? Hablá con nuestro equipo:</p>\n  <div style=\"display:grid;gap:.75rem;margin-top:1rem\">\n    <a href=\"?page=contato\" style=\"display:flex;align-items:center;gap:.75rem;padding:1rem 1.25rem;border:1px solid var(--clr-border,#e5e7eb);border-radius:10px;text-decoration:none;color:var(--clr-text,#111)\">\n      <span style=\"font-size:1.5rem\" data-i18n=\"inst_tpl_115\">📧</span>\n      <div><strong data-i18n=\"inst_tpl_116\">Contáctenos</strong><br><span style=\"font-size:.85rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_117\">contato@tauzeclass.com.br — Lun–Vie, 08h–18h</span></div>\n    </a>\n    <a href=\"?page=denuncia\" style=\"display:flex;align-items:center;gap:.75rem;padding:1rem 1.25rem;border:1px solid var(--clr-border,#e5e7eb);border-radius:10px;text-decoration:none;color:var(--clr-text,#111)\">\n      <span style=\"font-size:1.5rem\" data-i18n=\"inst_tpl_118\">🚨</span>\n      <div><strong data-i18n=\"inst_tpl_119\">Denunciar Anuncio</strong><br><span style=\"font-size:.85rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_120\">seguranca@tauzeclass.com.br — Análisis en hasta 5 días hábiles</span></div>\n    </a>\n  </div>\n</div>","group_name_es":"Ayuda y Soporte"},
{"id":"api","title":"API para Parceiros","subtitle":"API REST para parceiros tecnológicos do agronegócio.","group_name":"A Empresa","icon_name":"code","content":"<div style=\"text-align:center;padding:2rem 0 1rem\">\n      <div style=\"display:inline-flex;align-items:center;gap:.5rem;background:linear-gradient(135deg,rgba(22,163,74,.1),rgba(22,163,74,.03));border:1px solid rgba(22,163,74,.2);border-radius:99px;padding:.4rem 1.25rem;margin-bottom:1.5rem\">\n        <span style=\"font-size:.75rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#15803d\">🔌 Disponível para Parceiros Aprovados</span>\n      </div>\n      <h2 style=\"font-size:1.75rem;font-weight:800;margin:.5rem 0;color:var(--clr-heading,#111)\">API REST para Parceiros</h2>\n      <p style=\"font-size:1.05rem;color:var(--clr-text-muted,#6b7280);max-width:600px;margin:0 auto 2rem;line-height:1.7\">Nossa API REST já está no ar: parceiros aprovados publicam, consultam e sincronizam anúncios diretamente pelos próprios sistemas. O acesso é concedido caso a caso, mediante avaliação da nossa equipe técnica.</p>\n    </div>\n\n    <h2>O que já é possível com a API</h2>\n    <div class=\"inst-grid-2x2\" style=\"margin:1.5rem 0\">\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">🔨</span>\n        <h3>Leiloeiras e Leilões</h3>\n        <p>Sincronize lotes disponíveis automaticamente como anúncios. Ideal para casas de leilão que desejam ampliar o alcance dos animais ofertados.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">🌾</span>\n        <h3>ERPs Rurais</h3>\n        <p>Publique e gerencie estoque de animais e insumos direto do seu sistema de gestão rural, sem acesso manual à plataforma.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">💰</span>\n        <h3>Fintechs Agro</h3>\n        <p>Consulte anúncios para precificação de garantias e avaliação de ativos agropecuários em tempo real.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">📊</span>\n        <h3>Marketplaces</h3>\n        <p>Exiba anúncios do Tauze Class na sua plataforma via feed autorizado, com dados atualizados automaticamente.</p>\n      </div>\n    </div>\n\n    <h2>Endpoints Disponíveis</h2>\n    <p style=\"color:var(--clr-text-muted,#6b7280);margin-bottom:1rem\">Documentação técnica completa (parâmetros, permissões e exemplos de resposta) é compartilhada diretamente com parceiros aprovados.</p>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/ads — Lista anúncios ativos, com filtros e paginação</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/ads/{id} — Detalhes completos de um anúncio ativo</div>\n    <div class=\"api-endpoint\"><span class=\"api-method post\">POST</span> /api/v1/ads — Publica um novo anúncio via API</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/categories — Lista todas as categorias ativas</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/users — Lista perfis públicos de usuários</div>\n\n    <h2>Como Solicitar Acesso</h2>\n    <div class=\"api-steps\">\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Entre em contato</h4>\n          <p>Envie um e-mail para dev@tauzeclass.com.br contando seu caso de uso e o volume estimado de chamadas.</p>\n        </div>\n      </div>\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Avaliação e liberação</h4>\n          <p>Nossa equipe analisa o pedido e libera uma chave de API com as permissões adequadas ao seu caso — leitura de anúncios, categorias e usuários e/ou publicação de anúncios.</p>\n        </div>\n      </div>\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Integre com segurança</h4>\n          <p>Autentique com o header X-API-Key (ou Authorization: Bearer) — cada chamada já sai com limite de requisições e log automático.</p>\n        </div>\n      </div>\n    </div>\n\n    <div style=\"background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:12px;padding:1.25rem;margin-top:1.25rem;font-size:.875rem;display:flex;align-items:center;gap:.75rem\">\n      <span style=\"font-size:1.5rem\">📧</span>\n      <div>\n        <strong>Contato técnico:</strong> <a href=\"mailto:dev@tauzeclass.com.br\" style=\"color:var(--clr-primary,#16a34a);font-weight:600\">dev@tauzeclass.com.br</a><br>\n        <span style=\"color:var(--clr-text-muted,#9ca3af)\">Para dúvidas sobre integração ou para solicitar sua chave de API.</span>\n      </div>\n    </div>\n","order_idx":4,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-09-01 23:35:15.776+00","title_es":"API para Socios","subtitle_es":"API REST para socios tecnológicos del agronegocio.","content_es":"<div style=\"text-align:center;padding:2rem 0 1rem\">\n      <div style=\"display:inline-flex;align-items:center;gap:.5rem;background:linear-gradient(135deg,rgba(22,163,74,.1),rgba(22,163,74,.03));border:1px solid rgba(22,163,74,.2);border-radius:99px;padding:.4rem 1.25rem;margin-bottom:1.5rem\">\n        <span style=\"font-size:.75rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#15803d\">🔌 Disponible para Socios Aprobados</span>\n      </div>\n      <h2 style=\"font-size:1.75rem;font-weight:800;margin:.5rem 0;color:var(--clr-heading,#111)\">API REST para Socios</h2>\n      <p style=\"font-size:1.05rem;color:var(--clr-text-muted,#6b7280);max-width:600px;margin:0 auto 2rem;line-height:1.7\">Nuestra API REST ya está en funcionamiento: socios aprobados publican, consultan y sincronizan anuncios directamente desde sus propios sistemas. El acceso se otorga caso por caso, según evaluación de nuestro equipo técnico.</p>\n    </div>\n\n    <h2>Qué ya es posible con la API</h2>\n    <div class=\"inst-grid-2x2\" style=\"margin:1.5rem 0\">\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">🔨</span>\n        <h3>Rematadoras y Remates</h3>\n        <p>Sincronizá los lotes disponibles automáticamente como anuncios. Ideal para casas de remate que desean ampliar el alcance de los animales ofertados.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">🌾</span>\n        <h3>ERPs Rurales</h3>\n        <p>Publicá y gestioná el stock de animales e insumos directamente desde tu sistema de gestión rural, sin acceso manual a la plataforma.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">💰</span>\n        <h3>Fintechs Agro</h3>\n        <p>Consultá anuncios para la valuación de garantías y evaluación de activos agropecuarios en tiempo real.</p>\n      </div>\n      <div class=\"inst-card inst-card-accent\">\n        <span class=\"card-icon\">📊</span>\n        <h3>Marketplaces</h3>\n        <p>Mostrá anuncios de Tauze Class en tu plataforma mediante un feed autorizado, con datos actualizados automáticamente.</p>\n      </div>\n    </div>\n\n    <h2>Endpoints Disponibles</h2>\n    <p style=\"color:var(--clr-text-muted,#6b7280);margin-bottom:1rem\">La documentación técnica completa (parámetros, permisos y ejemplos de respuesta) se comparte directamente con los socios aprobados.</p>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/ads — Listado de anuncios activos, con filtros y paginación</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/ads/{id} — Detalle completo de un anuncio activo</div>\n    <div class=\"api-endpoint\"><span class=\"api-method post\">POST</span> /api/v1/ads — Publica un nuevo anuncio vía API</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/categories — Lista todas las categorías activas</div>\n    <div class=\"api-endpoint\"><span class=\"api-method get\">GET</span> /api/v1/users — Lista perfiles públicos de usuarios</div>\n\n    <h2>Cómo Solicitar Acceso</h2>\n    <div class=\"api-steps\">\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Contactanos</h4>\n          <p>Enviá un correo a dev@tauzeclass.com.br contando tu caso de uso y el volumen estimado de llamadas.</p>\n        </div>\n      </div>\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Evaluación y liberación</h4>\n          <p>Nuestro equipo analiza el pedido y libera una clave de API con los permisos adecuados a tu caso — lectura de anuncios, categorías y usuarios y/o publicación de anuncios.</p>\n        </div>\n      </div>\n      <div class=\"api-step\">\n        <div class=\"api-step-body\">\n          <h4>Integrá con seguridad</h4>\n          <p>Autenticá con el header X-API-Key (o Authorization: Bearer) — cada llamada ya sale con límite de solicitudes y registro automático.</p>\n        </div>\n      </div>\n    </div>\n\n    <div style=\"background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:12px;padding:1.25rem;margin-top:1.25rem;font-size:.875rem;display:flex;align-items:center;gap:.75rem\">\n      <span style=\"font-size:1.5rem\">📧</span>\n      <div>\n        <strong>Contacto técnico:</strong> <a href=\"mailto:dev@tauzeclass.com.br\" style=\"color:var(--clr-primary,#16a34a);font-weight:600\">dev@tauzeclass.com.br</a><br>\n        <span style=\"color:var(--clr-text-muted,#9ca3af)\">Para dudas sobre integración o para solicitar tu clave de API.</span>\n      </div>\n    </div>\n","group_name_es":"La Empresa"},
{"id":"contato","title":"Fale Conosco","subtitle":"Estamos sempre prontos para lhe atender.","group_name":"Ajuda & Suporte","icon_name":"mail","content":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151);margin-bottom:1.5rem\" data-i18n=\"inst_tpl_121\">Nossa equipe de especialistas em agronegócio digital está pronta para ajudar você. Escolha o canal mais adequado para a sua necessidade:</p>\r\n\r\n<div class=\"inst-grid-2x2\">\r\n  <div class=\"inst-card\">\r\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_122\">📧</span>\r\n    <h3 data-i18n=\"inst_tpl_123\">Atendimento Geral</h3>\r\n    <p data-i18n=\"inst_tpl_124\">Dúvidas sobre anúncios, conta e plataforma</p>\r\n    <a href=\"mailto:contato@tauzeclass.com.br\" data-i18n=\"inst_tpl_125\">contato@tauzeclass.com.br</a>\r\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_126\">Seg–Sex, 08h–18h (horário de Brasília)</p>\r\n  </div>\r\n  <div class=\"inst-card\">\r\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_127\">🔒</span>\r\n    <h3 data-i18n=\"inst_tpl_128\">Segurança e Denúncias</h3>\r\n    <p data-i18n=\"inst_tpl_129\">Anúncios suspeitos, fraudes e irregularidades</p>\r\n    <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_130\">seguranca@tauzeclass.com.br</a>\r\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_131\">Análise em até 5 dias úteis</p>\r\n  </div>\r\n  <div class=\"inst-card\">\r\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_132\">🛡️</span>\r\n    <h3 data-i18n=\"inst_tpl_133\">Privacidade e LGPD</h3>\r\n    <p data-i18n=\"inst_tpl_134\">Solicitações de dados, exclusão de conta</p>\r\n    <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_135\">privacidade@tauzeclass.com.br</a>\r\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_136\">Resposta em até 15 dias</p>\r\n  </div>\r\n  <div class=\"inst-card\">\r\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_137\">🤝</span>\r\n    <h3 data-i18n=\"inst_tpl_138\">Parcerias Comerciais</h3>\r\n    <p data-i18n=\"inst_tpl_139\">Anúncios premium, integrações e API</p>\r\n    <a href=\"mailto:dev@tauzeclass.com.br\" data-i18n=\"inst_tpl_140\">dev@tauzeclass.com.br</a>\r\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_141\">Seg–Sex, 08h–18h</p>\r\n  </div>\r\n</div>\r\n\r\n","order_idx":2,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-26 22:04:44.105929+00","title_es":"Contáctenos","subtitle_es":"Estamos siempre listos para atenderlo.","content_es":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151);margin-bottom:1.5rem\" data-i18n=\"inst_tpl_121\">Nuestro equipo de especialistas en agronegocio digital está listo para ayudarte. Elegí el canal más adecuado para tu necesidad:</p>\n\n<div class=\"inst-grid-2x2\">\n  <div class=\"inst-card\">\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_122\">📧</span>\n    <h3 data-i18n=\"inst_tpl_123\">Atención General</h3>\n    <p data-i18n=\"inst_tpl_124\">Dudas sobre anuncios, cuenta y plataforma</p>\n    <a href=\"mailto:contato@tauzeclass.com.br\" data-i18n=\"inst_tpl_125\">contato@tauzeclass.com.br</a>\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_126\">Lun–Vie, 08h–18h (horario de Brasilia)</p>\n  </div>\n  <div class=\"inst-card\">\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_127\">🔒</span>\n    <h3 data-i18n=\"inst_tpl_128\">Seguridad y Denuncias</h3>\n    <p data-i18n=\"inst_tpl_129\">Anuncios sospechosos, fraudes e irregularidades</p>\n    <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_130\">seguranca@tauzeclass.com.br</a>\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_131\">Análisis en hasta 5 días hábiles</p>\n  </div>\n  <div class=\"inst-card\">\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_132\">🛡️</span>\n    <h3 data-i18n=\"inst_tpl_133\">Privacidad y LGPD</h3>\n    <p data-i18n=\"inst_tpl_134\">Solicitudes de datos, eliminación de cuenta</p>\n    <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_135\">privacidade@tauzeclass.com.br</a>\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_136\">Respuesta en hasta 15 días</p>\n  </div>\n  <div class=\"inst-card\">\n    <span class=\"card-icon\" data-i18n=\"inst_tpl_137\">🤝</span>\n    <h3 data-i18n=\"inst_tpl_138\">Alianzas Comerciales</h3>\n    <p data-i18n=\"inst_tpl_139\">Anuncios premium, integraciones y API</p>\n    <a href=\"mailto:dev@tauzeclass.com.br\" data-i18n=\"inst_tpl_140\">dev@tauzeclass.com.br</a>\n    <p style=\"margin-top:.25rem\" data-i18n=\"inst_tpl_141\">Lun–Vie, 08h–18h</p>\n  </div>\n</div>\n\n","group_name_es":"Ayuda y Soporte"},
{"id":"cookies","title":"Política de Cookies","subtitle":"Transparência total sobre como utilizamos tecnologias de rastreamento.","group_name":"Políticas","icon_name":"cookie","content":"<p style=\"background:rgba(59,130,246,.07);border-left:4px solid #3b82f6;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#1e3a5f;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_562\">\r\n      <strong data-i18n=\"inst_tpl_559\">Última atualização:</strong> Dezembro de 2026 &nbsp;|&nbsp; Versão 2.1<br>\r\n      Esta Política de Cookies complementa nossa Política de Privacidade e está em conformidade com a <strong data-i18n=\"inst_tpl_560\">LGPD (Lei nº 13.709/2018)</strong>, o <strong data-i18n=\"inst_tpl_561\">Marco Civil da Internet (Lei nº 12.965/2014)</strong> e as Diretrizes da ANPD.\r\n    </p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_563\">1. O que são Cookies e Tecnologias Similares</h2>\r\n    <p data-i18n=\"inst_tpl_html_568\">Cookies são pequenos arquivos de texto armazenados no seu dispositivo quando você visita uma página web. Além de cookies, podemos utilizar <em data-i18n=\"inst_tpl_564\">localStorage</em>, <em data-i18n=\"inst_tpl_565\">sessionStorage</em> e <em data-i18n=\"inst_tpl_566\">tokens de sessão JWT</em>. Cookies de medição e de publicidade do Google só são usados depois que você aceita no aviso de cookies.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_569\">2. Tipos de Cookies que Utilizamos</h2>\r\n\r\n    <h3 data-i18n=\"inst_tpl_html_571\">🔒 Cookies Estritamente Necessários <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_570\">(não requerem consentimento)</small></h3>\r\n    <p data-i18n=\"inst_tpl_html_573\">Indispensáveis para o funcionamento da plataforma. Não podem ser desativados sem comprometer os serviços essenciais. <strong data-i18n=\"inst_tpl_572\">Base legal:</strong> Legítimo Interesse (Art. 7º, IX, LGPD).</p>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_575\"><strong data-i18n=\"inst_tpl_574\">Token de Sessão (Supabase JWT):</strong> Mantém sua sessão autenticada. Expira ao fechar o navegador ou após inatividade prolongada.</li>\r\n      <li data-i18n=\"inst_tpl_html_577\"><strong data-i18n=\"inst_tpl_576\">Preferência de Idioma:</strong> Armazena sua escolha entre Português e Espanhol.</li>\r\n      <li data-i18n=\"inst_tpl_html_579\"><strong data-i18n=\"inst_tpl_578\">Token CSRF:</strong> Protege contra ataques de Cross-Site Request Forgery.</li>\r\n    </ul>\r\n\r\n    <h3 data-i18n=\"inst_tpl_html_581\">📊 Cookies Analíticos <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_580\">(requerem consentimento — Art. 7º, I, LGPD)</small></h3>\r\n    <p data-i18n=\"inst_tpl_html_583\">Anonimizados e agregados — <strong data-i18n=\"inst_tpl_582\">não identificam você individualmente</strong>.</p>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_585\"><strong data-i18n=\"inst_tpl_584\">Páginas visitadas e tempo de sessão:</strong> Para otimizar a navegação.</li>\r\n      <li data-i18n=\"inst_tpl_html_587\"><strong data-i18n=\"inst_tpl_586\">Fluxo de publicação:</strong> Para detectar e corrigir dificuldades no processo de criação de anúncios.</li>\r\n    </ul>\r\n\r\n    <h3 data-i18n=\"inst_tpl_html_589\">⚙️ Cookies de Funcionalidade <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_588\">(requerem consentimento — Art. 7º, I, LGPD)</small></h3>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_591\"><strong data-i18n=\"inst_tpl_590\">Filtros de busca:</strong> Lembra sua última pesquisa, categoria e localização.</li>\r\n      <li data-i18n=\"inst_tpl_html_593\"><strong data-i18n=\"inst_tpl_592\">Modo de visualização:</strong> Grade ou lista na página de anúncios.</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_594\">3. Cookies de Terceiros — Isenção de Responsabilidade</h2>\r\n    <p data-i18n=\"inst_tpl_html_596\">Utilizamos serviços de terceiros que podem instalar seus próprios cookies. O Tauze Class <strong data-i18n=\"inst_tpl_595\">não controla, não tem acesso e não é responsável</strong> pelos cookies de terceiros nem pelo tratamento de dados que esses provedores realizem de forma autônoma. Consulte as políticas de privacidade de cada fornecedor:</p>\r\n    <ul>\r\n      <li><strong data-i18n=\"inst_tpl_597\">Supabase Inc.:</strong> <a href=\"https://supabase.com/privacy\" target=\"_blank\" rel=\"noopener\" data-i18n=\"inst_tpl_598\">Política de Privacidade</a></li>\r\n      <li><strong>Google Analytics e Google AdSense (somente com o seu aceite):</strong> <a href=\"https://policies.google.com/technologies/partner-sites\" target=\"_blank\" rel=\"noopener\">Como o Google usa os dados</a></li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_601\">4. Como Gerenciar e Recusar Cookies</h2>\n    <p>Você pode mudar sua escolha a qualquer momento em \"Preferências de cookies\", no rodapé do site. Também é possível bloquear cookies no navegador:</p>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_603\"><strong data-i18n=\"inst_tpl_602\">Chrome:</strong> Configurações → Privacidade e Segurança → Cookies</li>\r\n      <li data-i18n=\"inst_tpl_html_605\"><strong data-i18n=\"inst_tpl_604\">Firefox:</strong> Preferências → Privacidade e Segurança → Cookies e Dados do Site</li>\r\n      <li data-i18n=\"inst_tpl_html_607\"><strong data-i18n=\"inst_tpl_606\">Safari:</strong> Preferências → Privacidade → Gerenciar Dados do Site</li>\r\n      <li data-i18n=\"inst_tpl_html_609\"><strong data-i18n=\"inst_tpl_608\">Edge:</strong> Configurações → Cookies e Permissões do Site</li>\r\n    </ul>\r\n    <p data-i18n=\"inst_tpl_html_611\"><strong data-i18n=\"inst_tpl_610\">Atenção:</strong> A desativação de cookies estritamente necessários impedirá o login e a publicação de anúncios. A desativação de cookies analíticos ou de funcionalidade não afeta as funcionalidades essenciais.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_612\">5. Tempo de Retenção</h2>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_614\"><strong data-i18n=\"inst_tpl_613\">Cookies de sessão:</strong> Expiram ao fechar o navegador.</li>\r\n      <li data-i18n=\"inst_tpl_html_617\"><strong data-i18n=\"inst_tpl_615\">Cookies de funcionalidade:</strong> Até <strong data-i18n=\"inst_tpl_616\">12 meses</strong>.</li>\r\n      <li data-i18n=\"inst_tpl_html_620\"><strong data-i18n=\"inst_tpl_618\">Dados analíticos anonimizados:</strong> Até <strong data-i18n=\"inst_tpl_619\">26 meses</strong>, conforme boas práticas.</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_621\">6. Seus Direitos em Relação a Cookies (LGPD)</h2>\r\n    <p data-i18n=\"inst_tpl_html_623\">Você pode recusar cookies não essenciais, revogar consentimento, solicitar informações sobre seu uso e requerer exclusão dos dados coletados. Para exercer esses direitos: <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_622\">privacidade@tauzeclass.com.br</a>.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_624\">7. Alterações nesta Política</h2>\r\n    <p data-i18n=\"inst_tpl_html_626\">Alterações relevantes serão comunicadas com antecedência mínima de <strong data-i18n=\"inst_tpl_625\">10 dias</strong>. O uso continuado após a data de vigência implica aceitação da nova versão.</p>","order_idx":3,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-26 13:12:41.815198+00","title_es":"Política de Cookies","subtitle_es":"Transparencia total sobre cómo utilizamos tecnologías de rastreo.","content_es":"<p style=\"background:rgba(59,130,246,.07);border-left:4px solid #3b82f6;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#1e3a5f;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_562\">\n      <strong data-i18n=\"inst_tpl_559\">Última actualización:</strong> Diciembre de 2026 &nbsp;|&nbsp; Versión 2.1<br>\n      Esta Política de Cookies complementa nuestra Política de Privacidad y cumple con la <strong data-i18n=\"inst_tpl_560\">LGPD (Ley n.º 13.709/2018)</strong>, el <strong data-i18n=\"inst_tpl_561\">Marco Civil de Internet (Ley n.º 12.965/2014)</strong> y las Directrices de la ANPD.\n    </p>\n\n    <h2 data-i18n=\"inst_tpl_563\">1. Qué son las Cookies y Tecnologías Similares</h2>\n    <p data-i18n=\"inst_tpl_html_568\">Las cookies son pequeños archivos de texto almacenados en tu dispositivo cuando visitás una página web. Además de cookies, podemos utilizar <em data-i18n=\"inst_tpl_564\">localStorage</em>, <em data-i18n=\"inst_tpl_565\">sessionStorage</em> y <em data-i18n=\"inst_tpl_566\">tokens de sesión JWT</em>. Las cookies de medición y de publicidad de Google solo se usan después de que las aceptas en el aviso de cookies.</p>\n\n    <h2 data-i18n=\"inst_tpl_569\">2. Tipos de Cookies que Utilizamos</h2>\n\n    <h3 data-i18n=\"inst_tpl_html_571\">🔒 Cookies Estrictamente Necesarias <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_570\">(no requieren consentimiento)</small></h3>\n    <p data-i18n=\"inst_tpl_html_573\">Indispensables para el funcionamiento de la plataforma. No pueden desactivarse sin comprometer los servicios esenciales. <strong data-i18n=\"inst_tpl_572\">Base legal:</strong> Interés Legítimo (Art. 7.º, IX, LGPD).</p>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_575\"><strong data-i18n=\"inst_tpl_574\">Token de Sesión (Supabase JWT):</strong> Mantiene tu sesión autenticada. Vence al cerrar el navegador o tras inactividad prolongada.</li>\n      <li data-i18n=\"inst_tpl_html_577\"><strong data-i18n=\"inst_tpl_576\">Preferencia de Idioma:</strong> Almacena tu elección entre Portugués y Español.</li>\n      <li data-i18n=\"inst_tpl_html_579\"><strong data-i18n=\"inst_tpl_578\">Token CSRF:</strong> Protege contra ataques de Cross-Site Request Forgery.</li>\n    </ul>\n\n    <h3 data-i18n=\"inst_tpl_html_581\">📊 Cookies Analíticas <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_580\">(requieren consentimiento — Art. 7.º, I, LGPD)</small></h3>\n    <p data-i18n=\"inst_tpl_html_583\">Anonimizadas y agregadas — <strong data-i18n=\"inst_tpl_582\">no te identifican individualmente</strong>.</p>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_585\"><strong data-i18n=\"inst_tpl_584\">Páginas visitadas y tiempo de sesión:</strong> Para optimizar la navegación.</li>\n      <li data-i18n=\"inst_tpl_html_587\"><strong data-i18n=\"inst_tpl_586\">Flujo de publicación:</strong> Para detectar y corregir dificultades en el proceso de creación de anuncios.</li>\n    </ul>\n\n    <h3 data-i18n=\"inst_tpl_html_589\">⚙️ Cookies de Funcionalidad <small style=\"font-weight:400;font-size:.8em\" data-i18n=\"inst_tpl_588\">(requieren consentimiento — Art. 7.º, I, LGPD)</small></h3>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_591\"><strong data-i18n=\"inst_tpl_590\">Filtros de búsqueda:</strong> Recuerda tu última búsqueda, categoría y ubicación.</li>\n      <li data-i18n=\"inst_tpl_html_593\"><strong data-i18n=\"inst_tpl_592\">Modo de visualización:</strong> Grilla o lista en la página de anuncios.</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_594\">3. Cookies de Terceros — Exención de Responsabilidad</h2>\n    <p data-i18n=\"inst_tpl_html_596\">Utilizamos servicios de terceros que pueden instalar sus propias cookies. Tauze Class <strong data-i18n=\"inst_tpl_595\">no controla, no tiene acceso ni es responsable</strong> por las cookies de terceros ni por el tratamiento de datos que esos proveedores realicen de forma autónoma. Consultá las políticas de privacidad de cada proveedor:</p>\n    <ul>\n      <li><strong data-i18n=\"inst_tpl_597\">Supabase Inc.:</strong> <a href=\"https://supabase.com/privacy\" target=\"_blank\" rel=\"noopener\" data-i18n=\"inst_tpl_598\">Política de Privacidad</a></li>\n      <li><strong>Google Analytics y Google AdSense (solo con tu aceptación):</strong> <a href=\"https://policies.google.com/technologies/partner-sites\" target=\"_blank\" rel=\"noopener\">Cómo usa Google los datos</a></li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_601\">4. Cómo Gestionar y Rechazar Cookies</h2>\n    <p>Puedes cambiar tu elección en cualquier momento en \"Preferencias de cookies\", al pie del sitio. También es posible bloquear cookies en el navegador:</p>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_603\"><strong data-i18n=\"inst_tpl_602\">Chrome:</strong> Configuración → Privacidad y Seguridad → Cookies</li>\n      <li data-i18n=\"inst_tpl_html_605\"><strong data-i18n=\"inst_tpl_604\">Firefox:</strong> Preferencias → Privacidad y Seguridad → Cookies y Datos del Sitio</li>\n      <li data-i18n=\"inst_tpl_html_607\"><strong data-i18n=\"inst_tpl_606\">Safari:</strong> Preferencias → Privacidad → Gestionar Datos del Sitio</li>\n      <li data-i18n=\"inst_tpl_html_609\"><strong data-i18n=\"inst_tpl_608\">Edge:</strong> Configuración → Cookies y Permisos del Sitio</li>\n    </ul>\n    <p data-i18n=\"inst_tpl_html_611\"><strong data-i18n=\"inst_tpl_610\">Atención:</strong> La desactivación de cookies estrictamente necesarias impedirá el inicio de sesión y la publicación de anuncios. La desactivación de cookies analíticas o de funcionalidad no afecta las funcionalidades esenciales.</p>\n\n    <h2 data-i18n=\"inst_tpl_612\">5. Tiempo de Conservación</h2>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_614\"><strong data-i18n=\"inst_tpl_613\">Cookies de sesión:</strong> Vencen al cerrar el navegador.</li>\n      <li data-i18n=\"inst_tpl_html_617\"><strong data-i18n=\"inst_tpl_615\">Cookies de funcionalidad:</strong> Hasta <strong data-i18n=\"inst_tpl_616\">12 meses</strong>.</li>\n      <li data-i18n=\"inst_tpl_html_620\"><strong data-i18n=\"inst_tpl_618\">Datos analíticos anonimizados:</strong> Hasta <strong data-i18n=\"inst_tpl_619\">26 meses</strong>, conforme a las buenas prácticas.</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_621\">6. Tus Derechos en Relación a las Cookies (LGPD)</h2>\n    <p data-i18n=\"inst_tpl_html_623\">Podés rechazar cookies no esenciales, revocar el consentimiento, solicitar información sobre su uso y requerir la eliminación de los datos recolectados. Para ejercer estos derechos: <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_622\">privacidade@tauzeclass.com.br</a>.</p>\n\n    <h2 data-i18n=\"inst_tpl_624\">7. Cambios en esta Política</h2>\n    <p data-i18n=\"inst_tpl_html_626\">Los cambios relevantes serán comunicados con una antelación mínima de <strong data-i18n=\"inst_tpl_625\">10 días</strong>. El uso continuado después de la fecha de vigencia implica la aceptación de la nueva versión.</p>","group_name_es":"Políticas"},
{"id":"denuncia","title":"Denunciar Anúncio","subtitle":"Segurança e transparência são a base do nosso ambiente.","group_name":"Ajuda & Suporte","icon_name":"alert-triangle","content":"<p style=\"background:rgba(239,68,68,.07);border-left:4px solid #ef4444;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#7f1d1d;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_495\">\r\n      <strong data-i18n=\"inst_tpl_493\">⚠️ Aviso importante:</strong> O canal de denúncias destina-se <strong data-i18n=\"inst_tpl_494\">exclusivamente</strong> ao reporte de anúncios que violem as Diretrizes da Plataforma e/ou a legislação vigente. Denúncias de má-fé, falsas ou infundadas podem sujeitar o denunciante a responsabilização civil e criminal, conforme legislação brasileira.\r\n    </p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_496\">1. Natureza do Canal — Isenção e Limites de Responsabilidade</h2>\r\n    <p>O Tauze Class é um site de classificados e <strong>não é autor dos anúncios</strong>. A responsabilidade pelo anúncio é de quem o publicou. Este canal é uma moderação interna, sem caráter judicial ou policial: analisamos as denúncias e retiramos o que contraria nossas regras ou a lei.</p>\r\n    <p data-i18n=\"inst_tpl_html_505\">O recebimento de uma denúncia <strong data-i18n=\"inst_tpl_502\">não obriga</strong> o Tauze Class a remover imediatamente o anúncio reportado. O Tauze Class <strong data-i18n=\"inst_tpl_503\">não responde</strong> perante o denunciante pelos prazos de análise, pelo resultado da apuração ou por eventual manutenção do anúncio após análise. A responsabilidade pelos conteúdos ilícitos publicados é <strong data-i18n=\"inst_tpl_504\">exclusiva do anunciante</strong> que os publicou.</p>\r\n    <p data-i18n=\"inst_tpl_html_507\">O Tauze Class <strong data-i18n=\"inst_tpl_506\">não presta serviço de segurança pública, investigação criminal ou assessoria jurídica</strong> por meio deste canal. Em casos de crime, o usuário deve acionar as autoridades competentes (Polícia Civil, Ministério Público) independentemente de qualquer ação da plataforma.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_508\">2. O que Pode Ser Denunciado</h2>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_510\"><strong data-i18n=\"inst_tpl_509\">🐾 Animais Silvestres e Tráfico de Fauna:</strong> Comércio de espécies sem licença do IBAMA (Lei nº 9.605/1998, Art. 29).</li>\r\n      <li data-i18n=\"inst_tpl_html_512\"><strong data-i18n=\"inst_tpl_511\">⚠️ Fraude, Estelionato e Golpes:</strong> Anúncios com fotos falsas, preços irreais, produtos inexistentes ou que solicitem pagamento antecipado sem entrega.</li>\r\n      <li data-i18n=\"inst_tpl_html_514\"><strong data-i18n=\"inst_tpl_513\">🌿 Agrotóxicos Ilegais:</strong> Defensivos proibidos, sem registro ou falsificados (Lei nº 14.785/2023).</li>\r\n      <li data-i18n=\"inst_tpl_html_516\"><strong data-i18n=\"inst_tpl_515\">🩺 Irregularidades Sanitárias:</strong> Animais ou produtos sem GTA, SIF ou documentação obrigatória pelo MAPA.</li>\r\n      <li data-i18n=\"inst_tpl_html_518\"><strong data-i18n=\"inst_tpl_517\">🔫 Itens de Comércio Vedado:</strong> Armas, munições, explosivos ou entorpecentes.</li>\r\n      <li data-i18n=\"inst_tpl_html_520\"><strong data-i18n=\"inst_tpl_519\">👤 Conteúdo Ofensivo ou Discriminatório:</strong> Ódio, racismo, sexismo (Lei nº 7.716/1989 e Código Penal).</li>\r\n      <li data-i18n=\"inst_tpl_html_522\"><strong data-i18n=\"inst_tpl_521\">📸 Violação de Propriedade Intelectual:</strong> Uso não autorizado de imagens ou marcas de terceiros (Lei nº 9.610/1998).</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_523\">3. Como Fazer uma Denúncia</h2>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_525\">O <strong data-i18n=\"inst_tpl_524\">link completo ou ID do anúncio</strong> a ser reportado;</li>\r\n      <li data-i18n=\"inst_tpl_html_527\">A <strong data-i18n=\"inst_tpl_526\">categoria de violação</strong> identificada;</li>\r\n      <li data-i18n=\"inst_tpl_html_529\">Uma <strong data-i18n=\"inst_tpl_528\">descrição objetiva e factual</strong> do problema;</li>\r\n      <li data-i18n=\"inst_tpl_html_531\"><strong data-i18n=\"inst_tpl_530\">Capturas de tela ou evidências</strong> que comprovem a irregularidade (fortemente recomendado).</li>\r\n    </ul>\r\n    <p style=\"text-align:center;padding:1.25rem;background:rgba(22,163,74,.07);border:1px solid rgba(22,163,74,.2);border-radius:8px;margin:1.5rem 0\" data-i18n=\"inst_tpl_html_533\">\r\n      📧 <strong><a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_532\">seguranca@tauzeclass.com.br</a></strong>\r\n    </p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_534\">4. Processo de Análise e Prazos</h2>\r\n    <ul>\r\n      <li><strong>Recebimento:</strong> A denúncia feita pelo site entra na fila da moderação.</li>\r\n      <li data-i18n=\"inst_tpl_html_538\"><strong data-i18n=\"inst_tpl_537\">Análise Interna (até 5 dias úteis):</strong> Avaliação pela equipe de moderação com base nas Diretrizes e na legislação vigente.</li>\r\n      <li data-i18n=\"inst_tpl_html_540\"><strong data-i18n=\"inst_tpl_539\">Decisão:</strong> Manutenção, sinalização ou remoção do anúncio. Em casos criminais, os dados são preservados para eventual encaminhamento às autoridades mediante ordem judicial.</li>\r\n    </ul>\r\n    <p data-i18n=\"inst_tpl_html_542\">O Tauze Class <strong data-i18n=\"inst_tpl_541\">não informa ao denunciante o conteúdo da conversa</strong> com o anunciante denunciado, nem o resultado integral da investigação interna, resguardando o sigilo processual e os direitos de defesa do denunciado.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_543\">5. Direito de Defesa do Anunciante Denunciado</h2>\r\n    <p data-i18n=\"inst_tpl_html_547\">Em observância ao contraditório e à ampla defesa, o anunciante poderá contestar a remoção no prazo de <strong data-i18n=\"inst_tpl_544\">5 dias úteis</strong>, enviando recurso fundamentado para <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_545\">seguranca@tauzeclass.com.br</a> com o assunto <em data-i18n=\"inst_tpl_546\">\"Recurso — [ID do Anúncio]\"</em>. A decisão final do Tauze Class é soberana no âmbito da plataforma, sem prejuízo do direito das partes de buscar tutela judicial.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_548\">6. Proibição de Denúncia de Má-Fé e Concorrência Desleal</h2>\r\n    <p data-i18n=\"inst_tpl_html_550\">É <strong data-i18n=\"inst_tpl_549\">expressamente proibido</strong> utilizar o canal para reportar anúncios concorrentes sem embasamento real, com o intuito de prejudicar negócios de terceiros. Tais condutas configuram ato ilícito (Arts. 186 e 187, Código Civil), podendo caracterizar calúnia, difamação ou injúria (Arts. 138–140, Código Penal) e concorrência desleal (Lei nº 9.279/1996, Art. 195). O Tauze Class poderá suspender o acesso do denunciante de má-fé e fornecer seus dados de identificação às autoridades mediante ordem judicial.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_551\">7. Preservação de Registros e Cooperação Judicial</h2>\r\n    <p data-i18n=\"inst_tpl_html_555\">Em cumprimento ao Marco Civil da Internet, o Tauze Class preserva os registros de acesso pelo prazo previsto em lei, além de registros de denúncias e moderação pelo prazo necessário à eventual investigação. Esses dados são disponibilizados <strong data-i18n=\"inst_tpl_554\">exclusivamente mediante ordem judicial específica</strong>, nunca espontaneamente ou sem mandado.</p>\r\n\r\n    <p style=\"margin-top:2rem;padding:1rem 1.25rem;background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:8px;font-size:.875rem;color:var(--clr-text-muted)\" data-i18n=\"inst_tpl_html_558\">\r\n      ℹ️ <strong data-i18n=\"inst_tpl_556\">Emergências:</strong> Se você foi vítima de crime (golpe, estelionato, tráfico de animais), <strong data-i18n=\"inst_tpl_557\">registre imediatamente um Boletim de Ocorrência</strong> na Delegacia de Crimes Virtuais ou Delegacia Eletrônica do seu estado e acione as autoridades competentes.\r\n    </p>","order_idx":3,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-26 22:04:44.105929+00","title_es":"Denunciar Anuncio","subtitle_es":"Seguridad y transparencia son la base de nuestro entorno.","content_es":"<p style=\"background:rgba(239,68,68,.07);border-left:4px solid #ef4444;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#7f1d1d;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_495\">\n      <strong data-i18n=\"inst_tpl_493\">⚠️ Aviso importante:</strong> El canal de denuncias está destinado <strong data-i18n=\"inst_tpl_494\">exclusivamente</strong> al reporte de anuncios que violen las Directrices de la Plataforma y/o la legislación vigente. Las denuncias de mala fe, falsas o infundadas pueden sujetar al denunciante a responsabilidad civil y penal, conforme a la legislación brasileña.\n    </p>\n\n    <h2 data-i18n=\"inst_tpl_496\">1. Naturaleza del Canal — Exención y Límites de Responsabilidad</h2>\n    <p>Tauze Class es un sitio de clasificados y <strong>no es autor de los anuncios</strong>. La responsabilidad por el anuncio es de quien lo publicó. Este canal es una moderación interna, sin carácter judicial ni policial: analizamos las denuncias y retiramos lo que va contra nuestras reglas o la ley.</p>\n    <p data-i18n=\"inst_tpl_html_505\">La recepción de una denuncia <strong data-i18n=\"inst_tpl_502\">no obliga</strong> a Tauze Class a remover inmediatamente el anuncio reportado. Tauze Class <strong data-i18n=\"inst_tpl_503\">no responde</strong> ante el denunciante por los plazos de análisis, por el resultado de la investigación ni por el eventual mantenimiento del anuncio después del análisis. La responsabilidad por los contenidos ilícitos publicados es <strong data-i18n=\"inst_tpl_504\">exclusiva del anunciante</strong> que los publicó.</p>\n    <p data-i18n=\"inst_tpl_html_507\">Tauze Class <strong data-i18n=\"inst_tpl_506\">no presta servicio de seguridad pública, investigación penal ni asesoría jurídica</strong> a través de este canal. En casos de delito, el usuario debe acudir a las autoridades competentes (Policía Civil, Ministerio Público) independientemente de cualquier acción de la plataforma.</p>\n\n    <h2 data-i18n=\"inst_tpl_508\">2. Qué se Puede Denunciar</h2>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_510\"><strong data-i18n=\"inst_tpl_509\">🐾 Animales Silvestres y Tráfico de Fauna:</strong> Comercio de especies sin licencia del IBAMA (Ley n.º 9.605/1998, Art. 29).</li>\n      <li data-i18n=\"inst_tpl_html_512\"><strong data-i18n=\"inst_tpl_511\">⚠️ Fraude, Estafa y Engaños:</strong> Anuncios con fotos falsas, precios irreales, productos inexistentes o que soliciten pago anticipado sin entrega.</li>\n      <li data-i18n=\"inst_tpl_html_514\"><strong data-i18n=\"inst_tpl_513\">🌿 Agroquímicos Ilegales:</strong> Productos prohibidos, sin registro o falsificados (Ley n.º 14.785/2023).</li>\n      <li data-i18n=\"inst_tpl_html_516\"><strong data-i18n=\"inst_tpl_515\">🩺 Irregularidades Sanitarias:</strong> Animales o productos sin GTA, SIF o documentación obligatoria exigida por el MAPA.</li>\n      <li data-i18n=\"inst_tpl_html_518\"><strong data-i18n=\"inst_tpl_517\">🔫 Artículos de Comercio Prohibido:</strong> Armas, municiones, explosivos o estupefacientes.</li>\n      <li data-i18n=\"inst_tpl_html_520\"><strong data-i18n=\"inst_tpl_519\">👤 Contenido Ofensivo o Discriminatorio:</strong> Odio, racismo, sexismo (Ley n.º 7.716/1989 y Código Penal).</li>\n      <li data-i18n=\"inst_tpl_html_522\"><strong data-i18n=\"inst_tpl_521\">📸 Violación de Propiedad Intelectual:</strong> Uso no autorizado de imágenes o marcas de terceros (Ley n.º 9.610/1998).</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_523\">3. Cómo Hacer una Denuncia</h2>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_525\">El <strong data-i18n=\"inst_tpl_524\">enlace completo o ID del anuncio</strong> a reportar;</li>\n      <li data-i18n=\"inst_tpl_html_527\">La <strong data-i18n=\"inst_tpl_526\">categoría de infracción</strong> identificada;</li>\n      <li data-i18n=\"inst_tpl_html_529\">Una <strong data-i18n=\"inst_tpl_528\">descripción objetiva y factual</strong> del problema;</li>\n      <li data-i18n=\"inst_tpl_html_531\"><strong data-i18n=\"inst_tpl_530\">Capturas de pantalla o evidencias</strong> que comprueben la irregularidad (muy recomendado).</li>\n    </ul>\n    <p style=\"text-align:center;padding:1.25rem;background:rgba(22,163,74,.07);border:1px solid rgba(22,163,74,.2);border-radius:8px;margin:1.5rem 0\" data-i18n=\"inst_tpl_html_533\">\n      📧 <strong><a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_532\">seguranca@tauzeclass.com.br</a></strong>\n    </p>\n\n    <h2 data-i18n=\"inst_tpl_534\">4. Proceso de Análisis y Plazos</h2>\n    <ul>\n      <li><strong>Recepción:</strong> La denuncia hecha en el sitio entra en la cola de moderación.</li>\n      <li data-i18n=\"inst_tpl_html_538\"><strong data-i18n=\"inst_tpl_537\">Análisis Interno (hasta 5 días hábiles):</strong> Evaluación por el equipo de moderación con base en las Directrices y en la legislación vigente.</li>\n      <li data-i18n=\"inst_tpl_html_540\"><strong data-i18n=\"inst_tpl_539\">Decisión:</strong> Mantenimiento, señalización o remoción del anuncio. En casos penales, los datos se preservan para su eventual derivación a las autoridades mediante orden judicial.</li>\n    </ul>\n    <p data-i18n=\"inst_tpl_html_542\">Tauze Class <strong data-i18n=\"inst_tpl_541\">no informa al denunciante el contenido de la conversación</strong> con el anunciante denunciado, ni el resultado integral de la investigación interna, resguardando el secreto procesal y los derechos de defensa del denunciado.</p>\n\n    <h2 data-i18n=\"inst_tpl_543\">5. Derecho de Defensa del Anunciante Denunciado</h2>\n    <p data-i18n=\"inst_tpl_html_547\">En observancia del principio de contradicción y de amplia defensa, el anunciante podrá impugnar la remoción en el plazo de <strong data-i18n=\"inst_tpl_544\">5 días hábiles</strong>, enviando un recurso fundamentado a <a href=\"mailto:seguranca@tauzeclass.com.br\" data-i18n=\"inst_tpl_545\">seguranca@tauzeclass.com.br</a> con el asunto <em data-i18n=\"inst_tpl_546\">\"Recurso — [ID del Anuncio]\"</em>. La decisión final de Tauze Class es soberana en el ámbito de la plataforma, sin perjuicio del derecho de las partes a buscar tutela judicial.</p>\n\n    <h2 data-i18n=\"inst_tpl_548\">6. Prohibición de Denuncia de Mala Fe y Competencia Desleal</h2>\n    <p data-i18n=\"inst_tpl_html_550\">Está <strong data-i18n=\"inst_tpl_549\">expresamente prohibido</strong> utilizar el canal para reportar anuncios de la competencia sin fundamento real, con la intención de perjudicar los negocios de terceros. Tales conductas configuran un acto ilícito (Arts. 186 y 187 del Código Civil), pudiendo caracterizar calumnia, difamación o injuria (Arts. 138–140 del Código Penal) y competencia desleal (Ley n.º 9.279/1996, Art. 195). Tauze Class podrá suspender el acceso del denunciante de mala fe y proporcionar sus datos de identificación a las autoridades mediante orden judicial.</p>\n\n    <h2 data-i18n=\"inst_tpl_551\">7. Preservación de Registros y Cooperación Judicial</h2>\n    <p data-i18n=\"inst_tpl_html_555\">En cumplimiento del Marco Civil de Internet, Tauze Class preserva los registros de acceso por el plazo previsto en la ley, además de los registros de denuncias y moderación por el plazo necesario para una eventual investigación. Estos datos se ponen a disposición <strong data-i18n=\"inst_tpl_554\">exclusivamente mediante orden judicial específica</strong>, nunca de forma espontánea ni sin mandato judicial.</p>\n\n    <p style=\"margin-top:2rem;padding:1rem 1.25rem;background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:8px;font-size:.875rem;color:var(--clr-text-muted)\" data-i18n=\"inst_tpl_html_558\">\n      ℹ️ <strong data-i18n=\"inst_tpl_556\">Emergencias:</strong> Si fuiste víctima de un delito (estafa, fraude, tráfico de animales), <strong data-i18n=\"inst_tpl_557\">registrá de inmediato una denuncia policial</strong> en la Delegación de Delitos Virtuales o Delegación Electrónica de tu estado y acudí a las autoridades competentes.\n    </p>","group_name_es":"Ayuda y Soporte"},
{"id":"imprensa","title":"Imprensa","subtitle":"Informações e contatos para a mídia.","group_name":"A Empresa","icon_name":"tv","content":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_235\">O Tauze Class mantém um canal dedicado à imprensa para garantir informações precisas e oficiais sobre a plataforma.</p>\r\n\r\n<div class=\"inst-grid-3\">\r\n  <div class=\"inst-card\">\r\n    <h3 data-i18n=\"inst_tpl_236\">📰 Assessoria de Imprensa</h3>\r\n    <p data-i18n=\"inst_tpl_237\">Solicitações de entrevistas, declarações, dados e press releases.</p>\r\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_238\">press@tauzeclass.com.br</a>\r\n    <br><span style=\"font-size:.8rem;color:var(--clr-text-muted,#9ca3af);margin-top:.35rem;display:block\" data-i18n=\"inst_tpl_239\">Retorno em até 2 dias úteis</span>\r\n  </div>\r\n  <div class=\"inst-card\">\r\n    <h3 data-i18n=\"inst_tpl_240\">🤝 Parcerias de Conteúdo</h3>\r\n    <p data-i18n=\"inst_tpl_241\">Colunistas, portais especializados em agronegócio e veículos digitais.</p>\r\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_242\">press@tauzeclass.com.br</a>\r\n  </div>\r\n  <div class=\"inst-card\">\r\n    <h3 data-i18n=\"inst_tpl_243\">📊 Dados e Pesquisas</h3>\r\n    <p data-i18n=\"inst_tpl_244\">Dados de mercado, tendências do agronegócio digital e estatísticas da plataforma.</p>\r\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_245\">press@tauzeclass.com.br</a>\r\n  </div>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_246\">Fatos Sobre o Tauze Class</h2>\r\n<div class=\"inst-grid-4\">\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_247\">🌎</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_248\">Cobertura no Mercosul</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_249\">🌾</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_250\">Foco 100% Agropecuário</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_251\">📱</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_252\">Plataforma Mobile-First</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_253\">🔒</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_254\">Conformidade LGPD</div></div>\r\n</div>\r\n\r\n<div class=\"press-guidelines\">\r\n  <h2 style=\"margin-top:0\" data-i18n=\"inst_tpl_255\">📋 Diretrizes para uso da Marca</h2>\r\n  <p data-i18n=\"inst_tpl_256\">Ao mencionar o Tauze Class em publicações, pedimos que:</p>\r\n  <ul style=\"font-size:.9rem;color:var(--clr-text-muted,#374151)\">\r\n    <li data-i18n=\"inst_tpl_html_258\">Use a grafia correta: <strong data-i18n=\"inst_tpl_257\">Tauze Class</strong> (duas palavras, T e C maiúsculos);</li>\r\n    <li data-i18n=\"inst_tpl_html_261\">Descreva a plataforma como: <em data-i18n=\"inst_tpl_259\">\"portal de classificados digitais do agronegócio\"</em> ou <em data-i18n=\"inst_tpl_260\">\"mural de anúncios digital do agronegócio\"</em>;</li>\r\n    <li data-i18n=\"inst_tpl_262\">Não atribua ao Tauze Class responsabilidade por negociações entre usuários — o Tauze Class é um site de classificados e não participa das negociações;</li>\r\n    <li data-i18n=\"inst_tpl_263\">Para uso do logotipo e materiais visuais, solicite o kit de imprensa pelo e-mail acima.</li>\r\n  </ul>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_264\">Nota Legal para Veículos de Comunicação</h2>\r\n<p style=\"font-size:.9rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_265\">O Tauze Class opera como provedor de aplicações de internet nos termos da Lei nº 12.965/2014 (Marco Civil da Internet), não sendo responsável por conteúdo publicado por terceiros usuários. Solicitamos que matérias jornalísticas reflitam com precisão essa natureza da plataforma.</p>","order_idx":3,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-26 22:04:44.105929+00","title_es":"Prensa","subtitle_es":"Información y contactos para los medios.","content_es":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_235\">Tauze Class mantiene un canal dedicado a la prensa para garantizar información precisa y oficial sobre la plataforma.</p>\n\n<div class=\"inst-grid-3\">\n  <div class=\"inst-card\">\n    <h3 data-i18n=\"inst_tpl_236\">📰 Asesoría de Prensa</h3>\n    <p data-i18n=\"inst_tpl_237\">Solicitudes de entrevistas, declaraciones, datos y press releases.</p>\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_238\">press@tauzeclass.com.br</a>\n    <br><span style=\"font-size:.8rem;color:var(--clr-text-muted,#9ca3af);margin-top:.35rem;display:block\" data-i18n=\"inst_tpl_239\">Respuesta en hasta 2 días hábiles</span>\n  </div>\n  <div class=\"inst-card\">\n    <h3 data-i18n=\"inst_tpl_240\">🤝 Alianzas de Contenido</h3>\n    <p data-i18n=\"inst_tpl_241\">Columnistas, portales especializados en agronegocio y medios digitales.</p>\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_242\">press@tauzeclass.com.br</a>\n  </div>\n  <div class=\"inst-card\">\n    <h3 data-i18n=\"inst_tpl_243\">📊 Datos e Investigaciones</h3>\n    <p data-i18n=\"inst_tpl_244\">Datos de mercado, tendencias del agronegocio digital y estadísticas de la plataforma.</p>\n    <a href=\"mailto:press@tauzeclass.com.br\" data-i18n=\"inst_tpl_245\">press@tauzeclass.com.br</a>\n  </div>\n</div>\n\n<h2 data-i18n=\"inst_tpl_246\">Datos Sobre Tauze Class</h2>\n<div class=\"inst-grid-4\">\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_247\">🌎</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_248\">Cobertura en el Mercosur</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_249\">🌾</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_250\">Enfoque 100% Agropecuario</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_251\">📱</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_252\">Plataforma Mobile-First</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_253\">🔒</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_254\">Conformidad con la LGPD</div></div>\n</div>\n\n<div class=\"press-guidelines\">\n  <h2 style=\"margin-top:0\" data-i18n=\"inst_tpl_255\">📋 Directrices para el Uso de la Marca</h2>\n  <p data-i18n=\"inst_tpl_256\">Al mencionar a Tauze Class en publicaciones, pedimos que:</p>\n  <ul style=\"font-size:.9rem;color:var(--clr-text-muted,#374151)\">\n    <li data-i18n=\"inst_tpl_html_258\">Usen la grafía correcta: <strong data-i18n=\"inst_tpl_257\">Tauze Class</strong> (dos palabras, T y C mayúsculas);</li>\n    <li data-i18n=\"inst_tpl_html_261\">Describan la plataforma como: <em data-i18n=\"inst_tpl_259\">\"portal de clasificados digitales del agronegocio\"</em> o <em data-i18n=\"inst_tpl_260\">\"mural de anuncios digital del agronegocio\"</em>;</li>\n    <li data-i18n=\"inst_tpl_262\">No atribuyan a Tauze Class responsabilidad por negociaciones entre usuarios — Tauze Class es un sitio de clasificados y no participa en las negociaciones;</li>\n    <li data-i18n=\"inst_tpl_263\">Para el uso del logotipo y materiales visuales, soliciten el kit de prensa por el correo indicado arriba.</li>\n  </ul>\n</div>\n\n<h2 data-i18n=\"inst_tpl_264\">Nota Legal para Medios de Comunicación</h2>\n<p style=\"font-size:.9rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_265\">Tauze Class opera como proveedor de aplicaciones de internet en los términos de la Ley n.º 12.965/2014 (Marco Civil de Internet), no siendo responsable por contenido publicado por terceros usuarios. Solicitamos que las notas periodísticas reflejen con precisión esta naturaleza de la plataforma.</p>","group_name_es":"La Empresa"},
{"id":"privacidade","title":"Política de Privacidade","subtitle":"Seus dados são nosso compromisso — tratados com responsabilidade e transparência.","group_name":"Políticas","icon_name":"shield","content":"<p style=\"background:rgba(59,130,246,.07);border-left:4px solid #3b82f6;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#1e3a5f;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_327\">\r\n      <strong data-i18n=\"inst_tpl_324\">Última atualização:</strong> Dezembro de 2026 &nbsp;|&nbsp; Versão 2.1<br>\r\n      Esta Política está em conformidade com a <strong data-i18n=\"inst_tpl_325\">LGPD (Lei nº 13.709/2018)</strong>, o <strong data-i18n=\"inst_tpl_326\">Marco Civil da Internet (Lei nº 12.965/2014)</strong> e demais normativos da ANPD.\r\n    </p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_328\">1. Controlador e Encarregado dos Dados (DPO)</h2>\r\n    <p data-i18n=\"inst_tpl_html_330\">O controlador dos dados pessoais coletados nesta plataforma é o <strong data-i18n=\"inst_tpl_329\">Tauze Class</strong>. Nos termos do Art. 41 da LGPD, o Encarregado de Proteção de Dados (DPO) pode ser contactado pelo canal abaixo:</p>\r\n    <p style=\"padding:.75rem 1.25rem;background:rgba(59,130,246,.05);border:1px solid rgba(59,130,246,.2);border-radius:8px;margin:.5rem 0 1rem\" data-i18n=\"inst_tpl_html_332\">\r\n      📧 <strong><a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_331\">privacidade@tauzeclass.com.br</a></strong> — Prazo de resposta: até 15 dias (LGPD).\r\n    </p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_333\">2. Natureza da Plataforma e Responsabilidade pelo Conteúdo de Terceiros</h2>\r\n    <p>O Tauze Class é um site de classificados. Os dados publicados no anúncio (nome, telefone, localização) são informados pelo anunciante, que <strong>responde por eles</strong> e declara que pode divulgá-los.</p>\r\n    <p data-i18n=\"inst_tpl_html_338\">O Tauze Class <strong data-i18n=\"inst_tpl_337\">não se responsabiliza</strong> pelo uso que terceiros (outros usuários) façam dos dados de contato exibidos nos anúncios, uma vez que tais dados são divulgados voluntariamente pelo próprio anunciante para fins de negociação.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_339\">3. Dados que Coletamos e Finalidade</h2>\r\n    <p data-i18n=\"inst_tpl_html_341\">Coletamos apenas dados <strong data-i18n=\"inst_tpl_340\">estritamente necessários</strong> (princípio da minimização — Art. 6º, III, LGPD):</p>\r\n    <ul>\r\n      <li><strong>Dados de Cadastro:</strong> Nome, e-mail, telefone, CPF ou CNPJ, CEP e endereço, para criação da conta, publicação de anúncios e cobrança de assinaturas.</li>\n      <li><strong>Verificação de Identidade (opcional):</strong> Foto do documento e selfie, enviadas somente por quem pede a verificação do perfil e usadas para conferir a identidade.</li>\r\n      <li data-i18n=\"inst_tpl_html_345\"><strong data-i18n=\"inst_tpl_344\">Dados dos Anúncios:</strong> Textos, imagens, preços e categoria inseridos pelo próprio anunciante.</li>\r\n      <li data-i18n=\"inst_tpl_html_347\"><strong data-i18n=\"inst_tpl_346\">Logs de Acesso:</strong> IP anonimizado, tipo de navegador, data e hora de acesso — retidos pelo prazo mínimo legal (Art. 15, Marco Civil da Internet).</li>\r\n      <li data-i18n=\"inst_tpl_html_349\"><strong data-i18n=\"inst_tpl_348\">Dados de Suporte:</strong> Mensagens enviadas ao atendimento via e-mail ou formulário de contato.</li>\r\n    </ul>\r\n    <p>Os dados completos do cartão são processados pelas empresas de pagamento e não ficam guardados no Tauze Class. Não pedimos dados de saúde, religião, opinião política ou origem racial.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_352\">4. Bases Legais para o Tratamento (Art. 7º, LGPD)</h2>\r\n    <ul>\r\n      <li data-i18n=\"inst_tpl_html_354\"><strong data-i18n=\"inst_tpl_353\">Execução de Contrato (Art. 7º, V):</strong> Criação de conta, publicação e exibição de anúncios.</li>\r\n      <li data-i18n=\"inst_tpl_html_356\"><strong data-i18n=\"inst_tpl_355\">Legítimo Interesse (Art. 7º, IX):</strong> Prevenção de fraudes, segurança da plataforma e proteção dos direitos do Tauze Class.</li>\r\n      <li data-i18n=\"inst_tpl_html_358\"><strong data-i18n=\"inst_tpl_357\">Cumprimento de Obrigação Legal (Art. 7º, II):</strong> Atendimento a ordens judiciais e requisições de autoridades competentes.</li>\r\n      <li data-i18n=\"inst_tpl_html_360\"><strong data-i18n=\"inst_tpl_359\">Consentimento (Art. 7º, I):</strong> Envio de comunicações de marketing — revogável a qualquer momento sem ônus.</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_361\">5. Compartilhamento de Dados</h2>\r\n    <p data-i18n=\"inst_tpl_html_363\">O Tauze Class <strong data-i18n=\"inst_tpl_362\">não vende, não aluga, não cede e não comercializa</strong> seus dados pessoais. O compartilhamento ocorre apenas nas hipóteses abaixo:</p>\r\n    <ul>\r\n      <li><strong>Fornecedores de Infraestrutura:</strong> Supabase (banco de dados e autenticação), Render (hospedagem) e Resend (envio de e-mails).</li>\n      <li><strong>Pagamentos:</strong> Pagar.me e Stripe, para processar assinaturas.</li><li><strong>Leiloeiras:</strong> se o seu lance for o maior de um lote, passamos seu nome, telefone e e-mail à leiloeira ou ao organizador daquele leilão, para confirmar o resultado e combinar pagamento e entrega.</li>\n      <li><strong>Google:</strong> Login com Google, se você escolher usá-lo; e Google Analytics e Google AdSense, somente se você aceitar os cookies não essenciais.</li>\r\n      <li data-i18n=\"inst_tpl_html_369\"><strong data-i18n=\"inst_tpl_366\">Autoridades Públicas:</strong> Apenas mediante <strong data-i18n=\"inst_tpl_367\">ordem judicial expressa</strong>, nos termos do Marco Civil da Internet. O Tauze Class <strong data-i18n=\"inst_tpl_368\">não fornece dados de usuários espontaneamente</strong> a qualquer autoridade sem mandado judicial.</li>\r\n      <li data-i18n=\"inst_tpl_html_371\"><strong data-i18n=\"inst_tpl_370\">Defesa de Direitos:</strong> Para exercício ou defesa de direitos do Tauze Class em processos judiciais ou administrativos.</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_372\">6. Transferência Internacional de Dados</h2>\r\n    <p data-i18n=\"inst_tpl_html_374\">A infraestrutura utiliza servidores da Supabase Inc. (EUA), nos termos do Art. 33, II e V da LGPD, mediante <strong data-i18n=\"inst_tpl_373\">cláusulas contratuais padrão (SCCs)</strong> que garantem nível de proteção equivalente ao da LGPD.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_375\">7. Retenção e Exclusão de Dados</h2>\r\n    <ul>\r\n      <li><strong>Dados de conta:</strong> Guardados enquanto a conta estiver ativa. Depois do pedido de exclusão, são excluídos ou anonimizados em até <strong>90 dias</strong>, salvo os que a lei manda guardar.</li>\r\n      <li data-i18n=\"inst_tpl_html_381\"><strong data-i18n=\"inst_tpl_379\">Logs de acesso:</strong> <strong data-i18n=\"inst_tpl_380\">6 meses</strong> (Art. 15, Marco Civil).</li>\r\n      \r\n      <li data-i18n=\"inst_tpl_html_387\"><strong data-i18n=\"inst_tpl_385\">Dados fiscais e contábeis:</strong> <strong data-i18n=\"inst_tpl_386\">5 anos</strong>, conforme legislação tributária.</li>\r\n    </ul>\r\n\r\n    <h2 data-i18n=\"inst_tpl_388\">8. Seus Direitos como Titular (LGPD, Art. 18)</h2>\r\n    <p data-i18n=\"inst_tpl_html_393\">A qualquer momento, você pode solicitar: confirmação de tratamento; acesso, correção ou exclusão dos seus dados; portabilidade; revogação de consentimento. Envie para <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_389\">privacidade@tauzeclass.com.br</a>. Responderemos em até <strong data-i18n=\"inst_tpl_390\">15 dias</strong>. Você pode também peticionar à <strong data-i18n=\"inst_tpl_391\">ANPD</strong> em <a href=\"https://www.gov.br/anpd\" target=\"_blank\" rel=\"noopener\" data-i18n=\"inst_tpl_392\">www.gov.br/anpd</a>.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_394\">9. Segurança dos Dados e Notificação de Incidentes</h2>\r\n    <p data-i18n=\"inst_tpl_html_397\">Adotamos medidas técnicas proporcionais ao risco: criptografia TLS/HTTPS em trânsito, RBAC (controle de acesso baseado em função) e monitoramento de acessos. Em caso de incidente relevante, notificaremos a ANPD e os titulares afetados <strong data-i18n=\"inst_tpl_395\">em até 72 horas</strong> (Art. 48, LGPD). O Tauze Class <strong data-i18n=\"inst_tpl_396\">não se responsabiliza</strong> por danos causados por ataques de hackers, phishing direcionado ao usuário ou outras ameaças externas não atribuíveis a falha técnica comprovada da empresa.</p>\r\n\r\n    <h2 data-i18n=\"inst_tpl_398\">10. Alterações nesta Política</h2>\r\n    <p data-i18n=\"inst_tpl_html_400\">Alterações relevantes serão comunicadas com antecedência mínima de <strong data-i18n=\"inst_tpl_399\">10 dias</strong>. O uso continuado após a data de vigência implica aceitação da nova versão.</p>","order_idx":2,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-28 10:24:26.795846+00","title_es":"Política de Privacidad","subtitle_es":"Sus datos son nuestro compromiso, tratados con responsabilidad y transparencia.","content_es":"<p style=\"background:rgba(59,130,246,.07);border-left:4px solid #3b82f6;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#1e3a5f;font-size:.9375rem;margin-bottom:2rem\" data-i18n=\"inst_tpl_html_327\">\n      <strong data-i18n=\"inst_tpl_324\">Última actualización:</strong> Diciembre de 2026 &nbsp;|&nbsp; Versión 2.1<br>\n      Esta Política cumple con la <strong data-i18n=\"inst_tpl_325\">LGPD (Ley n.º 13.709/2018)</strong>, el <strong data-i18n=\"inst_tpl_326\">Marco Civil de Internet (Ley n.º 12.965/2014)</strong> y demás normativas de la ANPD.\n    </p>\n\n    <h2 data-i18n=\"inst_tpl_328\">1. Responsable y Encargado de los Datos (DPO)</h2>\n    <p data-i18n=\"inst_tpl_html_330\">El responsable del tratamiento de los datos personales recolectados en esta plataforma es <strong data-i18n=\"inst_tpl_329\">Tauze Class</strong>. En los términos del Art. 41 de la LGPD, el Encargado de Protección de Datos (DPO) puede ser contactado por el siguiente canal:</p>\n    <p style=\"padding:.75rem 1.25rem;background:rgba(59,130,246,.05);border:1px solid rgba(59,130,246,.2);border-radius:8px;margin:.5rem 0 1rem\" data-i18n=\"inst_tpl_html_332\">\n      📧 <strong><a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_331\">privacidade@tauzeclass.com.br</a></strong> — Plazo de respuesta: hasta 15 días (LGPD).\n    </p>\n\n    <h2 data-i18n=\"inst_tpl_333\">2. Naturaleza de la Plataforma y Responsabilidad por el Contenido de Terceros</h2>\n    <p>Tauze Class es un sitio de clasificados. Los datos publicados en el anuncio (nombre, teléfono, ubicación) los informa el anunciante, que <strong>responde por ellos</strong> y declara que puede divulgarlos.</p>\n    <p data-i18n=\"inst_tpl_html_338\">Tauze Class <strong data-i18n=\"inst_tpl_337\">no se responsabiliza</strong> por el uso que terceros (otros usuarios) hagan de los datos de contacto exhibidos en los anuncios, ya que tales datos son divulgados voluntariamente por el propio anunciante con fines de negociación.</p>\n\n    <h2 data-i18n=\"inst_tpl_339\">3. Datos que Recolectamos y Finalidad</h2>\n    <p data-i18n=\"inst_tpl_html_341\">Recolectamos solo datos <strong data-i18n=\"inst_tpl_340\">estrictamente necesarios</strong> (principio de minimización — Art. 6.º, III, LGPD):</p>\n    <ul>\n      <li><strong>Datos de Registro:</strong> Nombre, correo electrónico, teléfono, CPF o CNPJ, código postal y dirección, para la creación de la cuenta, la publicación de anuncios y el cobro de suscripciones.</li>\n      <li><strong>Verificación de Identidad (opcional):</strong> Foto del documento y selfie, enviadas solo por quien solicita la verificación del perfil y usadas para comprobar la identidad.</li>\n      <li data-i18n=\"inst_tpl_html_345\"><strong data-i18n=\"inst_tpl_344\">Datos de los Anuncios:</strong> Textos, imágenes, precios y categoría incluidos por el propio anunciante.</li>\n      <li data-i18n=\"inst_tpl_html_347\"><strong data-i18n=\"inst_tpl_346\">Registros de Acceso:</strong> IP anonimizada, tipo de navegador, fecha y hora de acceso — conservados por el plazo mínimo legal (Art. 15, Marco Civil de Internet).</li>\n      <li data-i18n=\"inst_tpl_html_349\"><strong data-i18n=\"inst_tpl_348\">Datos de Soporte:</strong> Mensajes enviados a la atención al cliente vía correo electrónico o formulario de contacto.</li>\n    </ul>\n    <p>Los datos completos de la tarjeta son procesados por las empresas de pago y no quedan guardados en Tauze Class. No pedimos datos de salud, religión, opinión política u origen racial.</p>\n\n    <h2 data-i18n=\"inst_tpl_352\">4. Bases Legales para el Tratamiento (Art. 7.º, LGPD)</h2>\n    <ul>\n      <li data-i18n=\"inst_tpl_html_354\"><strong data-i18n=\"inst_tpl_353\">Ejecución de Contrato (Art. 7.º, V):</strong> Creación de la cuenta, publicación y exhibición de anuncios.</li>\n      <li data-i18n=\"inst_tpl_html_356\"><strong data-i18n=\"inst_tpl_355\">Interés Legítimo (Art. 7.º, IX):</strong> Prevención de fraudes, seguridad de la plataforma y protección de los derechos de Tauze Class.</li>\n      <li data-i18n=\"inst_tpl_html_358\"><strong data-i18n=\"inst_tpl_357\">Cumplimiento de Obligación Legal (Art. 7.º, II):</strong> Atención a órdenes judiciales y requerimientos de autoridades competentes.</li>\n      <li data-i18n=\"inst_tpl_html_360\"><strong data-i18n=\"inst_tpl_359\">Consentimiento (Art. 7.º, I):</strong> Envío de comunicaciones de marketing — revocable en cualquier momento sin cargo.</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_361\">5. Compartición de Datos</h2>\n    <p data-i18n=\"inst_tpl_html_363\">Tauze Class <strong data-i18n=\"inst_tpl_362\">no vende, no alquila, no cede ni comercializa</strong> tus datos personales. La compartición ocurre solo en los siguientes supuestos:</p>\n    <ul>\n      <li><strong>Proveedores de Infraestructura:</strong> Supabase (base de datos y autenticación), Render (alojamiento) y Resend (envío de correos).</li>\n      <li><strong>Pagos:</strong> Pagar.me y Stripe, para procesar suscripciones.</li><li><strong>Casas de remates:</strong> si tu puja es la más alta de un lote, pasamos tu nombre, teléfono y correo a la casa de remates o al organizador de ese remate, para confirmar el resultado y coordinar el pago y la entrega.</li>\n      <li><strong>Google:</strong> Inicio de sesión con Google, si eliges usarlo; y Google Analytics y Google AdSense, solo si aceptas las cookies no esenciales.</li>\n      <li data-i18n=\"inst_tpl_html_369\"><strong data-i18n=\"inst_tpl_366\">Autoridades Públicas:</strong> Solo mediante <strong data-i18n=\"inst_tpl_367\">orden judicial expresa</strong>, en los términos del Marco Civil de Internet. Tauze Class <strong data-i18n=\"inst_tpl_368\">no proporciona datos de usuarios de forma espontánea</strong> a ninguna autoridad sin mandato judicial.</li>\n      <li data-i18n=\"inst_tpl_html_371\"><strong data-i18n=\"inst_tpl_370\">Defensa de Derechos:</strong> Para el ejercicio o defensa de derechos de Tauze Class en procesos judiciales o administrativos.</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_372\">6. Transferencia Internacional de Datos</h2>\n    <p data-i18n=\"inst_tpl_html_374\">La infraestructura utiliza servidores de Supabase Inc. (EE. UU.), en los términos del Art. 33, II y V de la LGPD, mediante <strong data-i18n=\"inst_tpl_373\">cláusulas contractuales estándar (SCCs)</strong> que garantizan un nivel de protección equivalente al de la LGPD.</p>\n\n    <h2 data-i18n=\"inst_tpl_375\">7. Conservación y Eliminación de Datos</h2>\n    <ul>\n      <li><strong>Datos de la cuenta:</strong> Se conservan mientras la cuenta esté activa. Después del pedido de eliminación, se eliminan o anonimizan en hasta <strong>90 días</strong>, salvo los que la ley manda conservar.</li>\n      <li data-i18n=\"inst_tpl_html_381\"><strong data-i18n=\"inst_tpl_379\">Registros de acceso:</strong> <strong data-i18n=\"inst_tpl_380\">6 meses</strong> (Art. 15, Marco Civil).</li>\n      \n      <li data-i18n=\"inst_tpl_html_387\"><strong data-i18n=\"inst_tpl_385\">Datos fiscales y contables:</strong> <strong data-i18n=\"inst_tpl_386\">5 años</strong>, conforme a la legislación tributaria.</li>\n    </ul>\n\n    <h2 data-i18n=\"inst_tpl_388\">8. Tus Derechos como Titular (LGPD, Art. 18)</h2>\n    <p data-i18n=\"inst_tpl_html_393\">En cualquier momento, podés solicitar: confirmación del tratamiento; acceso, corrección o eliminación de tus datos; portabilidad; revocación del consentimiento. Enviá tu solicitud a <a href=\"mailto:privacidade@tauzeclass.com.br\" data-i18n=\"inst_tpl_389\">privacidade@tauzeclass.com.br</a>. Responderemos en hasta <strong data-i18n=\"inst_tpl_390\">15 días</strong>. También podés presentar una petición ante la <strong data-i18n=\"inst_tpl_391\">ANPD</strong> en <a href=\"https://www.gov.br/anpd\" target=\"_blank\" rel=\"noopener\" data-i18n=\"inst_tpl_392\">www.gov.br/anpd</a>.</p>\n\n    <h2 data-i18n=\"inst_tpl_394\">9. Seguridad de los Datos y Notificación de Incidentes</h2>\n    <p data-i18n=\"inst_tpl_html_397\">Adoptamos medidas técnicas proporcionales al riesgo: cifrado TLS/HTTPS en tránsito, RBAC (control de acceso basado en roles) y monitoreo de accesos. En caso de un incidente relevante, notificaremos a la ANPD y a los titulares afectados <strong data-i18n=\"inst_tpl_395\">en hasta 72 horas</strong> (Art. 48, LGPD). Tauze Class <strong data-i18n=\"inst_tpl_396\">no se responsabiliza</strong> por daños causados por ataques de hackers, phishing dirigido al usuario u otras amenazas externas no atribuibles a una falla técnica comprobada de la empresa.</p>\n\n    <h2 data-i18n=\"inst_tpl_398\">10. Cambios en esta Política</h2>\n    <p data-i18n=\"inst_tpl_html_400\">Los cambios relevantes serán comunicados con una antelación mínima de <strong data-i18n=\"inst_tpl_399\">10 días</strong>. El uso continuado después de la fecha de vigencia implica la aceptación de la nueva versión.</p>","group_name_es":"Políticas"},
{"id":"sobre","title":"Sobre Nós","subtitle":"A maior vitrine digital do agronegócio no Mercosul.","group_name":"A Empresa","icon_name":"info","content":"<p style=\"font-size:1rem;line-height:1.7;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_html_160\">O <strong data-i18n=\"inst_tpl_159\">Tauze Class</strong> nasceu da visão de que o agronegócio merecia uma plataforma digital de classificados tão robusta quanto o próprio setor — moderno, ágil e conectado ao ritmo do campo.</p>\r\n\r\n<div class=\"inst-grid-4\">\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_161\">🌎</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_162\">Cobertura Mercosul</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_163\">🌾</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_164\">Agropecuária Especializada</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_165\">⚡</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_166\">Publicação em Minutos</div></div>\r\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_167\">🔒</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_168\">Plataforma Segura</div></div>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_169\">Nossa Missão</h2>\r\n<p data-i18n=\"inst_tpl_170\">Conectar produtores rurais, criadores, agricultores e empresários do agronegócio a compradores qualificados, por meio de uma plataforma de classificados digital, rápida, acessível e transparente — sem burocracia, sem intermediários e sem fronteiras dentro do Mercosul.</p>\r\n\r\n<h2 data-i18n=\"inst_tpl_171\">Nossa Visão</h2>\r\n<p data-i18n=\"inst_tpl_172\">Ser a referência número um em classificados digitais do agronegócio no Mercosul, levando tecnologia de ponta e liquidez de mercado ao produtor rural, do grande fazendeiro ao pequeno criador familiar.</p>\r\n\r\n<h2 data-i18n=\"inst_tpl_173\">Nossos Valores</h2>\r\n<div class=\"inst-grid-2x2\">\r\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_174\">🤝 Transparência</h3><p data-i18n=\"inst_tpl_175\">Operamos como mural de classificados. Não participamos das negociações e somos claros sobre o que somos e o que não somos.</p></div>\r\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_176\">🌿 Compromisso com o Campo</h3><p data-i18n=\"inst_tpl_177\">Desenvolvemos funcionalidades pensadas para a realidade do produtor rural brasileiro e do Mercosul.</p></div>\r\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_178\">⚡ Tecnologia Acessível</h3><p data-i18n=\"inst_tpl_179\">Interface simples e rápida, que funciona bem mesmo em conexões rurais de baixa velocidade.</p></div>\r\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_180\">🔒 Responsabilidade Legal</h3><p data-i18n=\"inst_tpl_181\">Operamos em conformidade com o Marco Civil da Internet, LGPD e demais normas do setor agropecuário.</p></div>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_182\">O que Fazemos — e o que Não Fazemos</h2>\r\n<p data-i18n=\"inst_tpl_html_185\">O Tauze Class é uma <strong data-i18n=\"inst_tpl_183\">ferramenta tecnológica de publicação de anúncios classificados</strong>. Funcionamos como um <em data-i18n=\"inst_tpl_184\">mural de avisos digital</em>:</p>\r\n<ul>\r\n  <li data-i18n=\"inst_tpl_186\">✅ Oferecemos espaço para publicação de anúncios do setor agropecuário;</li>\r\n  <li data-i18n=\"inst_tpl_187\">✅ Conectamos anunciantes e interessados;</li>\r\n  <li data-i18n=\"inst_tpl_188\">✅ Moderamos anúncios que violem nossas diretrizes e a legislação.</li>\r\n</ul>\r\n\r\n<div class=\"sobre-disclaimer\" data-i18n=\"inst_tpl_html_190\">\r\n  ⚠️ <strong data-i18n=\"inst_tpl_189\">O Tauze Class não é</strong> vendedor, intermediário financeiro, garantidor de transações ou responsável pelo conteúdo publicado por terceiros. Toda negociação é de responsabilidade exclusiva das partes envolvidas, e cada anúncio é de responsabilidade de quem o publica.\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_191\">Tecnologia</h2>\r\n<p data-i18n=\"inst_tpl_192\">A plataforma é desenvolvida com tecnologias modernas de cloud computing, hospedada em infraestrutura segura com certificação de dados (Supabase), garantindo alta disponibilidade e proteção de dados em conformidade com a LGPD.</p>\r\n\r\n<h2 data-i18n=\"inst_tpl_193\">Localização</h2>\r\n<p data-i18n=\"inst_tpl_html_194\">📍 Tauze Class — Belo Horizonte, Minas Gerais, Brasil.<br>Foro de eleição: Comarca de Belo Horizonte/MG.</p>","order_idx":1,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-26 22:04:44.105929+00","title_es":"Sobre Nosotros","subtitle_es":"La mayor vitrina digital del agronegocio en el Mercosur.","content_es":"<p style=\"font-size:1rem;line-height:1.7;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_html_160\">El <strong data-i18n=\"inst_tpl_159\">Tauze Class</strong> nació de la visión de que el agronegocio merecía una plataforma digital de clasificados tan robusta como el propio sector — moderna, ágil y conectada al ritmo del campo.</p>\n\n<div class=\"inst-grid-4\">\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_161\">🌎</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_162\">Cobertura Mercosur</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_163\">🌾</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_164\">Agropecuaria Especializada</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_165\">⚡</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_166\">Publicación en Minutos</div></div>\n  <div class=\"inst-stat-card\"><div class=\"stat-num\" data-i18n=\"inst_tpl_167\">🔒</div><div class=\"stat-lbl\" data-i18n=\"inst_tpl_168\">Plataforma Segura</div></div>\n</div>\n\n<h2 data-i18n=\"inst_tpl_169\">Nuestra Misión</h2>\n<p data-i18n=\"inst_tpl_170\">Conectar productores rurales, criadores, agricultores y empresarios del agronegocio con compradores calificados, a través de una plataforma de clasificados digital, rápida, accesible y transparente — sin burocracia, sin intermediarios y sin fronteras dentro del Mercosur.</p>\n\n<h2 data-i18n=\"inst_tpl_171\">Nuestra Visión</h2>\n<p data-i18n=\"inst_tpl_172\">Ser la referencia número uno en clasificados digitales del agronegocio en el Mercosur, llevando tecnología de punta y liquidez de mercado al productor rural, desde el gran estanciero hasta el pequeño criador familiar.</p>\n\n<h2 data-i18n=\"inst_tpl_173\">Nuestros Valores</h2>\n<div class=\"inst-grid-2x2\">\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_174\">🤝 Transparencia</h3><p data-i18n=\"inst_tpl_175\">Operamos como un mural de clasificados. No participamos en las negociaciones y somos claros sobre lo que somos y lo que no somos.</p></div>\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_176\">🌿 Compromiso con el Campo</h3><p data-i18n=\"inst_tpl_177\">Desarrollamos funcionalidades pensadas para la realidad del productor rural brasileño y del Mercosur.</p></div>\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_178\">⚡ Tecnología Accesible</h3><p data-i18n=\"inst_tpl_179\">Interfaz simple y rápida, que funciona bien incluso en conexiones rurales de baja velocidad.</p></div>\n  <div class=\"sobre-value\"><h3 data-i18n=\"inst_tpl_180\">🔒 Responsabilidad Legal</h3><p data-i18n=\"inst_tpl_181\">Operamos en conformidad con el Marco Civil de Internet, la LGPD y demás normas del sector agropecuario.</p></div>\n</div>\n\n<h2 data-i18n=\"inst_tpl_182\">Qué Hacemos — y qué No Hacemos</h2>\n<p data-i18n=\"inst_tpl_html_185\">El Tauze Class es una <strong data-i18n=\"inst_tpl_183\">herramienta tecnológica de publicación de anuncios clasificados</strong>. Funcionamos como un <em data-i18n=\"inst_tpl_184\">mural de avisos digital</em>:</p>\n<ul>\n  <li data-i18n=\"inst_tpl_186\">✅ Ofrecemos espacio para la publicación de anuncios del sector agropecuario;</li>\n  <li data-i18n=\"inst_tpl_187\">✅ Conectamos anunciantes e interesados;</li>\n  <li data-i18n=\"inst_tpl_188\">✅ Moderamos anuncios que violen nuestras directrices y la legislación.</li>\n</ul>\n\n<div class=\"sobre-disclaimer\" data-i18n=\"inst_tpl_html_190\">\n  ⚠️ <strong data-i18n=\"inst_tpl_189\">Tauze Class no es</strong> vendedor, intermediario financiero, garante de transacciones ni responsable por el contenido publicado por terceros. Toda negociación es de responsabilidad exclusiva de las partes involucradas, y cada anuncio es responsabilidad de quien lo publica.\n</div>\n\n<h2 data-i18n=\"inst_tpl_191\">Tecnología</h2>\n<p data-i18n=\"inst_tpl_192\">La plataforma está desarrollada con tecnologías modernas de cloud computing, alojada en infraestructura segura con certificación de datos (Supabase), garantizando alta disponibilidad y protección de datos en conformidad con la LGPD.</p>\n\n<h2 data-i18n=\"inst_tpl_193\">Ubicación</h2>\n<p data-i18n=\"inst_tpl_html_194\">📍 Tauze Class — Belo Horizonte, Minas Gerais, Brasil.<br>Fuero de elección: Comarca de Belo Horizonte/MG.</p>","group_name_es":"La Empresa"},
{"id":"termos","title":"Termos de Uso","subtitle":"Leia com atenção antes de utilizar a plataforma.","group_name":"Políticas","icon_name":"file-text","content":"<p style=\"background:rgba(234,179,8,.07);border-left:4px solid #ca8a04;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#713f12;font-size:.9375rem;margin-bottom:2rem\"><strong>Versão 3.1</strong>, publicada em 28/12/2026. Para quem já tinha conta, vale a partir de 07/01/2027.<br><strong>Resumo:</strong> o Tauze Class é um site de classificados. Cada anúncio é de responsabilidade de quem o publica, e a negociação é feita diretamente entre comprador e vendedor.</p>\n<h2>1. Quem somos</h2>\n<p>O Tauze Class é um site de classificados do agronegócio. Contato: <a href=\"mailto:contato@tauzeclass.com.br\">contato@tauzeclass.com.br</a>. Ao criar conta, anunciar, dar lances ou contratar um plano, você concorda com estes Termos.</p>\n<h2>2. O que fazemos e o que não fazemos</h2>\n<p>Publicamos anúncios feitos por terceiros e oferecemos planos pagos a quem anuncia. A negociação, o pagamento, a entrega e os documentos são combinados diretamente entre comprador e vendedor, fora do site.</p>\n<p>O Tauze Class não é vendedor, comprador, corretor, leiloeiro, transportador, representante nem fiador de nenhuma das partes. Não recebemos o valor das vendas, não cobramos comissão sobre elas e não oferecemos garantia, seguro, custódia de valores ou entrega.</p>\n<h2>3. Responsabilidade pelos anúncios</h2>\n<p>O anunciante é o único responsável pelo anúncio: textos, fotos, preço, origem, qualidade, estado sanitário, documentos e legalidade do que oferece.</p>\n<p>Nos limites da lei, o Tauze Class não responde por:</p>\n<ul><li>conteúdo, veracidade ou legalidade dos anúncios de terceiros;</li><li>existência, qualidade, procedência, entrega ou defeito do que foi anunciado;</li><li>falta de pagamento, desistência, golpe, fraude ou qualquer descumprimento entre usuários;</li><li>prejuízos decorrentes de negociação feita entre usuários.</li></ul>\n<h2>4. Análise dos anúncios e selo de verificado</h2>\n<p>Analisamos os anúncios antes da publicação para barrar o que contraria estas regras. A análise se baseia no que o anunciante informa. Ela não é vistoria, não confirma que o produto existe e não representa garantia nem recomendação do Tauze Class.</p>\n<p>O selo de verificado indica apenas que conferimos a identidade do anunciante na data da verificação. Ele não garante a conduta do anunciante, o produto ou o negócio.</p>\n<h2>5. Cuidados de quem compra</h2>\n<p>Antes de pagar, veja o animal ou produto pessoalmente, confirme a identidade do vendedor e peça os documentos, como nota fiscal e, para animais, a GTA. Desconfie de preço muito baixo e de pedido de pagamento antecipado. Em caso de golpe, registre boletim de ocorrência e denuncie o anúncio.</p>\n<h2>6. Quem pode usar</h2>\n<p>Para criar conta e anunciar é preciso ter 18 anos ou mais e capacidade para contratar, ou representar legalmente a empresa anunciante. Os dados do cadastro devem ser verdadeiros. Cada pessoa cuida da própria senha.</p>\n<h2>7. O que não pode ser anunciado</h2>\n<ul><li>agrotóxicos e defensivos proibidos, falsificados ou sem registro no MAPA (Lei nº 14.785/2023);</li><li>medicamentos veterinários e vacinas proibidos, falsificados ou sem registro;</li><li>animais silvestres sem autorização do órgão ambiental;</li><li>animais doentes ou sem condições sanitárias de venda;</li><li>itens roubados, falsificados, contrabandeados ou sem origem comprovada;</li><li>armas, munições, explosivos e drogas;</li><li>conteúdo ofensivo, discriminatório ou que use imagens e marcas de terceiros sem autorização;</li><li>qualquer item cuja venda seja proibida por lei.</li></ul>\n<p>Quem anuncia defensivos, medicamentos ou vacinas declara que o produto tem registro e que está autorizado a vendê-lo, e deve exigir a receita ou autorização quando a lei pedir. Essa responsabilidade é só do anunciante.</p>\n<h2>8. Retirada de anúncios, suspensão e recurso</h2>\n<p>Podemos recusar, pausar ou retirar anúncios e suspender contas que contrariem estas regras ou a lei. O usuário pode pedir revisão em até 5 dias úteis pelo e-mail <a href=\"mailto:seguranca@tauzeclass.com.br\">seguranca@tauzeclass.com.br</a>.</p>\n<p>Qualquer pessoa pode denunciar um anúncio pelo botão \"Denunciar\". Analisamos as denúncias e retiramos o conteúdo irregular conforme estas regras, a legislação e as decisões judiciais em vigor.</p>\n<h2>9. Planos pagos</h2>\n<p>Os planos dão direito a mais anúncios e recursos de divulgação. Não garantem visitas, contatos nem vendas. Preço, limites e recursos aparecem na página Planos antes da contratação.</p>\n<ul><li><strong>Cobrança:</strong> no cartão de crédito, com renovação automática no fim de cada período, mensal ou anual.</li><li><strong>Promoção:</strong> quem contrata com desconto no primeiro período recebe um e-mail antes da primeira cobrança com o preço normal: 7 dias antes no plano mensal e 30 dias antes no anual.</li><li><strong>Cancelamento:</strong> a qualquer momento, no painel, aba Assinatura, sem multa. O plano continua até o fim do período já pago.</li><li><strong>Desistência em 7 dias:</strong> quem contratou pela internet pode desistir em até 7 dias da contratação e receber de volta o valor pago. Basta pedir pelo e-mail contato@tauzeclass.com.br.</li><li><strong>Fim do plano:</strong> a conta volta ao limite do plano Grátis. Os anúncios acima do limite são pausados depois de 7 dias.</li></ul>\n<h2>10. Leilões e lances</h2>\n<p>Os leilões exibidos no site são organizados e conduzidos por terceiros: a leiloeira ou o organizador do evento. O Tauze Class divulga o leilão e registra os lances feitos pelo site. Não é leiloeiro e, nos limites da lei, não responde pelos lotes, pelo resultado, pelo pagamento, pela entrega nem pelos documentos.</p>\n<ul><li>Para dar lances é preciso ter conta e e-mail confirmado.</li><li>O lance é um compromisso de compra pelo valor confirmado. Confira o lote, os documentos e as regras do leilão antes.</li><li>O maior lance registrado no site não garante a compra do lote. O resultado depende da confirmação da leiloeira, que pode receber lances por outros meios.</li><li>Pagamento, comissão da leiloeira, transporte e entrega são tratados com a leiloeira ou o vendedor.</li><li>Se o seu lance for o maior quando o leilão terminar, passamos seu nome, telefone e e-mail à leiloeira ou ao organizador, para confirmar o resultado e combinar pagamento e entrega. Os dados de quem não deu o maior lance não são repassados.</li><li>Falhas de conexão podem impedir ou atrasar um lance.</li></ul>\n<h2>11. Conteúdo enviado e marca</h2>\n<p>O anunciante autoriza o Tauze Class a exibir textos, fotos e vídeos do anúncio no site e em sua divulgação enquanto o anúncio estiver ativo. A marca, o design e o código do site pertencem ao Tauze Class.</p>\n<h2>12. Ressarcimento</h2>\n<p>Se o Tauze Class for cobrado, multado ou condenado por causa de anúncio, lance ou conduta de um usuário, poderá exigir dele o ressarcimento dos valores pagos, incluindo despesas com advogado. Essa obrigação continua depois do encerramento da conta.</p>\n<h2>13. Funcionamento do site e limite de responsabilidade</h2>\n<p>Trabalhamos para manter o site no ar, mas pode haver interrupções para manutenção ou por falhas de terceiros. Isso não afasta os direitos do assinante sobre o plano que pagou.</p>\n<p>Nos limites da lei, a responsabilidade do Tauze Class perante um usuário não passa do valor que ele pagou ao site nos 12 meses anteriores ao fato.</p>\n<h2>14. Mudanças nestes Termos</h2>\n<p>Avisamos mudanças importantes com pelo menos 10 dias de antecedência, por e-mail ou aviso no site.</p>\n<h2>15. Lei e foro</h2>\n<p>Aplica-se a lei brasileira. Fica eleito o foro de Belo Horizonte, MG, respeitado o direito do consumidor de usar o foro do seu domicílio.</p>","order_idx":1,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-12-28 10:24:26.795846+00","title_es":"Términos de Uso","subtitle_es":"Lea con atención antes de utilizar la plataforma.","content_es":"<p style=\"background:rgba(234,179,8,.07);border-left:4px solid #ca8a04;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#713f12;font-size:.9375rem;margin-bottom:2rem\"><strong>Versión 3.1</strong>, publicada el 28/12/2026. Para quienes ya tenían cuenta, rige a partir del 07/01/2027.<br><strong>Resumen:</strong> Tauze Class es un sitio de clasificados. Cada anuncio es responsabilidad de quien lo publica, y la negociación se hace directamente entre comprador y vendedor.</p>\n<h2>1. Quiénes somos</h2>\n<p>Tauze Class es un sitio de clasificados del agro. Contacto: <a href=\"mailto:contato@tauzeclass.com.br\">contato@tauzeclass.com.br</a>. Al crear una cuenta, anunciar, pujar o contratar un plan, aceptás estos Términos.</p>\n<h2>2. Qué hacemos y qué no hacemos</h2>\n<p>Publicamos anuncios hechos por terceros y ofrecemos planes pagos a quienes anuncian. La negociación, el pago, la entrega y los documentos se acuerdan directamente entre comprador y vendedor, fuera del sitio.</p>\n<p>Tauze Class no es vendedor, comprador, corredor, rematador, transportista, representante ni fiador de ninguna de las partes. No recibimos el valor de las ventas, no cobramos comisión sobre ellas y no ofrecemos garantía, seguro, custodia de valores ni entrega.</p>\n<h2>3. Responsabilidad por los anuncios</h2>\n<p>El anunciante es el único responsable del anuncio: textos, fotos, precio, origen, calidad, estado sanitario, documentos y legalidad de lo que ofrece.</p>\n<p>Dentro de los límites de la ley, Tauze Class no responde por:</p>\n<ul><li>el contenido, la veracidad o la legalidad de los anuncios de terceros;</li><li>la existencia, calidad, procedencia, entrega o defectos de lo anunciado;</li><li>la falta de pago, el desistimiento, la estafa, el fraude o cualquier incumplimiento entre usuarios;</li><li>los perjuicios derivados de negociaciones entre usuarios.</li></ul>\n<h2>4. Revisión de los anuncios e insignia de verificado</h2>\n<p>Revisamos los anuncios antes de publicarlos para frenar lo que va contra estas reglas. La revisión se basa en lo que informa el anunciante. No es una inspección, no confirma que el producto exista y no representa garantía ni recomendación de Tauze Class.</p>\n<p>La insignia de verificado indica solamente que comprobamos la identidad del anunciante en la fecha de la verificación. No garantiza la conducta del anunciante, el producto ni el negocio.</p>\n<h2>5. Cuidados de quien compra</h2>\n<p>Antes de pagar, mirá el animal o producto en persona, confirmá la identidad del vendedor y pedí los documentos, como la factura y, para animales, la guía de tránsito. Desconfiá de precios muy bajos y de pedidos de pago por adelantado. En caso de estafa, hacé la denuncia policial y denunciá el anuncio.</p>\n<h2>6. Quién puede usar el sitio</h2>\n<p>Para crear una cuenta y anunciar hay que tener 18 años o más y capacidad para contratar, o representar legalmente a la empresa anunciante. Los datos del registro deben ser verdaderos. Cada persona cuida su propia contraseña.</p>\n<h2>7. Qué no se puede anunciar</h2>\n<ul><li>agroquímicos prohibidos, falsificados o sin registro ante el MAPA (Ley n.º 14.785/2023 de Brasil);</li><li>medicamentos veterinarios y vacunas prohibidos, falsificados o sin registro;</li><li>animales silvestres sin autorización del organismo ambiental;</li><li>animales enfermos o sin condiciones sanitarias de venta;</li><li>artículos robados, falsificados, de contrabando o sin origen comprobado;</li><li>armas, municiones, explosivos y drogas;</li><li>contenido ofensivo, discriminatorio o que use imágenes y marcas de terceros sin autorización;</li><li>cualquier artículo cuya venta esté prohibida por ley.</li></ul>\n<p>Quien anuncia agroquímicos, medicamentos o vacunas declara que el producto tiene registro y que está autorizado a venderlo, y debe exigir la receta o autorización cuando la ley lo pida. Esa responsabilidad es solo del anunciante.</p>\n<h2>8. Retiro de anuncios, suspensión y recurso</h2>\n<p>Podemos rechazar, pausar o retirar anuncios y suspender cuentas que vayan contra estas reglas o la ley. El usuario puede pedir una revisión dentro de los 5 días hábiles al correo <a href=\"mailto:seguranca@tauzeclass.com.br\">seguranca@tauzeclass.com.br</a>.</p>\n<p>Cualquier persona puede denunciar un anuncio con el botón \"Denunciar\". Analizamos las denuncias y retiramos el contenido irregular según estas reglas, la legislación y las decisiones judiciales vigentes.</p>\n<h2>9. Planes pagos</h2>\n<p>Los planes dan derecho a más anuncios y recursos de difusión. No garantizan visitas, contactos ni ventas. El precio, los límites y los recursos aparecen en la página Planes antes de contratar.</p>\n<ul><li><strong>Cobro:</strong> con tarjeta de crédito, con renovación automática al final de cada período, mensual o anual.</li><li><strong>Promoción:</strong> quien contrata con descuento en el primer período recibe un correo antes del primer cobro con el precio normal: 7 días antes en el plan mensual y 30 días antes en el anual.</li><li><strong>Cancelación:</strong> en cualquier momento, en el panel, pestaña Suscripción, sin multa. El plan sigue hasta el final del período ya pagado.</li><li><strong>Arrepentimiento en 7 días:</strong> quien contrató por internet puede desistir dentro de los 7 días de la contratación y recibir de vuelta lo pagado. Alcanza con pedirlo a contato@tauzeclass.com.br.</li><li><strong>Fin del plan:</strong> la cuenta vuelve al límite del plan Gratis. Los anuncios por encima del límite se pausan después de 7 días.</li></ul>\n<h2>10. Remates y pujas</h2>\n<p>Los remates que se muestran en el sitio son organizados y conducidos por terceros: la casa de remates o el organizador del evento. Tauze Class publica el remate y registra las pujas hechas en el sitio. No es rematador y, dentro de los límites de la ley, no responde por los lotes, el resultado, el pago, la entrega ni los documentos.</p>\n<ul><li>Para pujar hay que tener cuenta y correo confirmado.</li><li>La puja es un compromiso de compra por el valor confirmado. Revisá antes el lote, los documentos y las reglas del remate.</li><li>La puja más alta registrada en el sitio no garantiza la compra del lote. El resultado depende de la confirmación de la casa de remates, que puede recibir pujas por otros medios.</li><li>El pago, la comisión de la casa de remates, el transporte y la entrega se tratan con la casa de remates o el vendedor.</li><li>Si tu puja es la más alta cuando termina el remate, pasamos tu nombre, teléfono y correo a la casa de remates o al organizador, para confirmar el resultado y coordinar el pago y la entrega. No se pasan los datos de quienes no hicieron la puja más alta.</li><li>Las fallas de conexión pueden impedir o demorar una puja.</li></ul>\n<h2>11. Contenido enviado y marca</h2>\n<p>El anunciante autoriza a Tauze Class a mostrar textos, fotos y videos del anuncio en el sitio y en su difusión mientras el anuncio esté activo. La marca, el diseño y el código del sitio pertenecen a Tauze Class.</p>\n<h2>12. Resarcimiento</h2>\n<p>Si Tauze Class recibe un reclamo, una multa o una condena por un anuncio, una puja o la conducta de un usuario, podrá exigirle el resarcimiento de lo pagado, incluidos los gastos de abogado. Esta obligación continúa después del cierre de la cuenta.</p>\n<h2>13. Funcionamiento del sitio y límite de responsabilidad</h2>\n<p>Trabajamos para mantener el sitio en línea, pero puede haber interrupciones por mantenimiento o por fallas de terceros. Esto no quita los derechos del suscriptor sobre el plan que pagó.</p>\n<p>Dentro de los límites de la ley, la responsabilidad de Tauze Class ante un usuario no supera lo que ese usuario pagó al sitio en los 12 meses anteriores al hecho.</p>\n<h2>14. Cambios en estos Términos</h2>\n<p>Avisamos los cambios importantes con al menos 10 días de anticipación, por correo o con un aviso en el sitio.</p>\n<h2>15. Ley y jurisdicción</h2>\n<p>Se aplica la ley brasileña. Se elige la jurisdicción de Belo Horizonte, MG, Brasil, respetando el derecho del consumidor a usar la de su domicilio.</p>","group_name_es":"Políticas"},
{"id":"trabalhe-conosco","title":"Trabalhe Conosco","subtitle":"Junte-se à revolução digital do Agro.","group_name":"A Empresa","icon_name":"briefcase","content":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_html_196\">Somos uma startup do agronegócio digital em crescimento acelerado no Mercosul. Se você é apaixonado por tecnologia <em data-i18n=\"inst_tpl_195\">e</em> pelo campo, este é o seu lugar.</p>\r\n\r\n<h2 data-i18n=\"inst_tpl_197\">Nossa Cultura</h2>\r\n<div class=\"inst-grid-4\">\r\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_198\">🌾</div><h3 data-i18n=\"inst_tpl_199\">Propósito Real</h3><p data-i18n=\"inst_tpl_200\">Trabalho com impacto direto no produtor rural e no agronegócio brasileiro.</p></div>\r\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_201\">🚀</div><h3 data-i18n=\"inst_tpl_202\">Ambiente Ágil</h3><p data-i18n=\"inst_tpl_203\">Times pequenos, decisões rápidas e responsabilidade sobre os resultados.</p></div>\r\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_204\">🏠</div><h3 data-i18n=\"inst_tpl_205\">Remoto Friendly</h3><p data-i18n=\"inst_tpl_206\">Cultura de trabalho flexível com encontros presenciais periódicos.</p></div>\r\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_207\">📈</div><h3 data-i18n=\"inst_tpl_208\">Crescimento</h3><p data-i18n=\"inst_tpl_209\">Ambiente propício para aprender, liderar e crescer junto com a empresa.</p></div>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_210\">Vagas em Aberto</h2>\r\n<div class=\"vagas-grid\">\r\n  <div class=\"vaga-card\">\r\n    <div class=\"vaga-info\">\r\n      <h3 data-i18n=\"inst_tpl_211\">Desenvolvedor(a) Full Stack</h3>\r\n      <p data-i18n=\"inst_tpl_212\">Responsável pelo desenvolvimento e manutenção da plataforma web. Supabase, JavaScript, HTML/CSS.</p>\r\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_213\">Full Stack</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_214\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_215\">PJ</span></div>\r\n    </div>\r\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Full Stack\" class=\"vaga-btn\" data-i18n=\"inst_tpl_216\">Candidatar</a>\r\n  </div>\r\n  <div class=\"vaga-card\">\r\n    <div class=\"vaga-info\">\r\n      <h3 data-i18n=\"inst_tpl_217\">Moderador(a) de Conteúdo</h3>\r\n      <p data-i18n=\"inst_tpl_218\">Análise e moderação de anúncios, atendimento a denúncias e suporte ao usuário. Conhecimento em agronegócio é diferencial.</p>\r\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_219\">Moderação</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_220\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_221\">PJ</span></div>\r\n    </div>\r\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Moderador\" class=\"vaga-btn\" data-i18n=\"inst_tpl_222\">Candidatar</a>\r\n  </div>\r\n  <div class=\"vaga-card\">\r\n    <div class=\"vaga-info\">\r\n      <h3 data-i18n=\"inst_tpl_223\">Especialista em Agronegócio</h3>\r\n      <p data-i18n=\"inst_tpl_224\">Apoio na curadoria de categorias, nomenclaturas e validação de conteúdo técnico do setor rural.</p>\r\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_225\">Agro</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_226\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_227\">PJ</span></div>\r\n    </div>\r\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Agronegócio\" class=\"vaga-btn\" data-i18n=\"inst_tpl_228\">Candidatar</a>\r\n  </div>\r\n</div>\r\n\r\n<h2 data-i18n=\"inst_tpl_229\">Não achou sua vaga?</h2>\r\n<p data-i18n=\"inst_tpl_html_232\">Estamos sempre em busca de talentos excepcionais. Envie seu currículo para <a href=\"mailto:vagas@tauzeclass.com.br\"><strong data-i18n=\"inst_tpl_230\">vagas@tauzeclass.com.br</strong></a> com o assunto <em data-i18n=\"inst_tpl_231\">\"Candidatura Espontânea — [sua área]\"</em>. Guardamos seu perfil para futuras oportunidades.</p>\r\n\r\n<div style=\"background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:12px;padding:1.25rem;margin-top:1.5rem;font-size:.875rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_html_234\">\r\n  ℹ️ O Tauze Class é uma empresa comprometida com a <strong data-i18n=\"inst_tpl_233\">diversidade e inclusão</strong>. Todas as vagas são abertas a candidatos independentemente de gênero, raça, orientação sexual, deficiência ou qualquer outra característica protegida por lei.\r\n</div>","order_idx":2,"created_at":"2026-07-24 09:29:56.624982+00","updated_at":"2026-09-01 23:35:15.454+00","title_es":"Trabaja con Nosotros","subtitle_es":"Únete a la revolución digital del Agro.","content_es":"<p style=\"font-size:1rem;color:var(--clr-text-muted,#374151)\" data-i18n=\"inst_tpl_html_196\">Somos una startup del agronegocio digital en crecimiento acelerado en el Mercosur. Si sos apasionado por la tecnología <em data-i18n=\"inst_tpl_195\">y</em> por el campo, este es tu lugar.</p>\n\n<h2 data-i18n=\"inst_tpl_197\">Nuestra Cultura</h2>\n<div class=\"inst-grid-4\">\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_198\">🌾</div><h3 data-i18n=\"inst_tpl_199\">Propósito Real</h3><p data-i18n=\"inst_tpl_200\">Trabajo con impacto directo en el productor rural y en el agronegocio brasileño.</p></div>\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_201\">🚀</div><h3 data-i18n=\"inst_tpl_202\">Ambiente Ágil</h3><p data-i18n=\"inst_tpl_203\">Equipos pequeños, decisiones rápidas y responsabilidad sobre los resultados.</p></div>\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_204\">🏠</div><h3 data-i18n=\"inst_tpl_205\">Remoto Friendly</h3><p data-i18n=\"inst_tpl_206\">Cultura de trabajo flexible con encuentros presenciales periódicos.</p></div>\n  <div class=\"inst-card\" style=\"text-align:center\"><div class=\"card-icon\" data-i18n=\"inst_tpl_207\">📈</div><h3 data-i18n=\"inst_tpl_208\">Crecimiento</h3><p data-i18n=\"inst_tpl_209\">Ambiente propicio para aprender, liderar y crecer junto con la empresa.</p></div>\n</div>\n\n<h2 data-i18n=\"inst_tpl_210\">Vacantes Abiertas</h2>\n<div class=\"vagas-grid\">\n  <div class=\"vaga-card\">\n    <div class=\"vaga-info\">\n      <h3 data-i18n=\"inst_tpl_211\">Desarrollador(a) Full Stack</h3>\n      <p data-i18n=\"inst_tpl_212\">Responsable del desarrollo y mantenimiento de la plataforma web. Supabase, JavaScript, HTML/CSS.</p>\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_213\">Full Stack</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_214\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_215\">Independiente</span></div>\n    </div>\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Full Stack\" class=\"vaga-btn\" data-i18n=\"inst_tpl_216\">Postularme</a>\n  </div>\n  <div class=\"vaga-card\">\n    <div class=\"vaga-info\">\n      <h3 data-i18n=\"inst_tpl_217\">Moderador(a) de Contenido</h3>\n      <p data-i18n=\"inst_tpl_218\">Análisis y moderación de anuncios, atención de denuncias y soporte al usuario. Conocimiento en agronegocio es un diferencial.</p>\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_219\">Moderación</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_220\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_221\">Independiente</span></div>\n    </div>\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Moderador\" class=\"vaga-btn\" data-i18n=\"inst_tpl_222\">Postularme</a>\n  </div>\n  <div class=\"vaga-card\">\n    <div class=\"vaga-info\">\n      <h3 data-i18n=\"inst_tpl_223\">Especialista en Agronegocio</h3>\n      <p data-i18n=\"inst_tpl_224\">Apoyo en la curaduría de categorías, nomenclaturas y validación de contenido técnico del sector rural.</p>\n      <div class=\"vaga-tags\"><span class=\"vaga-tag\" data-i18n=\"inst_tpl_225\">Agro</span><span class=\"vaga-tag remote\" data-i18n=\"inst_tpl_226\">Remoto</span><span class=\"vaga-tag pj\" data-i18n=\"inst_tpl_227\">Independiente</span></div>\n    </div>\n    <a href=\"mailto:vagas@tauzeclass.com.br?subject=Candidatura - Agronegócio\" class=\"vaga-btn\" data-i18n=\"inst_tpl_228\">Postularme</a>\n  </div>\n</div>\n\n<h2 data-i18n=\"inst_tpl_229\">¿No encontraste tu vacante?</h2>\n<p data-i18n=\"inst_tpl_html_232\">Siempre estamos en búsqueda de talentos excepcionales. Envía tu currículum a <a href=\"mailto:vagas@tauzeclass.com.br\"><strong data-i18n=\"inst_tpl_230\">vagas@tauzeclass.com.br</strong></a> con el asunto <em data-i18n=\"inst_tpl_231\">\"Candidatura Espontánea — [tu área]\"</em>. Guardamos tu perfil para futuras oportunidades.</p>\n\n<div style=\"background:var(--clr-surface-alt,#f9fafb);border:1px solid var(--clr-border,#e5e7eb);border-radius:12px;padding:1.25rem;margin-top:1.5rem;font-size:.875rem;color:var(--clr-text-muted,#6b7280)\" data-i18n=\"inst_tpl_html_234\">\n  ℹ️ El Tauze Class es una empresa comprometida con la <strong data-i18n=\"inst_tpl_233\">diversidad e inclusión</strong>. Todas las vacantes están abiertas a candidatos independientemente de género, raza, orientación sexual, discapacidad o cualquier otra característica protegida por la ley.\n</div>","group_name_es":"La Empresa"}]');

-- ─── funções ───
CREATE OR REPLACE FUNCTION public.activate_subscription(p_tx_id uuid, p_payment_id text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tx RECORD;
  v_plan RECORD;
  v_plan_slug TEXT;
  v_updated_id UUID;
BEGIN
  -- Atomicity: Lock and update ONLY if not already approved
  UPDATE transactions
  SET status = 'approved', payment_id = p_payment_id
  WHERE id = p_tx_id AND status != 'approved'
  RETURNING * INTO v_tx;

  IF NOT FOUND THEN
    RETURN NULL; -- Já foi processado ou não existe
  END IF;

  IF v_tx.plan_type = 'subscription' AND v_tx.notes IS NOT NULL THEN
    -- Busca o plano
    SELECT * INTO v_plan
    FROM plans
    WHERE id = v_tx.notes::uuid;

    IF v_plan.id IS NOT NULL THEN
      -- Determina o slug do plano com base no nome
      v_plan_slug := LOWER(COALESCE(v_plan.name, v_plan.id::TEXT));
      IF v_plan_slug LIKE '%premium%' THEN
          v_plan_slug := 'premium';
      ELSIF v_plan_slug LIKE '%pro%' THEN
          v_plan_slug := 'pro';
      ELSE
          v_plan_slug := 'basic';
      END IF;

      UPDATE profiles
      SET plan_id = v_plan.id,
          subscription_status = 'active'
      WHERE id = v_tx.user_id;
    END IF;
  ELSIF v_tx.ad_id IS NOT NULL THEN
    UPDATE ads SET featured = true WHERE id = v_tx.ad_id;
  END IF;

  RETURN v_tx.ad_id;
END;
$function$;
revoke all on function public.activate_subscription(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.activate_subscription(uuid,text) to service_role;
CREATE OR REPLACE FUNCTION public.admin_anuncios_acima_do_limite(p_ad_ids uuid[])
 RETURNS TABLE(nome text, ativos bigint, aprovando bigint, maximo integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'Acesso negado' using errcode = '42501'; end if;
  return query
  with alvo as (
    select a.user_id, count(*) n from public.ads a
     where a.id = any(p_ad_ids) and a.status::text <> 'active' group by a.user_id)
  select p.name::text,
         (select count(*) from public.ads x where x.user_id = alvo.user_id and x.status::text = 'active'),
         alvo.n, l.maximo
    from alvo
    left join public.profiles p on p.id = alvo.user_id
    left join public.user_secrets us on us.id = alvo.user_id
    left join public.plans pl on pl.id::text = us.plan_id::text
    cross join lateral (select coalesce(pl.max_ads,
      (select g.max_ads from public.plans g where g.is_active and g.price = 0 order by g.sort_order limit 1)) maximo) l
   where l.maximo is not null
     and (select count(*) from public.ads x where x.user_id = alvo.user_id and x.status::text = 'active') + alvo.n > l.maximo;
end $function$;
revoke all on function public.admin_anuncios_acima_do_limite(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.admin_anuncios_acima_do_limite(uuid[]) to service_role;
grant execute on function public.admin_anuncios_acima_do_limite(uuid[]) to authenticated;
CREATE OR REPLACE FUNCTION public.admin_db_usage()
 RETURNS TABLE(total_bytes bigint, total_rows bigint, tables jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return query
  select
    pg_database_size(current_database()) as total_bytes,
    -- n_live_tup é a estimativa do próprio Postgres (atualizada pelo
    -- autovacuum/analyze), não um count(*) exato em cada tabela — mesma
    -- fonte que pg_stat_user_tables já usa para as linhas por tabela,
    -- então soma sem custo extra de varrer tabela nenhuma.
    (select coalesce(sum(n_live_tup), 0) from pg_stat_user_tables)::bigint as total_rows,
    (
      select coalesce(jsonb_agg(t), '[]'::jsonb)
      from (
        select
          schemaname || '.' || relname as table_name,
          pg_total_relation_size(format('%I.%I', schemaname, relname)) as bytes
        from pg_stat_user_tables
        order by pg_total_relation_size(format('%I.%I', schemaname, relname)) desc
        limit 15
      ) t
    ) as tables;
end;
$function$;
revoke all on function public.admin_db_usage() from public, anon, authenticated, service_role;
grant execute on function public.admin_db_usage() to service_role;
CREATE OR REPLACE FUNCTION public.admin_filtrar_usuarios(p_busca text, p_status text, p_pais text, p_plano text, p_limite integer, p_inicio integer)
 RETURNS TABLE(id uuid, total bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.id, count(*) over ()
    from public.profiles p
    left join public.user_secrets s on s.id = p.id
   where (coalesce(p_busca, '') = ''
          or position(lower(p_busca) in lower(coalesce(p.name, ''))) > 0
          or position(lower(p_busca) in lower(coalesce(s.email, ''))) > 0)
     and (coalesce(p_pais, '') = ''
          or position(lower(p_pais) in lower(coalesce(p.country, ''))) > 0
          or upper(btrim(coalesce(p.country, ''))) = case lower(btrim(p_pais))
               when 'brasil' then 'BR' when 'argentina' then 'AR' when 'uruguai' then 'UY' when 'paraguai' then 'PY' end)
     and (coalesce(p_status, '') = ''
          or (p_status = 'blocked' and s.is_blocked is true)
          or (p_status = 'active' and s.is_blocked is not true))
     and (coalesce(p_plano, '') = ''
          or (p_plano = 'free' and coalesce(s.plan, 'free') = 'free')
          or s.plan = p_plano)
   order by p.created_at desc, p.id
   limit least(greatest(p_limite, 1), 500) offset greatest(p_inicio, 0);
$function$;
revoke all on function public.admin_filtrar_usuarios(text,text,text,text,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_filtrar_usuarios(text,text,text,text,integer,integer) to service_role;
CREATE OR REPLACE FUNCTION public.admin_storage_usage()
 RETURNS TABLE(bucket_id text, bytes bigint, object_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
begin
  return query
  select
    o.bucket_id,
    coalesce(sum((o.metadata->>'size')::bigint), 0)::bigint as bytes,
    count(*)::bigint as object_count
  from storage.objects o
  group by o.bucket_id
  order by bytes desc;
end;
$function$;
revoke all on function public.admin_storage_usage() from public, anon, authenticated, service_role;
grant execute on function public.admin_storage_usage() to service_role;
CREATE OR REPLACE FUNCTION public.ads_search_vector_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  new.search_vector :=
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.title_pt, '') || ' ' || coalesce(new.title_es, ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(replace(coalesce(new.category_id, ''), 'cat-', ''))), 'A') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.description, ''))), 'B') ||
    setweight(to_tsvector('portuguese', extensions.unaccent(coalesce(new.city, '') || ' ' || coalesce(new.state, '') || ' ' || coalesce(new.country, ''))), 'C');
  return new;
end;
$function$;
revoke all on function public.ads_search_vector_update() from public, anon, authenticated, service_role;
grant execute on function public.ads_search_vector_update() to public;
grant execute on function public.ads_search_vector_update() to anon;
grant execute on function public.ads_search_vector_update() to authenticated;
grant execute on function public.ads_search_vector_update() to service_role;
CREATE OR REPLACE FUNCTION public.advance_scheduled_auctions()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.auction_events
     set status = 'live'
   where status = 'scheduled'
     and date <= now()
     and date > now() - interval '48 hours';

  update public.auction_events
     set status = 'closed'
   where status in ('live', 'scheduled')
     and date <= now() - interval '48 hours';
end;
$function$;
revoke all on function public.advance_scheduled_auctions() from public, anon, authenticated, service_role;
grant execute on function public.advance_scheduled_auctions() to service_role;
CREATE OR REPLACE FUNCTION public.anular_lance(p_bid_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lot_id uuid;
  v_bid    public.auction_lot_bids%rowtype;
  v_antes  numeric;
  v_atual  numeric;
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem anular lances.' using errcode = '42501';
  end if;

  select lot_id into v_lot_id from public.auction_lot_bids where id = p_bid_id;
  -- Mesma trava de place_lot_bid_atomic: nenhum lance entra no meio da conta.
  select current_bid into v_antes from public.auction_lots where id = v_lot_id for update;
  delete from public.auction_lot_bids where id = p_bid_id returning * into v_bid;
  if v_bid.id is null then
    return jsonb_build_object('success', false, 'error', 'Lance não encontrado. Atualize a página.');
  end if;

  select max(amount) into v_atual from public.auction_lot_bids where lot_id = v_lot_id;
  update public.auction_lots set current_bid = v_atual where id = v_lot_id;
  -- Quem voltou a liderar precisa ser avisado de novo se for superado.
  update public.auction_lot_bids set outbid_notified_at = null where lot_id = v_lot_id and amount = v_atual;

  perform public.log_admin_action('void_bid', 'auction_lot', v_lot_id::text, jsonb_build_object(
    'bid_id', v_bid.id, 'user_id', v_bid.user_id, 'amount', v_bid.amount, 'bid_at', v_bid.created_at,
    'winner_notified_at', v_bid.winner_notified_at, 'current_bid_before', v_antes, 'current_bid_after', v_atual));

  return jsonb_build_object('success', true, 'current_bid', v_atual);
end;
$function$;
revoke all on function public.anular_lance(uuid) from public, anon, authenticated, service_role;
grant execute on function public.anular_lance(uuid) to service_role;
grant execute on function public.anular_lance(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.apply_ad_quota_grace_selection(p_keep_ad_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_max_ads integer;
  v_keep_count integer;
  v_owned_count integer;
begin
  select max_ads into v_max_ads from public.ad_quota_pending where user_id = auth.uid();
  if v_max_ads is null then
    raise exception 'Nenhuma pendência de cota de anúncios para este usuário.' using errcode = 'P0001';
  end if;

  v_keep_count := coalesce(array_length(p_keep_ad_ids, 1), 0);
  if v_keep_count = 0 and v_max_ads > 0 then
    raise exception 'Escolha pelo menos um anúncio para manter no ar.' using errcode = 'P0001';
  end if;
  if v_keep_count > v_max_ads then
    raise exception 'Você selecionou % anúncios, mas seu plano permite apenas %.', v_keep_count, v_max_ads using errcode = 'P0001';
  end if;

  select count(*) into v_owned_count from public.ads
   where id = any(p_keep_ad_ids) and user_id = auth.uid() and status = 'active'::public.ad_status;
  if v_owned_count <> v_keep_count then
    raise exception 'Um ou mais anúncios selecionados não pertencem a você ou não estão ativos.' using errcode = 'P0001';
  end if;

  update public.ads set status = 'paused'::public.ad_status, updated_at = now()
   where user_id = auth.uid() and status = 'active'::public.ad_status
     and not (id = any(coalesce(p_keep_ad_ids, '{}'::uuid[])));
  delete from public.ad_quota_pending where user_id = auth.uid();
end $function$;
revoke all on function public.apply_ad_quota_grace_selection(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.apply_ad_quota_grace_selection(uuid[]) to service_role;
grant execute on function public.apply_ad_quota_grace_selection(uuid[]) to authenticated;
CREATE OR REPLACE FUNCTION public.aproximar_localizacao()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.lat := round(new.lat::numeric, 1)::double precision;
  new.lng := round(new.lng::numeric, 1)::double precision;
  return new;
end;
$function$;
revoke all on function public.aproximar_localizacao() from public, anon, authenticated, service_role;
grant execute on function public.aproximar_localizacao() to service_role;
CREATE OR REPLACE FUNCTION public.arquivar_anuncios_antigos(p_limite integer DEFAULT 50)
 RETURNS TABLE(anuncio_id uuid, fotos_sem_uso text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ad public.ads%rowtype;
  v_guardar_fotos boolean;
begin
  -- cold_storage promete copiar as fotos para outro lugar, e essa cópia não
  -- existe: nesse modo elas ficam no Storage.
  select exists (select 1 from public.platform_settings
                  where key = 'retention_strategy' and value::text like '%cold_storage%')
    into v_guardar_fotos;

  for v_ad in
    select a.* from public.ads a
     where a.status in ('expired', 'deleted', 'rejected')
       and a.updated_at < now() - interval '180 days'
       and not exists (select 1 from public.messages m where m.ad_id = a.id)
       and not exists (select 1 from public.reports r where r.ad_id = a.id)
       and not exists (select 1 from public.transactions t where t.ad_id = a.id)
       and not exists (select 1 from public.auctions l where l.ad_id = a.id)
     order by a.updated_at
     limit least(greatest(coalesce(p_limite, 50), 1), 200)
     for update of a skip locked
  loop
    -- Com a linha travada ninguém mais cria mensagem para ela; confere de novo
    -- as que entraram entre a busca e a trava.
    continue when exists (select 1 from public.messages m where m.ad_id = v_ad.id)
               or exists (select 1 from public.reports r where r.ad_id = v_ad.id);

    -- Um anúncio com problema não impede os demais.
    begin
      insert into public.ads_archive (
        id, user_id, category_id, title_pt, title_es, description, price, currency,
        price_unit_pt, price_unit_es, negotiable, country, state, city, location_text,
        images, tags_pt, tags_es, status, featured, views_count, expires_at, created_at,
        updated_at, search_vector, video_url, condition, subcategory_id, purpose, slug,
        lat, lng, ficha_animal, archived_media_logs)
      values (
        v_ad.id, v_ad.user_id, v_ad.category_id, v_ad.title_pt, v_ad.title_es, v_ad.description, v_ad.price, v_ad.currency,
        v_ad.price_unit_pt, v_ad.price_unit_es, v_ad.negotiable, v_ad.country, v_ad.state, v_ad.city, v_ad.location_text,
        v_ad.images, v_ad.tags_pt, v_ad.tags_es, v_ad.status, v_ad.featured, v_ad.views_count, v_ad.expires_at, v_ad.created_at,
        v_ad.updated_at, v_ad.search_vector, v_ad.video_url, v_ad.condition, v_ad.subcategory_id, v_ad.purpose, v_ad.slug,
        v_ad.lat, v_ad.lng, v_ad.ficha_animal,
        jsonb_build_object('arquivado_em', now(), 'motivo', 'parado ha mais de 180 dias'));
      delete from public.ads where id = v_ad.id;
    exception when others then
      raise warning 'arquivar_anuncios_antigos: % nao arquivado: %', v_ad.id, sqlerrm;
      continue;
    end;

    anuncio_id := v_ad.id;
    fotos_sem_uso := case when v_guardar_fotos then '{}'::text[] else coalesce((
      select array_agg(distinct f)
        from unnest(v_ad.images) f
       where not exists (select 1 from public.ads o where o.images @> array[f])
         and not exists (select 1 from public.auction_lots l where l.image = f)), '{}'::text[]) end;
    return next;
  end loop;
end;
$function$;
revoke all on function public.arquivar_anuncios_antigos(integer) from public, anon, authenticated, service_role;
grant execute on function public.arquivar_anuncios_antigos(integer) to service_role;
CREATE OR REPLACE FUNCTION public.avisar_admin()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ate timestamptz;
  v_p   jsonb;
  v_seg text;
begin
  select ate into v_ate from public.avisos_admin for update;
  v_p := public.pendencias_admin(v_ate);
  if (v_p->>'total_novos')::int = 0
     and (v_p->'pendentes' = '{}'::jsonb or v_ate > now() - interval '24 hours') then
    return;
  end if;
  select decrypted_secret into v_seg from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if coalesce(v_seg, '') = '' then
    raise exception 'aviso ao admin: grave o segredo cron_secret no Vault';
  end if;
  perform net.http_get(
    url := 'https://tauze-class.onrender.com/api/internal/notify-admin',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_seg),
    timeout_milliseconds := 120000);
  update public.avisos_admin set chamada_em = now();
end $function$;
revoke all on function public.avisar_admin() from public, anon, authenticated, service_role;
grant execute on function public.avisar_admin() to service_role;
CREATE OR REPLACE FUNCTION public.can_post_ad(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_plan_id UUID;
  v_limit INT;
  v_active_count INT;
BEGIN
  -- Tenta pegar o plan_id atual do usuário
  SELECT plan_id INTO v_plan_id FROM profiles WHERE id = p_user_id;
  
  IF v_plan_id IS NOT NULL THEN
    -- Busca o limite na tabela de planos
    SELECT max_ads INTO v_limit FROM plans WHERE id = v_plan_id;
  ELSE
    -- Fallback para o plano grátis (sort_order = 1)
    SELECT max_ads INTO v_limit FROM plans WHERE sort_order = 1 LIMIT 1;
  END IF;

  -- Se por algum motivo o limite for nulo, fallback de segurança
  IF v_limit IS NULL THEN
    v_limit := 3;
  END IF;

  -- Conta anúncios ativos e pendentes
  SELECT COUNT(*) INTO v_active_count FROM ads
  WHERE user_id = p_user_id AND status IN ('active', 'pending');
  
  RETURN v_active_count < v_limit;
END;
$function$;
revoke all on function public.can_post_ad(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_post_ad(uuid) to public;
grant execute on function public.can_post_ad(uuid) to anon;
grant execute on function public.can_post_ad(uuid) to authenticated;
grant execute on function public.can_post_ad(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.check_message_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  message_count int;
  receiver_count int;
begin
  select count(*)
    into message_count
    from messages
   where sender_id = new.sender_id
     and created_at >= now() - interval '1 hour';
  if message_count >= 20 then
    raise exception 'Rate limit exceeded: Você atingiu o limite de segurança de 20 mensagens por hora para evitar Spam. Aguarde para enviar novos contatos.';
  end if;

  select count(*)
    into receiver_count
    from messages
   where sender_id = new.sender_id
     and receiver_id = new.receiver_id
     and created_at >= now() - interval '1 hour';
  if receiver_count >= 8 then
    raise exception 'Rate limit exceeded: Você atingiu o limite de segurança de mensagens para este destinatário. Aguarde para enviar novas mensagens a ele(a).';
  end if;

  return new;
end;
$function$;
revoke all on function public.check_message_rate_limit() from public, anon, authenticated, service_role;
grant execute on function public.check_message_rate_limit() to public;
grant execute on function public.check_message_rate_limit() to anon;
grant execute on function public.check_message_rate_limit() to authenticated;
grant execute on function public.check_message_rate_limit() to service_role;
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
begin
  if p_bucket is null or length(p_bucket) = 0 or length(p_bucket) > 200 then
    return true;  -- entrada inválida não deve trancar ninguém
  end if;

  -- Serializa chamadas concorrentes pro MESMO bucket — ver comentário acima.
  -- hashtextextended(text, seed) devolve bigint direto, sem precisar de cast.
  perform pg_advisory_xact_lock(hashtextextended(p_bucket, 0));

  -- Limpeza amortizada: fazer a cada chamada custaria caro, e um job agendado
  -- é infraestrutura a mais. 1% das chamadas mantém a tabela pequena.
  if random() < 0.01 then
    delete from public.rate_limit_hits
     where hit_at < now() - interval '1 hour';
  end if;

  select count(*)
    into v_count
    from public.rate_limit_hits
   where bucket = p_bucket
     and hit_at > now() - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return false;
  end if;

  insert into public.rate_limit_hits (bucket) values (p_bucket);
  return true;
end;
$function$;
revoke all on function public.check_rate_limit(text,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.check_rate_limit(text,integer,integer) to service_role;
CREATE OR REPLACE FUNCTION public.check_report_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_visitante text := public.visitante_anonimo();
  v_total int;
  v_limite int := 10;
begin
  if new.reporter_id is not null then
    select count(*) into v_total from reports
     where reporter_id = new.reporter_id and created_at >= now() - interval '1 hour';
  else
    select count(*) into v_total from reports
     where ad_id = new.ad_id and reporter_id is null and created_at >= now() - interval '1 hour';
    if v_visitante is not null then
      v_limite := 100;
      if not public.check_rate_limit('report_hora_' || v_visitante, 10, 3600) then v_total := v_limite; end if;
    end if;
  end if;
  if v_total >= v_limite then
    raise exception 'Rate limit exceeded: limite de segurança de denúncias por hora atingido. Aguarde para denunciar novamente.';
  end if;
  return new;
end $function$;
revoke all on function public.check_report_rate_limit() from public, anon, authenticated, service_role;
grant execute on function public.check_report_rate_limit() to service_role;
CREATE OR REPLACE FUNCTION public.contar_cidades_com_anuncio()
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select count(distinct (lower(extensions.unaccent(trim(city))), lower(coalesce(country, ''))))::integer
    from public.ads
   where status = 'active' and coalesce(trim(city), '') <> '';
$function$;
revoke all on function public.contar_cidades_com_anuncio() from public, anon, authenticated, service_role;
grant execute on function public.contar_cidades_com_anuncio() to service_role;
grant execute on function public.contar_cidades_com_anuncio() to anon;
grant execute on function public.contar_cidades_com_anuncio() to authenticated;
CREATE OR REPLACE FUNCTION public.coupon_used_by_user(p_coupon_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
      from public.coupon_redemptions r
      join public.subscriptions s on s.id = r.subscription_id
     where r.coupon_id = p_coupon_id
       and r.user_id = p_user_id
       and not (s.status in ('expired', 'cancelled') and s.current_period_end is null)
  );
$function$;
revoke all on function public.coupon_used_by_user(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.coupon_used_by_user(uuid,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  claims  jsonb;
  blocked boolean;
begin
  select us.is_blocked
    into blocked
    from public.user_secrets us
   where us.id = (event->>'user_id')::uuid;

  claims := coalesce(event->'claims', '{}'::jsonb);
  claims := jsonb_set(claims, '{is_blocked}', to_jsonb(coalesce(blocked, false)));

  return jsonb_set(event, '{claims}', claims);
end;
$function$;
revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.custom_access_token_hook(jsonb) to service_role;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
CREATE OR REPLACE FUNCTION public.enforce_ad_media_plan_limits()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_max_photos integer;
  v_has_video  boolean;
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  select p.max_photos, p.has_video
    into v_max_photos, v_has_video
    from public.user_secrets us
    left join public.plans p on p.id::text = us.plan_id
   where us.id = new.user_id;

  if v_max_photos is null then
    select max_photos, has_video
      into v_max_photos, v_has_video
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;
  end if;

  if v_max_photos is null then
    return new;
  end if;

  if new.images is not null and array_length(new.images, 1) > v_max_photos then
    raise exception
      'ads: seu plano permite ate % fotos por anuncio. Faca upgrade para enviar mais.', v_max_photos
      using errcode = 'P0001';
  end if;

  if new.video_url is not null and new.video_url is distinct from old.video_url and not coalesce(v_has_video, false) then
    raise exception
      'ads: video no anuncio nao esta incluido no seu plano. Faca upgrade para usar este recurso.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;
revoke all on function public.enforce_ad_media_plan_limits() from public, anon, authenticated, service_role;
grant execute on function public.enforce_ad_media_plan_limits() to service_role;
CREATE OR REPLACE FUNCTION public.enforce_ad_quota()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_max   integer;
  v_count integer;
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.status::text is distinct from 'active' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status::text = 'active' then
      return new;
    end if;
  end if;

  select p.max_ads
    into v_max
    from public.user_secrets us
    left join public.plans p on p.id::text = us.plan_id
   where us.id = new.user_id;

  if v_max is null then
    select max_ads
      into v_max
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;
  end if;

  if v_max is null then
    return new;
  end if;

  -- NOVO (2026-12-26)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ad_quota:' || new.user_id::text, 0));

  select count(*)
    into v_count
    from public.ads
   where user_id = new.user_id
     and status::text = 'active'
     and id <> new.id;

  if v_count >= v_max then
    raise exception
      'Limite de % anuncios ativos do seu plano atingido. Pause um anuncio ou faca upgrade.', v_max
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;
revoke all on function public.enforce_ad_quota() from public, anon, authenticated, service_role;
grant execute on function public.enforce_ad_quota() to service_role;
CREATE OR REPLACE FUNCTION public.enforce_ad_quota_deadlines()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row record;
  v_max integer;
  v_excess_ids uuid[];
  v_processed integer := 0;
begin
  for v_row in
    select user_id, max_ads from public.ad_quota_pending where deadline < now()
  loop
    v_max := null;
    select p.max_ads into v_max
      from public.user_secrets us
      join public.plans p on p.id::text = us.plan_id
     where us.id = v_row.user_id;
    if v_max is null then
      select max_ads into v_max
        from public.plans
       where is_active and price = 0
       order by sort_order
       limit 1;
    end if;
    v_max := coalesce(v_max, v_row.max_ads);

    -- Mantem ativos os mais recentes; pausa o excedente mais antigo.
    select array_agg(id) into v_excess_ids
      from (
        select id
          from public.ads
         where user_id = v_row.user_id
           and status = 'active'::public.ad_status
         order by created_at desc
         offset v_max
      ) excess;

    if v_excess_ids is not null then
      update public.ads
         set status = 'paused'::public.ad_status, updated_at = now()
       where id = any(v_excess_ids);
    end if;

    delete from public.ad_quota_pending where user_id = v_row.user_id;
    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$function$;
revoke all on function public.enforce_ad_quota_deadlines() from public, anon, authenticated, service_role;
grant execute on function public.enforce_ad_quota_deadlines() to service_role;
CREATE OR REPLACE FUNCTION public.enforce_plan_expiration(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan text;
  v_expires_at timestamp with time zone;
  v_max_ads integer;
begin
  select us.plan, p.plan_expires_at into v_plan, v_expires_at
  from public.profiles p
  join public.user_secrets us on us.id = p.id
  where p.id = p_user_id;

  if v_plan is not null and v_plan != 'free' and v_expires_at is not null and v_expires_at < now() then
    update public.profiles
    set plan_id = null,
        subscription_status = 'expired',
        plan_expires_at = null
    where id = p_user_id;

    update public.user_secrets
    set plan = 'free',
        plan_id = null
    where id = p_user_id;

    update public.subscriptions
    set status = 'expired',
        promo_first_cycle_pending = false,
        promo_full_price = null,
        updated_at = now()
    where user_id = p_user_id and status in ('active', 'past_due', 'cancelled');

    select max_ads into v_max_ads
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;

    if v_max_ads is not null then
      perform public.schedule_ad_quota_enforcement(p_user_id, v_max_ads);
    end if;
  end if;
end;
$function$;
revoke all on function public.enforce_plan_expiration(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enforce_plan_expiration(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.enforce_profile_banner_plan_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_has_banner boolean;
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.banner_url is null or new.banner_url is not distinct from old.banner_url then
    return new;
  end if;

  select p.has_banner
    into v_has_banner
    from public.user_secrets us
    left join public.plans p on p.id::text = us.plan_id
   where us.id = new.id;

  if v_has_banner is null then
    select has_banner
      into v_has_banner
      from public.plans
     where is_active and price = 0
     order by sort_order
     limit 1;
  end if;

  if not coalesce(v_has_banner, false) then
    raise exception
      'profiles: banner de perfil nao esta incluido no seu plano. Faca upgrade para usar este recurso.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;
revoke all on function public.enforce_profile_banner_plan_limit() from public, anon, authenticated, service_role;
grant execute on function public.enforce_profile_banner_plan_limit() to service_role;
CREATE OR REPLACE FUNCTION public.envio_dentro_do_limite(p_bucket text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select count(*) < case p_bucket when 'ad-images' then 200 else 20 end
    from storage.objects o
   where o.bucket_id = p_bucket
     and o.owner = auth.uid()
     and o.created_at > now() - interval '1 hour';
$function$;
revoke all on function public.envio_dentro_do_limite(text) from public, anon, authenticated, service_role;
grant execute on function public.envio_dentro_do_limite(text) to service_role;
grant execute on function public.envio_dentro_do_limite(text) to anon;
grant execute on function public.envio_dentro_do_limite(text) to authenticated;
CREATE OR REPLACE FUNCTION public.executar_rotinas_diarias()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_max   constant int  := 3;
  c_base  constant text := 'https://tauze-class.onrender.com/api/internal/';
  v_hoje  date := (now() at time zone 'utc')::date;
  v_seg   text;
  v_rota  public.rotinas_diarias%rowtype;
  v_resp  record;
  v_erro  text;
begin
  -- 1) Resultado da chamada anterior.
  for v_rota in select * from public.rotinas_diarias where request_id is not null for update loop
    select r.status_code, r.content, r.timed_out, r.error_msg into v_resp
      from net._http_response r where r.id = v_rota.request_id;
    if not found then
      continue when v_rota.chamada_em > now() - interval '10 minutes'; -- ainda em andamento
      v_erro := 'sem resposta';
    elsif v_resp.status_code between 200 and 299 then
      v_erro := null;
      -- Algumas rotas respondem 200 mesmo com itens que falharam: o corpo diz quantos.
      if v_resp.content ~ '"falhas"\s*:\s*[1-9]' or v_resp.content ~ '"ok"\s*:\s*false' then
        insert into public.webhook_failures (gateway, event_type, reason, details)
        values ('rotina-diaria', v_rota.rota, 'itens_com_falha', jsonb_build_object('resposta', left(v_resp.content, 500)));
      end if;
    else
      v_erro := coalesce('HTTP ' || v_resp.status_code, v_resp.error_msg, 'tempo esgotado');
    end if;

    update public.rotinas_diarias
       set request_id = null, ultimo_erro = v_erro,
           sucesso_em = case when v_erro is null then now() else sucesso_em end
     where rota = v_rota.rota;
    if v_erro is not null and v_rota.tentativas >= c_max then
      insert into public.webhook_failures (gateway, event_type, reason, details)
      values ('rotina-diaria', v_rota.rota, 'rotina_nao_concluida', jsonb_build_object('erro', v_erro, 'tentativas', v_rota.tentativas));
    end if;
  end loop;

  -- 2) Próxima rota do dia, só se nenhuma estiver em andamento.
  if exists (select 1 from public.rotinas_diarias where request_id is not null) then return; end if;

  select * into v_rota from public.rotinas_diarias
   where ativa
     and (dia is distinct from v_hoje or (ultimo_erro is not null and tentativas < c_max))
   order by ordem limit 1 for update;
  if not found then return; end if;

  select decrypted_secret into v_seg from vault.decrypted_secrets where name = 'cron_secret' limit 1;
  if coalesce(v_seg, '') = '' then
    raise exception 'rotinas diárias: grave o segredo cron_secret no Vault';
  end if;

  update public.rotinas_diarias
     set tentativas = case when dia is distinct from v_hoje then 1 else tentativas + 1 end,
         dia = v_hoje, chamada_em = now(), ultimo_erro = null,
         request_id = net.http_get(
           url := c_base || v_rota.rota,
           headers := jsonb_build_object('Authorization', 'Bearer ' || v_seg),
           timeout_milliseconds := 280000)
   where rota = v_rota.rota;
end $function$;
revoke all on function public.executar_rotinas_diarias() from public, anon, authenticated, service_role;
grant execute on function public.executar_rotinas_diarias() to service_role;
CREATE OR REPLACE FUNCTION public.expire_ads()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.ads
     set status = 'expired'::public.ad_status, updated_at = now()
   where status = 'active'::public.ad_status
     and expires_at is not null
     and expires_at < now();
end;
$function$;
revoke all on function public.expire_ads() from public, anon, authenticated, service_role;
grant execute on function public.expire_ads() to service_role;
CREATE OR REPLACE FUNCTION public.expire_stale_pending_subscriptions()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.subscriptions
     set status = 'expired', updated_at = now()
   where status = 'pending'
     and created_at < now() - interval '60 minutes';
end;
$function$;
revoke all on function public.expire_stale_pending_subscriptions() from public, anon, authenticated, service_role;
grant execute on function public.expire_stale_pending_subscriptions() to service_role;
CREATE OR REPLACE FUNCTION public.fixar_campos_do_servidor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;
  new.created_at := now();
  if tg_table_name = 'messages' then
    new.status  := 'sent';
    new.read_at := null;
  elsif tg_table_name = 'reports' then
    new.status      := 'pending';
    -- Pelo motivo, e nunca pelo que o navegador mandar: golpe acende o alerta do admin.
    new.severity    := case new.reason
      when 'Golpe ou fraude' then 'high'
      when 'Produto inexistente ou falso' then 'high'
      when 'Preço enganoso' then 'medium'
      when 'Conteúdo inapropriado' then 'medium'
      else 'low' end;
    new.resolved_at := null;
    if new.reporter_id is not null and exists (
      select 1 from public.reports r where r.ad_id = new.ad_id and r.reporter_id = new.reporter_id and r.status = 'pending') then
      raise exception 'denuncia: ja existe uma em analise.' using errcode = '23505';
    end if;
  elsif tg_table_name = 'verification_requests' then
    new.status     := 'pending';
    new.reason     := null;
    new.updated_at := now();
    if exists (select 1 from public.verification_requests v where v.user_id = new.user_id and v.status = 'pending') then
      raise exception 'verificacao: ja existe um pedido em analise.' using errcode = '23505';
    end if;
    -- So arquivos da propria pasta: um endereco externo viraria link para o admin.
    if not coalesce(starts_with(new.document_front, new.user_id::text || '/'), false)
       or not coalesce(starts_with(new.document_back, new.user_id::text || '/'), false)
       or not coalesce(starts_with(new.selfie, new.user_id::text || '/'), false) then
      raise exception 'verificacao: envie os documentos pelo site.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.fixar_campos_do_servidor() from public, anon, authenticated, service_role;
grant execute on function public.fixar_campos_do_servidor() to service_role;
CREATE OR REPLACE FUNCTION public.get_admin_stats()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Usa materialized view cacheada (refresh pelo pg_cron ou manualmente)
  -- Se o cache estiver stale (> 5 min), faz refresh automático
  SELECT CASE
    WHEN (SELECT refreshed_at FROM admin_stats_cache) > NOW() - INTERVAL '5 minutes'
    THEN (
      SELECT json_build_object(
        'total_users',        total_users,
        'new_users_week',     new_users_week,
        'active_ads',         active_ads,
        'pending_ads',        pending_ads,
        'ads_last_30d',       ads_last_30d,
        'paying_subscribers', paying_subscribers,
        'mrr',                mrr,
        'open_reports',       open_reports,
        'live_auctions',      live_auctions,
        'messages_today',     messages_today,
        'cache_age_seconds',  EXTRACT(EPOCH FROM (NOW() - refreshed_at))::int
      ) FROM admin_stats_cache
    )
    ELSE (
      -- Cache stale: retorna dados frescos diretamente
      SELECT json_build_object(
        'total_users',        (SELECT COUNT(*) FROM profiles),
        'new_users_week',     (SELECT COUNT(*) FROM profiles WHERE created_at >= NOW() - INTERVAL '7 days'),
        'active_ads',         (SELECT COUNT(*) FROM ads WHERE status = 'active'),
        'pending_ads',        (SELECT COUNT(*) FROM ads WHERE status = 'pending'),
        'ads_last_30d',       (SELECT COUNT(*) FROM ads WHERE created_at >= NOW() - INTERVAL '30 days'),
        'paying_subscribers', (SELECT COUNT(*) FROM subscriptions WHERE status = 'active' AND plan <> 'free'),
        'mrr',                (SELECT COALESCE(SUM(price), 0) FROM subscriptions WHERE status = 'active' AND plan <> 'free'),
        'open_reports',       (SELECT COUNT(*) FROM reports WHERE status = 'pending'),
        'live_auctions',      (SELECT COUNT(*) FROM auctions WHERE status = 'live'),
        'messages_today',     (SELECT COUNT(*) FROM messages WHERE created_at >= NOW() - INTERVAL '24 hours'),
        'cache_age_seconds',  -1
      )
    )
  END;
$function$;
revoke all on function public.get_admin_stats() from public, anon, authenticated, service_role;
grant execute on function public.get_admin_stats() to service_role;
CREATE OR REPLACE FUNCTION public.get_admin_subs_kpis()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_mrr numeric;
  v_premium_count integer;
  v_canceled_count integer;
BEGIN
  SELECT COALESCE(SUM(price), 0) INTO v_mrr FROM subscriptions WHERE status != 'canceled' AND plan != 'free';
  SELECT count(*) INTO v_premium_count FROM subscriptions WHERE status = 'active' AND plan = 'premium';
  SELECT count(*) INTO v_canceled_count FROM subscriptions WHERE status = 'canceled';
  
  RETURN json_build_object(
    'mrr', v_mrr,
    'premium_count', v_premium_count,
    'canceled_count', v_canceled_count
  );
END;
$function$;
revoke all on function public.get_admin_subs_kpis() from public, anon, authenticated, service_role;
grant execute on function public.get_admin_subs_kpis() to service_role;
CREATE OR REPLACE FUNCTION public.get_api_daily_stats(since_date timestamp with time zone)
 RETURNS TABLE(day text, total bigint, success bigint, errors bigint, avg_ms integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD'),
         count(*),
         count(*) filter (where status_code < 400),
         count(*) filter (where status_code >= 400),
         coalesce(round(avg(duration_ms)), 0)::int
    from public.api_request_logs
   where created_at >= since_date
   group by 1 order by 1;
$function$;
revoke all on function public.get_api_daily_stats(timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.get_api_daily_stats(timestamp with time zone) to service_role;
grant execute on function public.get_api_daily_stats(timestamp with time zone) to authenticated;
CREATE OR REPLACE FUNCTION public.get_api_stats()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result JSON;
BEGIN
  SELECT json_build_object(
    'total_keys', (SELECT COUNT(*) FROM api_keys),
    'active_keys', (SELECT COUNT(*) FROM api_keys WHERE is_active = true),
    'requests_24h', (SELECT COUNT(*) FROM api_request_logs WHERE created_at > now() - INTERVAL '24 hours'),
    'requests_7d', (SELECT COUNT(*) FROM api_request_logs WHERE created_at > now() - INTERVAL '7 days'),
    'top_partners', (
      SELECT json_agg(row_to_json(t))
      FROM (
        SELECT ak.partner_name, COUNT(arl.id) as request_count
        FROM api_request_logs arl
        JOIN api_keys ak ON ak.id = arl.api_key_id
        WHERE arl.created_at > now() - INTERVAL '24 hours'
        GROUP BY ak.partner_name
        ORDER BY request_count DESC
        LIMIT 5
      ) t
    )
  ) INTO result;
  RETURN result;
END;
$function$;
revoke all on function public.get_api_stats() from public, anon, authenticated, service_role;
grant execute on function public.get_api_stats() to service_role;
CREATE OR REPLACE FUNCTION public.get_category_counts()
 RETURNS TABLE(category_id text, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.category_id, count(*) from ads a
   where a.status = 'active' and a.category_id is not null
     and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
   group by a.category_id;
$function$;
revoke all on function public.get_category_counts() from public, anon, authenticated, service_role;
grant execute on function public.get_category_counts() to public;
grant execute on function public.get_category_counts() to anon;
grant execute on function public.get_category_counts() to authenticated;
grant execute on function public.get_category_counts() to service_role;
CREATE OR REPLACE FUNCTION public.get_country_counts()
 RETURNS TABLE(country_name text, total bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.country, count(*) as total from ads a
   where a.status = 'active'
     and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
   group by a.country order by total desc;
$function$;
revoke all on function public.get_country_counts() from public, anon, authenticated, service_role;
grant execute on function public.get_country_counts() to public;
grant execute on function public.get_country_counts() to anon;
grant execute on function public.get_country_counts() to authenticated;
grant execute on function public.get_country_counts() to service_role;
CREATE OR REPLACE FUNCTION public.get_distinct_ad_cities(p_country text, p_states text[], p_category_id text DEFAULT NULL::text)
 RETURNS TABLE(city text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select distinct ads.city
    from public.ads
   where ads.country = p_country
     and ads.state = any(p_states)
     and ads.city is not null
     and (p_category_id is null or ads.category_id = p_category_id);
$function$;
revoke all on function public.get_distinct_ad_cities(text,text[],text) from public, anon, authenticated, service_role;
grant execute on function public.get_distinct_ad_cities(text,text[],text) to service_role;
grant execute on function public.get_distinct_ad_cities(text,text[],text) to anon;
grant execute on function public.get_distinct_ad_cities(text,text[],text) to authenticated;
CREATE OR REPLACE FUNCTION public.get_distinct_ad_countries(p_category_id text DEFAULT NULL::text)
 RETURNS TABLE(country text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select distinct ads.country
    from public.ads
   where ads.country is not null
     and (p_category_id is null or ads.category_id = p_category_id);
$function$;
revoke all on function public.get_distinct_ad_countries(text) from public, anon, authenticated, service_role;
grant execute on function public.get_distinct_ad_countries(text) to service_role;
grant execute on function public.get_distinct_ad_countries(text) to anon;
grant execute on function public.get_distinct_ad_countries(text) to authenticated;
CREATE OR REPLACE FUNCTION public.get_distinct_ad_states(p_country text, p_category_id text DEFAULT NULL::text)
 RETURNS TABLE(state text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select distinct ads.state
    from public.ads
   where ads.country = p_country
     and ads.state is not null
     and (p_category_id is null or ads.category_id = p_category_id);
$function$;
revoke all on function public.get_distinct_ad_states(text,text) from public, anon, authenticated, service_role;
grant execute on function public.get_distinct_ad_states(text,text) to service_role;
grant execute on function public.get_distinct_ad_states(text,text) to anon;
grant execute on function public.get_distinct_ad_states(text,text) to authenticated;
CREATE OR REPLACE FUNCTION public.get_events_near(p_lat double precision, p_lng double precision, p_radius_km double precision DEFAULT 100)
 RETURNS TABLE(id uuid, title text, date text, location_str text, lat double precision, lng double precision, organizer text, image text, link text, featured boolean, distance_km double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT
    e.id,
    e.title,
    e.date,
    e.location_str,
    e.lat,
    e.lng,
    e.organizer,
    e.image,
    e.link,
    e.featured,
    -- Haversine formula (result in km)
    (6371.0 * 2.0 * ASIN(SQRT(
      POWER(SIN(RADIANS(e.lat - p_lat) / 2.0), 2) +
      COS(RADIANS(p_lat)) * COS(RADIANS(e.lat)) *
      POWER(SIN(RADIANS(e.lng - p_lng) / 2.0), 2)
    )))::FLOAT AS distance_km
  FROM eventos e
  WHERE
    e.lat IS NOT NULL
    AND e.lng IS NOT NULL
    -- Filter future events (date stored as TEXT YYYY-MM-DD)
    AND e.date >= TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD')
    -- Haversine filter
    AND (6371.0 * 2.0 * ASIN(SQRT(
          POWER(SIN(RADIANS(e.lat - p_lat) / 2.0), 2) +
          COS(RADIANS(p_lat)) * COS(RADIANS(e.lat)) *
          POWER(SIN(RADIANS(e.lng - p_lng) / 2.0), 2)
        ))) <= p_radius_km
  ORDER BY distance_km ASC
  LIMIT 50;
$function$;
revoke all on function public.get_events_near(double precision,double precision,double precision) from public, anon, authenticated, service_role;
grant execute on function public.get_events_near(double precision,double precision,double precision) to public;
grant execute on function public.get_events_near(double precision,double precision,double precision) to anon;
grant execute on function public.get_events_near(double precision,double precision,double precision) to authenticated;
grant execute on function public.get_events_near(double precision,double precision,double precision) to service_role;
CREATE OR REPLACE FUNCTION public.get_localized_auctions(p_city text, p_state text, p_country text, p_limit integer DEFAULT 20)
 RETURNS SETOF auctions
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT au.*
  FROM auctions au
  JOIN ads a ON au.ad_id = a.id
  WHERE au.status = 'live'
  ORDER BY 
    CASE 
      WHEN p_city IS NOT NULL AND a.city ILIKE p_city THEN 1
      WHEN p_state IS NOT NULL AND a.state ILIKE p_state THEN 2
      WHEN p_country IS NOT NULL AND a.country ILIKE p_country THEN 3
      ELSE 4
    END ASC,
    au.end_at ASC
  LIMIT p_limit;
END;
$function$;
revoke all on function public.get_localized_auctions(text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_localized_auctions(text,text,text,integer) to public;
grant execute on function public.get_localized_auctions(text,text,text,integer) to anon;
grant execute on function public.get_localized_auctions(text,text,text,integer) to authenticated;
grant execute on function public.get_localized_auctions(text,text,text,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_localized_featured_ads(p_city text, p_state text, p_country text, p_limit integer DEFAULT 4)
 RETURNS SETOF ads
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT a.*
  FROM ads a
  WHERE a.featured = true AND a.status = 'active'
  ORDER BY
    CASE
      WHEN p_city IS NOT NULL AND a.city ILIKE p_city THEN 1
      WHEN p_state IS NOT NULL AND a.state ILIKE p_state THEN 2
      WHEN p_country IS NOT NULL AND a.country ILIKE p_country THEN 3
      ELSE 4
    END ASC,
    a.created_at DESC
  LIMIT p_limit;
END;
$function$;
revoke all on function public.get_localized_featured_ads(text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_localized_featured_ads(text,text,text,integer) to public;
grant execute on function public.get_localized_featured_ads(text,text,text,integer) to anon;
grant execute on function public.get_localized_featured_ads(text,text,text,integer) to authenticated;
grant execute on function public.get_localized_featured_ads(text,text,text,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_localized_recent_ads(p_city text, p_state text, p_country text, p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS SETOF ads
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT a.*
  FROM ads a
  WHERE a.status = 'active'
  ORDER BY
    CASE
      WHEN p_city IS NOT NULL AND a.city ILIKE p_city THEN 1
      WHEN p_state IS NOT NULL AND a.state ILIKE p_state THEN 2
      WHEN p_country IS NOT NULL AND a.country ILIKE p_country THEN 3
      ELSE 4
    END ASC,
    a.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$function$;
revoke all on function public.get_localized_recent_ads(text,text,text,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_localized_recent_ads(text,text,text,integer,integer) to public;
grant execute on function public.get_localized_recent_ads(text,text,text,integer,integer) to anon;
grant execute on function public.get_localized_recent_ads(text,text,text,integer,integer) to authenticated;
grant execute on function public.get_localized_recent_ads(text,text,text,integer,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_localized_recent_ads(p_city text, p_state text, p_country text, p_limit integer)
 RETURNS TABLE(id uuid, title_pt text, price numeric, currency text, price_unit_pt text, location_text text, city text, state text, country text, images text[], featured boolean, negotiable boolean, category_id text, created_at timestamp with time zone, tags_pt text[], cat_name_pt text, cat_name_es text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select
    a.id, a.title_pt, a.price, a.currency,
    a.price_unit_pt, a.location_text, a.city, a.state, a.country,
    a.images, a.featured, a.negotiable,
    a.category_id, a.created_at, a.tags_pt,
    c.name_pt, c.name_es
  from ads a
  left join categories c on c.id = a.category_id
  where a.status = 'active'
    and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true)
  order by
    case
      when p_city is not null and extensions.unaccent(lower(a.city)) = extensions.unaccent(lower(p_city)) then 3
      when p_state is not null and extensions.unaccent(lower(a.state)) = extensions.unaccent(lower(p_state)) then 2
      when p_country is not null and extensions.unaccent(lower(a.country)) = extensions.unaccent(lower(p_country)) then 1
      else 0
    end desc,
    a.created_at desc
  limit least(greatest(coalesce(p_limit, 12), 0), 50);
$function$;
revoke all on function public.get_localized_recent_ads(text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_localized_recent_ads(text,text,text,integer) to public;
grant execute on function public.get_localized_recent_ads(text,text,text,integer) to anon;
grant execute on function public.get_localized_recent_ads(text,text,text,integer) to authenticated;
grant execute on function public.get_localized_recent_ads(text,text,text,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_localized_top_sellers(p_city text, p_state text, p_country text, p_limit integer DEFAULT 4)
 RETURNS TABLE(id uuid, slug text, name text, avatar_url text, verified boolean, active_ads bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.id,
    p.slug,
    p.name,
    p.avatar_url,
    p.verified,
    count(a.id)::BIGINT AS active_ads
  FROM profiles p
  JOIN ads a ON a.user_id = p.id
  WHERE p.verified = true AND a.status = 'active'
  GROUP BY p.id, p.slug, p.name, p.avatar_url, p.verified, p.city, p.state, p.country
  ORDER BY
    CASE
      WHEN p_city IS NOT NULL AND p.city ILIKE p_city THEN 1
      WHEN p_state IS NOT NULL AND p.state ILIKE p_state THEN 2
      WHEN p_country IS NOT NULL AND p.country ILIKE p_country THEN 3
      ELSE 4
    END ASC,
    count(a.id) DESC
  LIMIT p_limit;
END;
$function$;
revoke all on function public.get_localized_top_sellers(text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_localized_top_sellers(text,text,text,integer) to public;
grant execute on function public.get_localized_top_sellers(text,text,text,integer) to anon;
grant execute on function public.get_localized_top_sellers(text,text,text,integer) to authenticated;
grant execute on function public.get_localized_top_sellers(text,text,text,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_platform_stats()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'total_ads',       count(*),
    'total_cities',    count(distinct city)    filter (where city <> ''),
    'total_countries', count(distinct country) filter (where country <> ''),
    'total_bovinos',   count(*)                filter (where category_id = 'cat-bovinos'),
    'total_machines',  count(*)                filter (where category_id = 'cat-maquinas'),
    'total_sellers',   (select count(*) from profiles p
                         where not exists (select 1 from user_secrets us where us.id = p.id and us.is_blocked = true)),
    'total_auctions',  (select count(*) from auctions where status in ('scheduled', 'live'))
  )
  from ads a
  where a.status = 'active'
    and not exists (select 1 from user_secrets us where us.id = a.user_id and us.is_blocked = true);
$function$;
revoke all on function public.get_platform_stats() from public, anon, authenticated, service_role;
grant execute on function public.get_platform_stats() to public;
grant execute on function public.get_platform_stats() to anon;
grant execute on function public.get_platform_stats() to authenticated;
grant execute on function public.get_platform_stats() to service_role;
CREATE OR REPLACE FUNCTION public.get_popular_tags(p_lang text, p_limit integer DEFAULT 6)
 RETURNS TABLE(term text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT term
  FROM search_metrics
  WHERE lang = p_lang
  GROUP BY term
  ORDER BY count(*) DESC
  LIMIT p_limit;
$function$;
revoke all on function public.get_popular_tags(text,integer) from public, anon, authenticated, service_role;
grant execute on function public.get_popular_tags(text,integer) to public;
grant execute on function public.get_popular_tags(text,integer) to anon;
grant execute on function public.get_popular_tags(text,integer) to authenticated;
grant execute on function public.get_popular_tags(text,integer) to service_role;
CREATE OR REPLACE FUNCTION public.get_seller_phone(p_ad_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_phone   text;
begin
  if v_user_id is null then return null; end if;
  if not public.check_rate_limit('get_seller_phone_' || v_user_id::text, 20, 60) then return null; end if;

  select us.phone_whatsapp into v_phone
    from ads ad join user_secrets us on us.id = ad.user_id
   where ad.id = p_ad_id and ad.status = 'active' and us.is_blocked is not true;
  return v_phone;
end $function$;
revoke all on function public.get_seller_phone(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_seller_phone(uuid) to authenticated;
grant execute on function public.get_seller_phone(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.get_seller_stats(p_seller_id uuid)
 RETURNS TABLE(total_reviews bigint, avg_rating numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    count(*)::bigint as total_reviews,
    coalesce(avg(rating), 0)::numeric as avg_rating
  FROM seller_reviews
  WHERE seller_id = p_seller_id;
END;
$function$;
revoke all on function public.get_seller_stats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_seller_stats(uuid) to public;
grant execute on function public.get_seller_stats(uuid) to anon;
grant execute on function public.get_seller_stats(uuid) to authenticated;
grant execute on function public.get_seller_stats(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.get_subcategory_counts(p_category_id text)
 RETURNS TABLE(subcategory_id text, ad_count bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select ads.subcategory_id, count(*)
    from public.ads
   where ads.category_id = p_category_id
     and ads.status = 'active'
     and ads.subcategory_id is not null
   group by ads.subcategory_id;
$function$;
revoke all on function public.get_subcategory_counts(text) from public, anon, authenticated, service_role;
grant execute on function public.get_subcategory_counts(text) to service_role;
grant execute on function public.get_subcategory_counts(text) to anon;
grant execute on function public.get_subcategory_counts(text) to authenticated;
CREATE OR REPLACE FUNCTION public.get_system_health_metrics()
 RETURNS TABLE(pg_connections_active integer, pg_connections_max integer, db_size_bytes bigint, webhook_failures_24h integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    (SELECT count(*)::INTEGER FROM pg_stat_activity),
    (SELECT setting::INTEGER FROM pg_settings WHERE name = 'max_connections'),
    pg_database_size(current_database()),
    (SELECT count(*)::INTEGER FROM public.webhook_failures WHERE created_at > now() - interval '24 hours' and reason <> 'sem_vinculo');
END;
$function$;
revoke all on function public.get_system_health_metrics() from public, anon, authenticated, service_role;
grant execute on function public.get_system_health_metrics() to service_role;
CREATE OR REPLACE FUNCTION public.get_user_ad_stats(p_user_id uuid)
 RETURNS TABLE(total_ads bigint, active_ads bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    count(*) as total_ads,
    count(*) filter (where status = 'active') as active_ads
  from ads
  where user_id = auth.uid();
$function$;
revoke all on function public.get_user_ad_stats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_user_ad_stats(uuid) to authenticated;
grant execute on function public.get_user_ad_stats(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.guard_ad_featured()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_highlight_count integer;
  v_current_count integer;
  v_wants_featured boolean;
begin
  v_wants_featured := coalesce(new.featured, false);

  if auth.role() = 'service_role' or public.is_admin() then
    -- Checa o teto só quando o destaque está LIGANDO agora — em INSERT
    -- (sem OLD) isso é só new.featured=true; em UPDATE, só quando
    -- realmente estava desligado antes.
    if v_wants_featured and (tg_op = 'INSERT' or old.featured is distinct from true) then

      if new.status is distinct from 'active'::public.ad_status then
        raise exception
          'ads: so e possivel destacar um anuncio ativo'
          using errcode = 'P0001';
      end if;

      select p.highlight_count
        into v_highlight_count
        from public.user_secrets us
        left join public.plans p on p.id::text = us.plan_id
       where us.id = new.user_id;

      if v_highlight_count is null then
        select highlight_count
          into v_highlight_count
          from public.plans
         where is_active and price = 0
         order by sort_order
         limit 1;
      end if;

      if v_highlight_count is not null then
        select count(*)
          into v_current_count
          from public.ads
         where user_id = new.user_id
           and featured = true
           and (tg_op = 'INSERT' or id <> new.id);

        if v_current_count >= v_highlight_count then
          raise exception
            'ads: limite de % destaques simultaneos do plano deste vendedor atingido', v_highlight_count
            using errcode = 'P0001';
        end if;
      end if;
    end if;

    return new;
  end if;

  -- Não-admin: nunca pode ligar featured, nem no INSERT nem no UPDATE.
  if tg_op = 'INSERT' then
    if v_wants_featured then
      raise exception
        'ads.featured so pode ser alterado pela moderacao'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.featured is distinct from old.featured then
    raise exception
      'ads.featured so pode ser alterado pela moderacao'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_ad_featured() from public, anon, authenticated, service_role;
grant execute on function public.guard_ad_featured() to service_role;
CREATE OR REPLACE FUNCTION public.guard_ad_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() or auth.uid() is null then
    return new;
  end if;

  if new.status is null or new.status not in ('pending'::public.ad_status, 'draft'::public.ad_status) then
    raise exception 'ads: um anuncio novo so pode ser rascunho ou ir para a moderacao.'
      using errcode = '42501';
  end if;

  new.created_at  := now();
  new.updated_at  := now();
  new.expires_at  := null;
  new.views_count := 0;
  new.slug        := null; -- gerado por ads_set_slug, que roda depois
  return new;
end;
$function$;
revoke all on function public.guard_ad_insert() from public, anon, authenticated, service_role;
grant execute on function public.guard_ad_insert() to service_role;
CREATE OR REPLACE FUNCTION public.guard_ad_media_urls()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_base text;
  v_url text;
  v_ok boolean;
begin
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  -- Endereco do proprio projeto, tirado do emissor da sessao
  -- (https://<ref>.supabase.co/auth/v1): vale igual em producao e staging.
  v_base := regexp_replace(coalesce(auth.jwt() ->> 'iss', ''), '/auth/v1/?$', '') || '/storage/v1/object/public/';
  if v_base !~ '^https://' then
    raise exception 'ads: nao foi possivel validar as midias desta sessao.' using errcode = '42501';
  end if;

  -- O que ja estava gravado continua valendo ao editar (fotos antigas).
  foreach v_url in array coalesce(new.images, '{}'::text[]) loop
    v_ok := v_url is not null and starts_with(v_url, v_base || 'ad-images/') and v_url !~ '(\.\.|[[:space:]"''<>\\])';
    if not v_ok and tg_op = 'UPDATE' then
      v_ok := coalesce(v_url = any (old.images), false);
    end if;
    if not v_ok then
      raise exception 'ads: as fotos precisam ser enviadas pelo site.' using errcode = '42501';
    end if;
  end loop;

  if coalesce(new.video_url, '') <> ''
     and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url)
     and (not starts_with(new.video_url, v_base || 'ad-videos/') or new.video_url ~ '(\.\.|[[:space:]"''<>\\])') then
    raise exception 'ads: o video precisa ser enviado pelo site.' using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_ad_media_urls() from public, anon, authenticated, service_role;
grant execute on function public.guard_ad_media_urls() to service_role;
CREATE OR REPLACE FUNCTION public.guard_ad_moderation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'active'::public.ad_status then
      raise exception
        'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- 2026-12-25: o dono nao escolhe a validade nem a data de criacao.
  if auth.uid() is not null then
    new.expires_at := old.expires_at;
    new.created_at := old.created_at;
  end if;

  if old.status = 'deleted'::public.ad_status and new.status is distinct from 'deleted'::public.ad_status then
    raise exception
      'ads: um anuncio excluido nao pode ser reativado.'
      using errcode = '42501';
  end if;

  -- 2026-12-29: rascunho e so o anuncio que nunca foi enviado. Uma aba antiga
  -- gravava por cima e tirava do ar um anuncio ja aprovado.
  if new.status = 'draft'::public.ad_status and old.status is distinct from 'draft'::public.ad_status then
    raise exception
      'ads: um anuncio ja enviado nao volta a ser rascunho.'
      using errcode = '42501';
  end if;

  -- BRECHA FECHADA (2026-12-24): so um anuncio ATIVO pode ser pausado: assim
  -- 'paused' sempre significa 'ja foi aprovado'.
  if new.status = 'paused'::public.ad_status
     and old.status is distinct from 'active'::public.ad_status
     and old.status is distinct from 'paused'::public.ad_status then
    raise exception
      'ads: so e possivel pausar um anuncio ativo.'
      using errcode = '42501';
  end if;

  -- 2026-12-25: pausar, ou regravar um anuncio pausado, nao pode alterar o
  -- conteudo -- senao a reativacao logo abaixo publicaria a edicao sem
  -- moderacao.
  if new.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar um anuncio ao pausar (ou pausado) requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status = 'active'::public.ad_status and old.status = 'paused'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','status','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: reativar e editar ao mesmo tempo requer nova moderacao. Salve a edicao separadamente.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.status = 'active'::public.ad_status and old.status is distinct from 'active'::public.ad_status then
    raise exception
      'ads: apenas moderacao pode ativar um anuncio. Envie para pending.'
      using errcode = '42501';
  end if;

  if old.status = 'active'::public.ad_status and new.status = 'active'::public.ad_status then
    if (to_jsonb(new) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
       is distinct from
       (to_jsonb(old) - array['updated_at','views_count','search_vector','fts','featured','expires_at'])
    then
      raise exception
        'ads: editar anuncio ativo requer nova moderacao. Envie o status para pending.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_ad_moderation() from public, anon, authenticated, service_role;
grant execute on function public.guard_ad_moderation() to service_role;
CREATE OR REPLACE FUNCTION public.guard_ad_rejection_reason()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Fora de 'rejected' o motivo nao existe mais (e nunca aparece ao publico).
  if new.status is distinct from 'rejected'::public.ad_status then
    new.rejection_reason := null;
  elsif not (auth.role() = 'service_role' or public.is_admin()) then
    new.rejection_reason := case when tg_op = 'UPDATE' then old.rejection_reason end;
  end if;
  return new;
end;
$function$;
revoke all on function public.guard_ad_rejection_reason() from public, anon, authenticated, service_role;
grant execute on function public.guard_ad_rejection_reason() to service_role;
CREATE OR REPLACE FUNCTION public.guard_ads_views_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;
  new.views_count := old.views_count;
  return new;
end;
$function$;
revoke all on function public.guard_ads_views_count() from public, anon, authenticated, service_role;
grant execute on function public.guard_ads_views_count() to service_role;
CREATE OR REPLACE FUNCTION public.guard_auctions_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  if new.current_bid is not null or new.winner_id is not null then
    raise exception 'auctions: current_bid e winner_id so mudam pelo sistema de lances.'
      using errcode = '42501';
  end if;
  new.status := 'scheduled';
  new.created_at := now();
  return new;
end;
$function$;
revoke all on function public.guard_auctions_insert() from public, anon, authenticated, service_role;
grant execute on function public.guard_auctions_insert() to public;
grant execute on function public.guard_auctions_insert() to service_role;
CREATE OR REPLACE FUNCTION public.guard_auctions_owner_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_tem_lance boolean;
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return coalesce(new, old);
  end if;

  select exists (select 1 from public.auction_bids b where b.auction_id = old.id) into v_tem_lance;

  if tg_op = 'DELETE' then
    if v_tem_lance then
      raise exception 'auctions: um leilao com lances nao pode ser apagado pelo vendedor.'
        using errcode = '42501';
    end if;
    return old;
  end if;

  if new.current_bid is distinct from old.current_bid
  or new.winner_id   is distinct from old.winner_id then
    raise exception 'auctions: current_bid e winner_id so mudam pelo sistema de lances.'
      using errcode = '42501';
  end if;

  if v_tem_lance and (to_jsonb(new) is distinct from to_jsonb(old)) then
    raise exception 'auctions: um leilao com lances nao pode ser alterado pelo vendedor.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_auctions_owner_write() from public, anon, authenticated, service_role;
grant execute on function public.guard_auctions_owner_write() to service_role;
CREATE OR REPLACE FUNCTION public.guard_profile_verification()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;

  if new.verified   is distinct from old.verified
  or new.kyc_status is distinct from old.kyc_status then
    raise exception
      'profiles: verified e kyc_status so podem ser alterados pelo service_role'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_profile_verification() from public, anon, authenticated, service_role;
grant execute on function public.guard_profile_verification() to public;
grant execute on function public.guard_profile_verification() to anon;
grant execute on function public.guard_profile_verification() to authenticated;
grant execute on function public.guard_profile_verification() to service_role;
CREATE OR REPLACE FUNCTION public.guard_user_secrets_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  new.email := old.email;
  return new;
end;
$function$;
revoke all on function public.guard_user_secrets_email() from public, anon, authenticated, service_role;
grant execute on function public.guard_user_secrets_email() to service_role;
CREATE OR REPLACE FUNCTION public.guard_user_secrets_kyc_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;

  if (new.document_number is distinct from old.document_number
   or new.document_type   is distinct from old.document_type
   or new.kyc_doc_url     is distinct from old.kyc_doc_url
   or new.kyc_selfie_url  is distinct from old.kyc_selfie_url)
  and public.usuario_kyc_aprovado(old.id) then
    raise exception 'user_secrets: documento nao pode ser alterado depois da verificacao aprovada.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_user_secrets_kyc_lock() from public, anon, authenticated, service_role;
grant execute on function public.guard_user_secrets_kyc_lock() to service_role;
CREATE OR REPLACE FUNCTION public.guard_user_secrets_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- service_role (rotas de API, webhooks, jobs) e superusuários passam direto.
  if current_user in ('service_role', 'postgres', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.is_admin           is distinct from old.is_admin
    or new.is_blocked         is distinct from old.is_blocked
    or new.plan               is distinct from old.plan
    or new.plan_id             is distinct from old.plan_id
    or new.stripe_customer_id is distinct from old.stripe_customer_id then
      raise exception
        'user_secrets: is_admin, is_blocked, plan, plan_id e stripe_customer_id só podem ser alterados pelo service_role'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- tg_op = 'INSERT': a linha normal nasce via trigger
  -- on_profile_created_secret (SECURITY DEFINER, passa direto pelo ramo
  -- acima). Este ramo só existe pra cobrir o INSERT que upsert() dispara
  -- via ON CONFLICT DO UPDATE quando a linha já existe (ver policy acima) —
  -- bloqueia só quem tentar nascer já com coluna privilegiada fora do
  -- default, sem impedir o upsert legítimo de campos não-privilegiados.
  if coalesce(new.is_admin, false)   is distinct from false
  or coalesce(new.is_blocked, false) is distinct from false
  or coalesce(new.plan, 'free')      is distinct from 'free'
  or new.plan_id is not null
  or new.stripe_customer_id is not null then
    raise exception
      'user_secrets: is_admin, is_blocked, plan, plan_id e stripe_customer_id só podem ser definidos pelo service_role'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
revoke all on function public.guard_user_secrets_privileged_columns() from public, anon, authenticated, service_role;
grant execute on function public.guard_user_secrets_privileged_columns() to public;
grant execute on function public.guard_user_secrets_privileged_columns() to anon;
grant execute on function public.guard_user_secrets_privileged_columns() to authenticated;
grant execute on function public.guard_user_secrets_privileged_columns() to service_role;
CREATE OR REPLACE FUNCTION public.handle_new_profile_secret()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.user_secrets (id, email)
  values (new.id, (select email from auth.users where id = new.id))
  on conflict (id) do update set email = excluded.email where public.user_secrets.email is null;
  return new;
end;
$function$;
revoke all on function public.handle_new_profile_secret() from public, anon, authenticated, service_role;
grant execute on function public.handle_new_profile_secret() to service_role;
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ BEGIN INSERT INTO public.profiles (id, name) VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', '')); RETURN NEW; END; $function$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;
grant execute on function public.handle_new_user() to service_role;
CREATE OR REPLACE FUNCTION public.increment_ad_view_safe(p_ad_id uuid, p_ip_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_debounce_window INTERVAL := INTERVAL '30 minutes';
  v_existing        RECORD;
BEGIN
  -- Verificar se já existe view recente deste IP para este anúncio
  SELECT * INTO v_existing
  FROM ad_view_debounce
  WHERE ad_id = p_ad_id AND ip_hash = p_ip_hash;
  IF FOUND THEN
    -- Já visto recentemente — verificar se o debounce expirou
    IF v_existing.viewed_at > NOW() - v_debounce_window THEN
      RETURN FALSE; -- Dentro do debounce, não contar
    END IF;
    -- Debounce expirado — atualizar timestamp
    UPDATE ad_view_debounce
    SET viewed_at = NOW()
    WHERE ad_id = p_ad_id AND ip_hash = p_ip_hash;
  ELSE
    -- Primeira vez — inserir registro de debounce
    INSERT INTO ad_view_debounce (ad_id, ip_hash)
    VALUES (p_ad_id, p_ip_hash)
    ON CONFLICT (ad_id, ip_hash) DO UPDATE SET viewed_at = NOW();
  END IF;
  -- Incrementar o contador de views
  UPDATE ads
  SET views_count = COALESCE(views_count, 0) + 1
  WHERE id = p_ad_id;
  RETURN TRUE;
EXCEPTION WHEN OTHERS THEN
  RETURN FALSE;
END;
$function$;
revoke all on function public.increment_ad_view_safe(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.increment_ad_view_safe(uuid,text) to service_role;
CREATE OR REPLACE FUNCTION public.increment_ad_view_safe(p_ad_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_origem text := coalesce(
    nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip',
    auth.uid()::text,
    'sem-origem');
begin
  if public.increment_ad_view_safe(p_ad_id, left(md5(v_origem || p_ad_id::text), 16)) then
    insert into ad_views_daily (ad_id, view_date, views_count)
    values (p_ad_id, current_date, 1)
    on conflict (ad_id, view_date)
    do update set views_count = ad_views_daily.views_count + 1;
  end if;
end;
$function$;
revoke all on function public.increment_ad_view_safe(uuid) from public, anon, authenticated, service_role;
grant execute on function public.increment_ad_view_safe(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.increment_ad_views(p_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ UPDATE ads SET views_count = views_count + 1 WHERE id = p_id; $function$;
revoke all on function public.increment_ad_views(uuid) from public, anon, authenticated, service_role;
grant execute on function public.increment_ad_views(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.is_ad_owner(p_ad_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.ads
    where id = p_ad_id and user_id = p_user_id and status = 'active'
  );
$function$;
revoke all on function public.is_ad_owner(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_ad_owner(uuid,uuid) to service_role;
grant execute on function public.is_ad_owner(uuid,uuid) to anon;
grant execute on function public.is_ad_owner(uuid,uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.user_secrets
       where id = auth.uid() and is_admin = true
     );
end;
$function$;
revoke all on function public.is_admin() from public, anon, authenticated, service_role;
grant execute on function public.is_admin() to anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_admin() to service_role;
CREATE OR REPLACE FUNCTION public.is_email_confirmed()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return exists (
    select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null
  );
end;
$function$;
revoke all on function public.is_email_confirmed() from public, anon, authenticated, service_role;
grant execute on function public.is_email_confirmed() to service_role;
grant execute on function public.is_email_confirmed() to authenticated;
CREATE OR REPLACE FUNCTION public.is_secret_setting_key(k text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select k = any (array[
    'stripe_secret_key', 'stripe_webhook_secret',
    'mp_access_token', 'mp_webhook_secret',
    'pagarme_api_key', 'pagarme_webhook_secret',
    'asaas_api_key', 'asaas_webhook_token',
    'resend_api_key', 'smtp_password',
    's3_access_key', 's3_secret_key'
  ]);
$function$;
revoke all on function public.is_secret_setting_key(text) from public, anon, authenticated, service_role;
grant execute on function public.is_secret_setting_key(text) to public;
grant execute on function public.is_secret_setting_key(text) to anon;
grant execute on function public.is_secret_setting_key(text) to authenticated;
grant execute on function public.is_secret_setting_key(text) to service_role;
CREATE OR REPLACE FUNCTION public.is_valid_bid_amount(p_amount numeric)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select p_amount is not null
     and p_amount <> 'NaN'::numeric
     and p_amount <> 'Infinity'::numeric
     and p_amount <> '-Infinity'::numeric
     and p_amount > 0;
$function$;
revoke all on function public.is_valid_bid_amount(numeric) from public, anon, authenticated, service_role;
grant execute on function public.is_valid_bid_amount(numeric) to anon;
grant execute on function public.is_valid_bid_amount(numeric) to authenticated;
grant execute on function public.is_valid_bid_amount(numeric) to service_role;
CREATE OR REPLACE FUNCTION public.liberar_destaque_fora_do_ar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.featured and new.status in
     ('expired'::public.ad_status, 'deleted'::public.ad_status, 'rejected'::public.ad_status) then
    new.featured := false;
  end if;
  return new;
end;
$function$;
revoke all on function public.liberar_destaque_fora_do_ar() from public, anon, authenticated, service_role;
grant execute on function public.liberar_destaque_fora_do_ar() to service_role;
CREATE OR REPLACE FUNCTION public.log_admin_action(p_action text, p_target_type text, p_target_id text DEFAULT NULL::text, p_details jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem registrar ações de auditoria.' using errcode = '42501';
  end if;
  insert into public.admin_audit_log (admin_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, p_details);
end;
$function$;
revoke all on function public.log_admin_action(text,text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.log_admin_action(text,text,text,jsonb) to service_role;
grant execute on function public.log_admin_action(text,text,text,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION public.marcar_conversa_lida(p_ad_id uuid, p_outro_id uuid)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with m as (
    update public.messages set read_at = now()
     where receiver_id = (select auth.uid())
       and sender_id = p_outro_id
       and ad_id = p_ad_id
       and read_at is null
    returning 1)
  select count(*)::integer from m;
$function$;
revoke all on function public.marcar_conversa_lida(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.marcar_conversa_lida(uuid,uuid) to service_role;
grant execute on function public.marcar_conversa_lida(uuid,uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.pendencias_admin(p_desde timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with itens as (
    select 'cadastro' as tipo, concat_ws(', ', coalesce(nullif(p.display_name, ''), p.name, 'Sem nome'), nullif(p.city, ''), nullif(p.state, '')) as titulo,
           p.created_at as quando, false as pendente
      from public.profiles p where p.created_at > p_desde
    union all
    select 'anuncio', a.title_pt, greatest(a.created_at, a.updated_at), true from public.ads a where a.status = 'pending'
    union all
    select 'denuncia', r.reason, r.created_at, true from public.reports r where r.status = 'pending'
    union all
    select 'verificacao', coalesce(p.name, 'Sem nome'), v.created_at, true
      from public.verification_requests v left join public.profiles p on p.id = v.user_id where v.status = 'pending'
    union all
    select 'contato', concat_ws(': ', c.name, c.subject), case when c.subject = 'Divulgar leilão' then null else c.created_at end, true
      from public.contact_messages c where c.resolved_at is null and c.replied_at is null
  )
  select jsonb_build_object(
    'agora', now(),
    'novos', coalesce((select jsonb_agg(jsonb_build_object('tipo', n.tipo, 'titulo', left(n.titulo, 120)) order by n.quando desc)
                         from (select * from itens where quando > p_desde order by quando desc limit 30) n), '[]'::jsonb),
    'total_novos', (select count(*) from itens where quando > p_desde),
    'pendentes', coalesce((select jsonb_object_agg(t.tipo, t.n) from (select tipo, count(*) n from itens where pendente group by tipo) t), '{}'::jsonb)
  );
$function$;
revoke all on function public.pendencias_admin(timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.pendencias_admin(timestamp with time zone) to service_role;
CREATE OR REPLACE FUNCTION public.place_bid_atomic(p_auction_id uuid, p_amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id   uuid := auth.uid();
  v_auction   record;
  v_bid_id    uuid;
  v_min_valid numeric;
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Não autenticado');
  end if;

  if not exists (select 1 from auth.users where id = v_user_id and email_confirmed_at is not null) then
    return jsonb_build_object('success', false, 'error', 'Confirme seu e-mail antes de dar lances.');
  end if;

  if not is_valid_bid_amount(p_amount) then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select a.*, ad.user_id as seller_id
    into v_auction
    from auctions a
    join ads ad on ad.id = a.ad_id
   where a.id = p_auction_id
     for update of a;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Leilão não encontrado');
  end if;

  if v_auction.status <> 'live' then
    return jsonb_build_object('success', false, 'error', 'Leilão não está ao vivo');
  end if;

  if v_auction.end_at < now() then
    return jsonb_build_object('success', false, 'error', 'Leilão expirado');
  end if;

  if v_user_id = v_auction.seller_id then
    return jsonb_build_object('success', false, 'error', 'Vendedor não pode dar lances no próprio leilão');
  end if;

  v_min_valid := coalesce(v_auction.current_bid, v_auction.start_price) + v_auction.min_increment;
  if p_amount < v_min_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de pelo menos %s', v_min_valid),
      'min_valid', v_min_valid
    );
  end if;

  insert into auction_bids (auction_id, user_id, amount)
  values (p_auction_id, v_user_id, p_amount)
  returning id into v_bid_id;

  update auctions set current_bid = p_amount where id = p_auction_id;

  return jsonb_build_object('success', true, 'bid_id', v_bid_id, 'amount', p_amount);
exception when others then
  raise warning 'place_bid_atomic falhou para leilao %: %', p_auction_id, sqlerrm;
  return jsonb_build_object('success', false, 'error', 'Erro ao processar o lance. Tente novamente.');
end;
$function$;
revoke all on function public.place_bid_atomic(uuid,numeric) from public, anon, authenticated, service_role;
grant execute on function public.place_bid_atomic(uuid,numeric) to authenticated;
grant execute on function public.place_bid_atomic(uuid,numeric) to service_role;
CREATE OR REPLACE FUNCTION public.place_lot_bid_atomic(p_lot_id uuid, p_amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id   uuid := auth.uid();
  v_lot       record;
  v_bid_id    uuid;
  v_min_valid numeric;
  v_max_valid numeric;
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Não autenticado');
  end if;

  if not exists (select 1 from auth.users where id = v_user_id and email_confirmed_at is not null) then
    return jsonb_build_object('success', false, 'error', 'Confirme seu e-mail antes de dar lances.');
  end if;

  if public.usuario_bloqueado() then
    return jsonb_build_object('success', false, 'error', 'Sua conta está bloqueada e não pode dar lances.');
  end if;

  if not is_valid_bid_amount(p_amount) or p_amount <> round(p_amount, 2) or p_amount > 100000000 then
    return jsonb_build_object('success', false, 'error', 'Valor do lance inválido.');
  end if;

  select l.*, e.status as event_status, e.accepts_bids as event_accepts_bids, e.step as event_step
    into v_lot
    from auction_lots l
    join auction_events e on e.id = l.auction_id
   where l.id = p_lot_id
     for update of l
     for share of e;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Lote não encontrado');
  end if;

  if v_lot.event_status <> 'live' then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está ao vivo');
  end if;

  if coalesce(v_lot.event_accepts_bids, true) = false then
    return jsonb_build_object('success', false, 'error', 'Este leilão não está aceitando lances no momento');
  end if;

  if v_lot.current_bid is not null and exists (
    select 1 from auction_lot_bids b
     where b.lot_id = p_lot_id and b.user_id = v_user_id and b.amount = v_lot.current_bid
  ) then
    return jsonb_build_object('success', false, 'error', 'Você já tem o maior lance neste lote.');
  end if;

  -- Mesma conta de lib/lance-minimo.ts.
  v_min_valid := case
    when coalesce(v_lot.current_bid, 0) > 0 then v_lot.current_bid + greatest(coalesce(v_lot.event_step, 0), 0.01)
    else greatest(coalesce(v_lot.min_bid, 0), 0.01)
  end;
  if p_amount < v_min_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de pelo menos %s', v_min_valid),
      'min_valid', v_min_valid
    );
  end if;

  -- Mesma conta de lanceMaximo (lib/leiloes/lance-minimo.ts): um zero a mais, ou um
  -- lance de má-fé, travava o lote porque ninguém conseguia cobrir.
  v_max_valid := greatest(
    10 * greatest(coalesce(v_lot.current_bid, 0), coalesce(v_lot.min_bid, 0)),
    100 * coalesce(v_lot.event_step, 0),
    10000,
    v_min_valid
  );
  if p_amount > v_max_valid then
    return jsonb_build_object(
      'success', false,
      'error', format('Lance deve ser de no máximo %s', v_max_valid),
      'max_valid', v_max_valid
    );
  end if;

  insert into auction_lot_bids (lot_id, user_id, amount)
  values (p_lot_id, v_user_id, p_amount)
  returning id into v_bid_id;

  -- winner_id nao e gravado: a tabela e publica (20261226110000).
  update auction_lots set current_bid = p_amount where id = p_lot_id;

  return jsonb_build_object('success', true, 'bid_id', v_bid_id, 'amount', p_amount);
exception when others then
  raise warning 'place_lot_bid_atomic falhou para lote %: %', p_lot_id, sqlerrm;
  return jsonb_build_object('success', false, 'error', 'Erro ao processar o lance. Tente novamente.');
end;
$function$;
revoke all on function public.place_lot_bid_atomic(uuid,numeric) from public, anon, authenticated, service_role;
grant execute on function public.place_lot_bid_atomic(uuid,numeric) to authenticated;
grant execute on function public.place_lot_bid_atomic(uuid,numeric) to service_role;
CREATE OR REPLACE FUNCTION public.protect_sensitive_profile_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.role() is null or auth.role() = 'service_role' then
    return new;
  end if;

  if public.is_admin() then
    return new;
  end if;

  new.is_admin = old.is_admin;
  new.verified = old.verified;
  new.kyc_status = old.kyc_status;
  new.subscription_status = old.subscription_status;
  new.plan_id = old.plan_id;
  new.plan_expires_at = old.plan_expires_at;

  return new;
end;
$function$;
revoke all on function public.protect_sensitive_profile_fields() from public, anon, authenticated, service_role;
grant execute on function public.protect_sensitive_profile_fields() to service_role;
CREATE OR REPLACE FUNCTION public.purge_old_api_request_logs()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.api_request_logs
   where created_at < now() - interval '180 days';
end;
$function$;
revoke all on function public.purge_old_api_request_logs() from public, anon, authenticated, service_role;
grant execute on function public.purge_old_api_request_logs() to service_role;
CREATE OR REPLACE FUNCTION public.purge_old_pending_password_recovery()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.pending_password_recovery
   where created_at < now() - interval '24 hours';
end;
$function$;
revoke all on function public.purge_old_pending_password_recovery() from public, anon, authenticated, service_role;
grant execute on function public.purge_old_pending_password_recovery() to service_role;
CREATE OR REPLACE FUNCTION public.purge_old_webhook_failures()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.webhook_failures
   where created_at < now() - interval '180 days';
end;
$function$;
revoke all on function public.purge_old_webhook_failures() from public, anon, authenticated, service_role;
grant execute on function public.purge_old_webhook_failures() to service_role;
CREATE OR REPLACE FUNCTION public.recebi_mensagem_de(p_ad_id uuid, p_remetente uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
      from public.messages m
     where m.ad_id = p_ad_id
       and m.sender_id = p_remetente
       and m.receiver_id = (select auth.uid())
  );
$function$;
revoke all on function public.recebi_mensagem_de(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.recebi_mensagem_de(uuid,uuid) to service_role;
grant execute on function public.recebi_mensagem_de(uuid,uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.recusar_lance_de_bloqueado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if public.usuario_bloqueado() then
    raise exception 'Conta bloqueada.' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.recusar_lance_de_bloqueado() from public, anon, authenticated, service_role;
grant execute on function public.recusar_lance_de_bloqueado() to service_role;
CREATE OR REPLACE FUNCTION public.resolve_location(p_country text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_city text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_pais   record;
  v_estado record;
  v_cidade record;
begin
  if p_country is null or p_country = '' then
    return json_build_object('found', false);
  end if;

  select id, nome, sigla into v_pais from paises
  where extensions.unaccent(lower(nome)) ilike extensions.unaccent(lower(p_country))
  limit 1;

  if v_pais.id is null then
    return json_build_object('found', false);
  end if;

  if p_state is not null and p_state <> '' then
    select id, nome, sigla into v_estado from estados
    where pais_id = v_pais.id
      and (extensions.unaccent(lower(nome)) ilike extensions.unaccent(lower(p_state))
           or upper(sigla) = upper(p_state))
    limit 1;
  end if;

  if p_city is not null and p_city <> '' and v_estado.id is not null then
    select id, nome into v_cidade from cidades
    where estado_id = v_estado.id
      and extensions.unaccent(lower(nome)) ilike extensions.unaccent(lower(p_city))
    limit 1;
  end if;

  return json_build_object(
    'found',       true,
    'pais_id',     v_pais.id,
    'pais_nome',   v_pais.nome,
    'pais_sigla',  v_pais.sigla,
    'estado_id',   v_estado.id,
    'estado_nome', v_estado.nome,
    'estado_sigla',v_estado.sigla,
    'cidade_id',   v_cidade.id,
    'cidade_nome', v_cidade.nome
  );
end;
$function$;
revoke all on function public.resolve_location(text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.resolve_location(text,text,text) to public;
grant execute on function public.resolve_location(text,text,text) to anon;
grant execute on function public.resolve_location(text,text,text) to authenticated;
grant execute on function public.resolve_location(text,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.retirar_selo_ao_trocar_nome()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  norm constant text := '\s+';
begin
  if auth.role() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;
  if (old.verified or old.kyc_status = 'approved') and (
       lower(extensions.unaccent(regexp_replace(trim(coalesce(new.name, '')), norm, ' ', 'g')))
         is distinct from lower(extensions.unaccent(regexp_replace(trim(coalesce(old.name, '')), norm, ' ', 'g')))
    or lower(extensions.unaccent(regexp_replace(trim(coalesce(new.display_name, '')), norm, ' ', 'g')))
         is distinct from lower(extensions.unaccent(regexp_replace(trim(coalesce(old.display_name, '')), norm, ' ', 'g')))
  ) then
    new.verified := false;
    new.kyc_status := 'none';
  end if;
  return new;
end;
$function$;
revoke all on function public.retirar_selo_ao_trocar_nome() from public, anon, authenticated, service_role;
grant execute on function public.retirar_selo_ao_trocar_nome() to service_role;
CREATE OR REPLACE FUNCTION public.revert_coupon_usage(p_coupon_id uuid, p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.revert_coupon_usage(p_coupon_id);
  delete from public.coupon_redemptions where coupon_id = p_coupon_id and user_id = p_user_id;
end;
$function$;
revoke all on function public.revert_coupon_usage(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.revert_coupon_usage(uuid,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.revert_coupon_usage(p_coupon_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE coupons
  SET usage_count = GREATEST(usage_count - 1, 0)
  WHERE id = p_coupon_id;
END;
$function$;
revoke all on function public.revert_coupon_usage(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revert_coupon_usage(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.rpc_check_message_rate_limit()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    return false;
  end if;
  return public.check_rate_limit('message_user_' || v_user_id::text, 10, 60);
end;
$function$;
revoke all on function public.rpc_check_message_rate_limit() from public, anon, authenticated, service_role;
grant execute on function public.rpc_check_message_rate_limit() to service_role;
grant execute on function public.rpc_check_message_rate_limit() to authenticated;
CREATE OR REPLACE FUNCTION public.rpc_check_report_rate_limit(p_ad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_visitante text := public.visitante_anonimo();
begin
  return public.check_rate_limit(case
    when v_user_id is not null then 'report_user_' || v_user_id::text
    when v_visitante is not null then 'report_visitante_' || v_visitante
    else 'report_ad_' || p_ad_id::text end, 5, 60);
end $function$;
revoke all on function public.rpc_check_report_rate_limit(uuid) from public, anon, authenticated, service_role;
grant execute on function public.rpc_check_report_rate_limit(uuid) to service_role;
grant execute on function public.rpc_check_report_rate_limit(uuid) to anon;
grant execute on function public.rpc_check_report_rate_limit(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.rpc_check_video_upload_rate_limit()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    return false;
  end if;
  return public.check_rate_limit('video_upload_' || v_user_id::text, 10, 600);
end;
$function$;
revoke all on function public.rpc_check_video_upload_rate_limit() from public, anon, authenticated, service_role;
grant execute on function public.rpc_check_video_upload_rate_limit() to service_role;
grant execute on function public.rpc_check_video_upload_rate_limit() to authenticated;
CREATE OR REPLACE FUNCTION public.schedule_ad_quota_enforcement(p_user_id uuid, p_max_ads integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_active_count integer;
begin
  select count(*) into v_active_count
    from public.ads
   where user_id = p_user_id and status = 'active'::public.ad_status;

  if v_active_count > p_max_ads then
    insert into public.ad_quota_pending (user_id, max_ads, deadline)
    values (p_user_id, p_max_ads, now() + interval '7 days')
    on conflict (user_id) do update
      set max_ads = excluded.max_ads,
          -- Reduz o prazo se a cota apertou de novo antes do primeiro vencer,
          -- mas nunca o estica além do já concedido (evita reset infinito de
          -- prazo por trocas repetidas de plano).
          deadline = least(public.ad_quota_pending.deadline, excluded.deadline),
          created_at = public.ad_quota_pending.created_at;
  else
    -- Cota nova comporta os anúncios ativos (ex.: upgrade revertendo um
    -- downgrade pendente) — nenhuma pendência faz sentido.
    delete from public.ad_quota_pending where user_id = p_user_id;
  end if;
end;
$function$;
revoke all on function public.schedule_ad_quota_enforcement(uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.schedule_ad_quota_enforcement(uuid,integer) to service_role;
CREATE OR REPLACE FUNCTION public.search_ads(p_query text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_country text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_price_min numeric DEFAULT NULL::numeric, p_price_max numeric DEFAULT NULL::numeric, p_featured boolean DEFAULT NULL::boolean, p_cursor_created_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 21)
 RETURNS TABLE(id uuid, title_pt text, description text, price numeric, currency text, category_id text, country text, state text, city text, location_text text, images text[], status text, featured boolean, views_count integer, created_at timestamp with time zone, user_id uuid, seller_name text, seller_verified boolean, rank real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select
    a.id, a.title_pt, a.description, a.price, a.currency,
    a.category_id, a.country, a.state, a.city, a.location_text, a.images,
    a.status::text, a.featured, a.views_count,
    a.created_at, a.user_id,
    p.name    as seller_name,
    p.verified as seller_verified,
    case when p_query is not null and p_query <> ''
      then ts_rank(a.search_vector, websearch_to_tsquery('portuguese', extensions.unaccent(p_query)))
      else 0
    end as rank
  from ads a
  left join profiles p on p.id = a.user_id
  where
    a.status = 'active'
    and (p_query is null or p_query = '' or
         a.search_vector @@ websearch_to_tsquery('portuguese', extensions.unaccent(p_query)) or
         a.title_pt ilike '%' || p_query || '%')
    and (p_category is null or a.category_id = p_category)
    and (p_country is null or extensions.unaccent(lower(a.country)) ilike extensions.unaccent(lower(p_country)))
    and (
      p_state is null or
      extensions.unaccent(lower(a.state)) ilike extensions.unaccent(lower(p_state)) or
      exists (
        select 1 from estados e
        where e.sigla = upper(a.state)
          and extensions.unaccent(lower(e.nome)) ilike extensions.unaccent(lower(p_state))
      )
    )
    and (p_city is null or extensions.unaccent(lower(a.city)) ilike extensions.unaccent(lower(p_city)))
    and (p_price_min is null or a.price >= p_price_min)
    and (p_price_max is null or a.price <= p_price_max)
    and (p_featured is null or a.featured = p_featured)
    and (p_cursor_created_at is null or p_cursor_id is null or
         (a.created_at, a.id) < (p_cursor_created_at, p_cursor_id))
  order by
    case when p_query is not null and p_query <> ''
      then ts_rank(a.search_vector, websearch_to_tsquery('portuguese', extensions.unaccent(p_query)))
      else 0
    end desc,
    a.featured desc,
    a.created_at desc,
    a.id desc
  limit p_limit;
$function$;
revoke all on function public.search_ads(text,text,text,text,text,numeric,numeric,boolean,timestamp with time zone,uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.search_ads(text,text,text,text,text,numeric,numeric,boolean,timestamp with time zone,uuid,integer) to public;
grant execute on function public.search_ads(text,text,text,text,text,numeric,numeric,boolean,timestamp with time zone,uuid,integer) to anon;
grant execute on function public.search_ads(text,text,text,text,text,numeric,numeric,boolean,timestamp with time zone,uuid,integer) to authenticated;
grant execute on function public.search_ads(text,text,text,text,text,numeric,numeric,boolean,timestamp with time zone,uuid,integer) to service_role;
CREATE OR REPLACE FUNCTION public.search_ads_ids_within_radius(p_lat double precision, p_lng double precision, p_radius_km double precision, p_limit integer DEFAULT 300)
 RETURNS TABLE(id uuid, distance_km double precision)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select
    a.id,
    extensions.earth_distance(
      extensions.ll_to_earth(p_lat, p_lng),
      extensions.ll_to_earth(a.lat, a.lng)
    ) / 1000.0 as distance_km
  from public.ads a
  where a.status = 'active'
    and a.lat is not null
    and a.lng is not null
    and p_lat is not null
    and p_lng is not null
    and p_radius_km > 0
    and extensions.earth_box(
          extensions.ll_to_earth(p_lat, p_lng),
          p_radius_km * 1000
        ) @> extensions.ll_to_earth(a.lat, a.lng)
    and extensions.earth_distance(
          extensions.ll_to_earth(p_lat, p_lng),
          extensions.ll_to_earth(a.lat, a.lng)
        ) <= p_radius_km * 1000
  order by distance_km asc
  limit greatest(p_limit, 1);
$function$;
revoke all on function public.search_ads_ids_within_radius(double precision,double precision,double precision,integer) from public, anon, authenticated, service_role;
grant execute on function public.search_ads_ids_within_radius(double precision,double precision,double precision,integer) to public;
grant execute on function public.search_ads_ids_within_radius(double precision,double precision,double precision,integer) to service_role;
grant execute on function public.search_ads_ids_within_radius(double precision,double precision,double precision,integer) to anon;
grant execute on function public.search_ads_ids_within_radius(double precision,double precision,double precision,integer) to authenticated;
CREATE OR REPLACE FUNCTION public.set_ads_slug()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := public.slugify(coalesce(NULLIF(trim(NEW.title_pt), ''), 'anuncio')) || '-' || substr(NEW.id::text, 1, 8);
  END IF;
  RETURN NEW;
END;
$function$;
revoke all on function public.set_ads_slug() from public, anon, authenticated, service_role;
grant execute on function public.set_ads_slug() to public;
grant execute on function public.set_ads_slug() to anon;
grant execute on function public.set_ads_slug() to authenticated;
grant execute on function public.set_ads_slug() to service_role;
CREATE OR REPLACE FUNCTION public.set_auction_events_slug()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := public.slugify(coalesce(NULLIF(trim(NEW.title), ''), 'leilao')) || '-' || substr(NEW.id::text, 1, 8);
  END IF;
  RETURN NEW;
END;
$function$;
revoke all on function public.set_auction_events_slug() from public, anon, authenticated, service_role;
grant execute on function public.set_auction_events_slug() to public;
grant execute on function public.set_auction_events_slug() to anon;
grant execute on function public.set_auction_events_slug() to authenticated;
grant execute on function public.set_auction_events_slug() to service_role;
CREATE OR REPLACE FUNCTION public.set_eventos_slug()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := public.slugify(NEW.title) || '-' || substr(NEW.id::text, 1, 8);
  END IF;
  RETURN NEW;
END;
$function$;
revoke all on function public.set_eventos_slug() from public, anon, authenticated, service_role;
grant execute on function public.set_eventos_slug() to public;
grant execute on function public.set_eventos_slug() to service_role;
CREATE OR REPLACE FUNCTION public.set_profile_kyc_pending()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'pending' then
    update public.profiles
       set kyc_status = 'pending'
     where id = new.user_id
       and kyc_status is distinct from 'approved';
  end if;
  return new;
end;
$function$;
revoke all on function public.set_profile_kyc_pending() from public, anon, authenticated, service_role;
grant execute on function public.set_profile_kyc_pending() to service_role;
CREATE OR REPLACE FUNCTION public.set_profiles_slug()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := public.slugify(
      coalesce(NULLIF(trim(NEW.display_name), ''), NULLIF(trim(NEW.name), ''), 'vendedor')
    ) || '-' || substr(NEW.id::text, 1, 8);
  END IF;
  RETURN NEW;
END;
$function$;
revoke all on function public.set_profiles_slug() from public, anon, authenticated, service_role;
grant execute on function public.set_profiles_slug() to public;
grant execute on function public.set_profiles_slug() to anon;
grant execute on function public.set_profiles_slug() to authenticated;
grant execute on function public.set_profiles_slug() to service_role;
CREATE OR REPLACE FUNCTION public.slugify(input text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'extensions'
AS $function$
  select trim(both '-' from regexp_replace(
    lower(extensions.unaccent(coalesce(input, ''))),
    '[^a-z0-9]+', '-', 'g'
  ));
$function$;
revoke all on function public.slugify(text) from public, anon, authenticated, service_role;
grant execute on function public.slugify(text) to public;
grant execute on function public.slugify(text) to anon;
grant execute on function public.slugify(text) to authenticated;
grant execute on function public.slugify(text) to service_role;
CREATE OR REPLACE FUNCTION public.toggle_favorite_atomic(p_ad_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_exists  boolean;
begin
  if v_user_id is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;

  select exists (
    select 1 from favorites where user_id = v_user_id and ad_id = p_ad_id
  ) into v_exists;

  if v_exists then
    delete from favorites where user_id = v_user_id and ad_id = p_ad_id;
    return false;
  else
    insert into favorites (user_id, ad_id) values (v_user_id, p_ad_id)
    on conflict (user_id, ad_id) do nothing;
    return true;
  end if;
end;
$function$;
revoke all on function public.toggle_favorite_atomic(uuid) from public, anon, authenticated, service_role;
grant execute on function public.toggle_favorite_atomic(uuid) to authenticated;
grant execute on function public.toggle_favorite_atomic(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.trg_notify_new_bid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_anterior uuid;
begin
  select b.user_id into v_anterior
    from public.auction_lot_bids b
   where b.lot_id = new.lot_id and b.id <> new.id
   order by b.amount desc, b.created_at
   limit 1;

  if v_anterior is not null and v_anterior <> new.user_id then
    perform public.notify_push_dispatch('outbid', jsonb_build_object(
      'lot_id', new.lot_id,
      'previous_bidder_id', v_anterior,
      'new_bidder_id', new.user_id,
      'new_amount', new.amount
    ));
  end if;
  return new;
end;
$function$;
revoke all on function public.trg_notify_new_bid() from public, anon, authenticated, service_role;
grant execute on function public.trg_notify_new_bid() to service_role;
CREATE OR REPLACE FUNCTION public.try_apply_coupon(p_coupon_id uuid, p_user_id uuid, p_subscription_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Trava a linha do cupom: duas tentativas simultaneas do mesmo usuario
  -- passam uma de cada vez pela conferencia abaixo.
  perform 1 from public.coupons where id = p_coupon_id for update;
  if not found then
    return false;
  end if;

  if public.coupon_used_by_user(p_coupon_id, p_user_id) then
    return false;
  end if;

  if not public.try_apply_coupon(p_coupon_id) then
    return false;
  end if;

  insert into public.coupon_redemptions (coupon_id, user_id, subscription_id)
  values (p_coupon_id, p_user_id, p_subscription_id)
  on conflict (coupon_id, user_id)
  do update set subscription_id = excluded.subscription_id, created_at = now();

  return true;
end;
$function$;
revoke all on function public.try_apply_coupon(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.try_apply_coupon(uuid,uuid,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.try_apply_coupon(p_coupon_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_max_uses int;
  v_usage_count int;
  v_is_active boolean;
  v_valid_until timestamptz;
begin
  select max_uses, usage_count, is_active, valid_until
    into v_max_uses, v_usage_count, v_is_active, v_valid_until
  from coupons
  where id = p_coupon_id
  for update;

  if not found then
    return false;
  end if;

  if v_is_active is not true then
    return false;
  end if;

  if v_valid_until is not null and v_valid_until < now() then
    return false;
  end if;

  -- 0 = sem limite, como a rota ja interpreta (!max_uses).
  if coalesce(v_max_uses, 0) > 0 and coalesce(v_usage_count, 0) >= v_max_uses then
    return false;
  end if;

  update coupons
     set usage_count = coalesce(usage_count, 0) + 1
   where id = p_coupon_id;

  return true;
end;
$function$;
revoke all on function public.try_apply_coupon(uuid) from public, anon, authenticated, service_role;
grant execute on function public.try_apply_coupon(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.update_api_keys_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;
revoke all on function public.update_api_keys_updated_at() from public, anon, authenticated, service_role;
grant execute on function public.update_api_keys_updated_at() to public;
grant execute on function public.update_api_keys_updated_at() to anon;
grant execute on function public.update_api_keys_updated_at() to authenticated;
grant execute on function public.update_api_keys_updated_at() to service_role;
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$;
revoke all on function public.update_updated_at_column() from public, anon, authenticated, service_role;
grant execute on function public.update_updated_at_column() to public;
grant execute on function public.update_updated_at_column() to anon;
grant execute on function public.update_updated_at_column() to authenticated;
grant execute on function public.update_updated_at_column() to service_role;
CREATE OR REPLACE FUNCTION public.usuario_bloqueado()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.user_secrets us where us.id = auth.uid() and us.is_blocked = true);
$function$;
revoke all on function public.usuario_bloqueado() from public, anon, authenticated, service_role;
grant execute on function public.usuario_bloqueado() to service_role;
grant execute on function public.usuario_bloqueado() to anon;
grant execute on function public.usuario_bloqueado() to authenticated;
CREATE OR REPLACE FUNCTION public.usuario_kyc_aprovado(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.profiles p where p.id = p_id and p.kyc_status = 'approved');
$function$;
revoke all on function public.usuario_kyc_aprovado(uuid) from public, anon, authenticated, service_role;
grant execute on function public.usuario_kyc_aprovado(uuid) to service_role;
grant execute on function public.usuario_kyc_aprovado(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.vendedor_bloqueado(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.user_secrets us where us.id = p_user_id and us.is_blocked = true);
$function$;
revoke all on function public.vendedor_bloqueado(uuid) from public, anon, authenticated, service_role;
grant execute on function public.vendedor_bloqueado(uuid) to service_role;
grant execute on function public.vendedor_bloqueado(uuid) to anon;
grant execute on function public.vendedor_bloqueado(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.visitante_anonimo()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return md5(nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-connecting-ip', ''));
exception when others then return null;
end $function$;
revoke all on function public.visitante_anonimo() from public, anon, authenticated, service_role;
grant execute on function public.visitante_anonimo() to service_role;

-- ─── chaves e restrições ───
alter table public.ad_quota_pending add constraint ad_quota_pending_pkey PRIMARY KEY (user_id);
alter table public.ad_view_debounce add constraint ad_view_debounce_pkey PRIMARY KEY (ad_id, ip_hash);
alter table public.ad_views_daily add constraint ad_views_daily_pkey PRIMARY KEY (id);
alter table public.admin_audit_log add constraint admin_audit_log_pkey PRIMARY KEY (id);
alter table public.ads add constraint ads_pkey PRIMARY KEY (id);
alter table public.ads_archive add constraint ads_archive_pkey PRIMARY KEY (id);
alter table public.api_keys add constraint api_keys_pkey PRIMARY KEY (id);
alter table public.api_request_logs add constraint api_request_logs_pkey PRIMARY KEY (id);
alter table public.auction_bids add constraint auction_bids_pkey PRIMARY KEY (id);
alter table public.auction_events add constraint auction_events_pkey PRIMARY KEY (id);
alter table public.auction_lot_bids add constraint auction_lot_bids_pkey PRIMARY KEY (id);
alter table public.auction_lots add constraint auction_lots_pkey PRIMARY KEY (id);
alter table public.auctions add constraint auctions_pkey PRIMARY KEY (id);
alter table public.avisos_admin add constraint avisos_admin_pkey PRIMARY KEY (id);
alter table public.avisos_anuncio add constraint avisos_anuncio_pkey PRIMARY KEY (id);
alter table public.banners add constraint banners_pkey PRIMARY KEY (id);
alter table public.categories add constraint categories_pkey PRIMARY KEY (id);
alter table public.cidades add constraint cidades_pkey PRIMARY KEY (id);
alter table public.contact_messages add constraint contact_messages_pkey PRIMARY KEY (id);
alter table public.coupon_redemptions add constraint coupon_redemptions_pkey PRIMARY KEY (coupon_id, user_id);
alter table public.coupons add constraint coupons_pkey PRIMARY KEY (id);
alter table public.customers add constraint customers_pkey PRIMARY KEY (id);
alter table public.estados add constraint estados_pkey PRIMARY KEY (id);
alter table public.eventos add constraint eventos_pkey PRIMARY KEY (id);
alter table public.favorites add constraint favorites_pkey PRIMARY KEY (id);
alter table public.institutional_pages add constraint institutional_pages_pkey PRIMARY KEY (id);
alter table public.invoices add constraint invoices_pkey PRIMARY KEY (id);
alter table public.messages add constraint messages_pkey PRIMARY KEY (id);
alter table public.paises add constraint paises_pkey PRIMARY KEY (id);
alter table public.pending_password_recovery add constraint pending_password_recovery_pkey PRIMARY KEY (session_id);
alter table public.plans add constraint plans_pkey PRIMARY KEY (id);
alter table public.platform_settings add constraint platform_settings_pkey PRIMARY KEY (key);
alter table public.profile_secrets add constraint profile_secrets_pkey PRIMARY KEY (id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table public.rate_limit_hits add constraint rate_limit_hits_pkey PRIMARY KEY (id);
alter table public.render_events_log add constraint render_events_log_pkey PRIMARY KEY (id);
alter table public.reports add constraint reports_pkey PRIMARY KEY (id);
alter table public.rotinas_diarias add constraint rotinas_diarias_pkey PRIMARY KEY (rota);
alter table public.search_metrics add constraint search_metrics_pkey PRIMARY KEY (id);
alter table public.seller_reviews add constraint seller_reviews_pkey PRIMARY KEY (id);
alter table public.subcategories add constraint subcategories_pkey PRIMARY KEY (id);
alter table public.subscriptions add constraint subscriptions_pkey PRIMARY KEY (id);
alter table public.system_health_samples add constraint system_health_samples_pkey PRIMARY KEY (id);
alter table public.testimonials add constraint testimonials_pkey PRIMARY KEY (id);
alter table public.transactions add constraint transactions_pkey PRIMARY KEY (id);
alter table public.user_secrets add constraint user_secrets_pkey PRIMARY KEY (id);
alter table public.user_verifications add constraint user_verifications_pkey PRIMARY KEY (id);
alter table public.verification_requests add constraint verification_requests_pkey PRIMARY KEY (id);
alter table public.webhook_events add constraint webhook_events_pkey PRIMARY KEY (id);
alter table public.webhook_failures add constraint webhook_failures_pkey PRIMARY KEY (id);
alter table public.ad_views_daily add constraint ad_views_daily_ad_id_view_date_key UNIQUE (ad_id, view_date);
alter table public.coupons add constraint coupons_code_key UNIQUE (code);
alter table public.customers add constraint customers_user_id_gateway_key UNIQUE (user_id, gateway);
alter table public.estados add constraint estados_pais_id_sigla_key UNIQUE (pais_id, sigla);
alter table public.favorites add constraint favorites_user_id_ad_id_key UNIQUE (user_id, ad_id);
alter table public.invoices add constraint invoices_gateway_invoice_id_key UNIQUE (gateway_invoice_id);
alter table public.paises add constraint paises_sigla_key UNIQUE (sigla);
alter table public.render_events_log add constraint render_events_log_render_event_id_key UNIQUE (render_event_id);
alter table public.seller_reviews add constraint seller_reviews_par_unico UNIQUE (seller_id, reviewer_id);
alter table public.ads add constraint ads_ficha_animal_valida CHECK (((ficha_animal IS NULL) OR ((jsonb_typeof(ficha_animal) = 'object'::text) AND (octet_length((ficha_animal)::text) <= 6000))));
alter table public.ads add constraint ads_price_valido CHECK (((price IS NULL) OR ((price >= (0)::numeric) AND (price < ('1000000000000'::bigint)::numeric))));
alter table public.ads add constraint ads_rejection_reason_tamanho CHECK (((rejection_reason IS NULL) OR (char_length(rejection_reason) <= 500)));
alter table public.api_keys add constraint api_keys_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])));
alter table public.auction_events add constraint auction_events_organizer_site_valido CHECK (((organizer_site IS NULL) OR ((organizer_site ~* '^https?://[^[:space:]]+$'::text) AND (char_length(organizer_site) <= 200))));
alter table public.auction_events add constraint auction_events_organizer_whatsapp_valido CHECK (((organizer_whatsapp IS NULL) OR (organizer_whatsapp ~ '^[0-9]{10,15}$'::text)));
alter table public.auction_lots add constraint auction_lots_ficha_animal_valida CHECK (((ficha_animal IS NULL) OR ((jsonb_typeof(ficha_animal) = 'object'::text) AND (octet_length((ficha_animal)::text) <= 6000))));
alter table public.auction_lots add constraint auction_lots_images_limite CHECK ((cardinality(images) <= 9));
alter table public.avisos_admin add constraint avisos_admin_id_check CHECK (id);
alter table public.avisos_anuncio add constraint avisos_anuncio_decisao_check CHECK ((decisao = ANY (ARRAY['aprovado'::text, 'recusado'::text])));
alter table public.contact_messages add constraint contact_messages_com_contato CHECK (((email IS NOT NULL) OR (phone IS NOT NULL)));
alter table public.coupons add constraint coupons_discount_type_check CHECK ((discount_type = ANY (ARRAY['percentage'::text, 'fixed'::text])));
alter table public.coupons add constraint coupons_discount_value_check CHECK ((discount_value > (0)::numeric));
alter table public.messages add constraint messages_content_length_check CHECK ((char_length(content) <= 2000));
alter table public.rotinas_diarias add constraint rotinas_diarias_rota_check CHECK ((rota ~ '^[a-z0-9-]+$'::text));
alter table public.seller_reviews add constraint seller_reviews_nao_autoavaliar CHECK ((seller_id <> reviewer_id));
alter table public.seller_reviews add constraint seller_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)));
alter table public.subscriptions add constraint subscriptions_promo_full_price_presente CHECK (((NOT promo_first_cycle_pending) OR (promo_full_price IS NOT NULL)));
alter table public.ad_quota_pending add constraint ad_quota_pending_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.ad_views_daily add constraint ad_views_daily_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.admin_audit_log add constraint admin_audit_log_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.ads add constraint ads_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(id);
alter table public.ads add constraint ads_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES subcategories(id);
alter table public.ads add constraint ads_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.api_request_logs add constraint api_request_logs_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES api_keys(id) ON DELETE CASCADE;
alter table public.auction_bids add constraint auction_bids_auction_id_fkey FOREIGN KEY (auction_id) REFERENCES auctions(id) ON DELETE CASCADE;
alter table public.auction_bids add constraint auction_bids_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.auction_lot_bids add constraint auction_lot_bids_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES auction_lots(id) ON DELETE CASCADE;
alter table public.auction_lot_bids add constraint auction_lot_bids_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id);
alter table public.auction_lots add constraint auction_lots_auction_id_fkey FOREIGN KEY (auction_id) REFERENCES auction_events(id) ON DELETE CASCADE;
alter table public.auction_lots add constraint auction_lots_winner_id_fkey FOREIGN KEY (winner_id) REFERENCES profiles(id);
alter table public.auctions add constraint auctions_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.auctions add constraint auctions_winner_id_fkey FOREIGN KEY (winner_id) REFERENCES profiles(id);
alter table public.avisos_anuncio add constraint avisos_anuncio_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.cidades add constraint cidades_estado_id_fkey FOREIGN KEY (estado_id) REFERENCES estados(id) ON DELETE CASCADE;
alter table public.contact_messages add constraint contact_messages_replied_by_fkey FOREIGN KEY (replied_by) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.coupon_redemptions add constraint coupon_redemptions_coupon_id_fkey FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE;
alter table public.coupon_redemptions add constraint coupon_redemptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.customers add constraint customers_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.estados add constraint estados_pais_id_fkey FOREIGN KEY (pais_id) REFERENCES paises(id) ON DELETE CASCADE;
alter table public.favorites add constraint favorites_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.favorites add constraint favorites_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.invoices add constraint invoices_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.messages add constraint messages_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.messages add constraint messages_receiver_id_fkey FOREIGN KEY (receiver_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.messages add constraint messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.pending_password_recovery add constraint pending_password_recovery_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profile_secrets add constraint profile_secrets_id_fkey FOREIGN KEY (id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES plans(id);
alter table public.reports add constraint reports_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id) ON DELETE CASCADE;
alter table public.reports add constraint reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.seller_reviews add constraint seller_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.seller_reviews add constraint seller_reviews_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.subcategories add constraint subcategories_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(id);
alter table public.subscriptions add constraint subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.transactions add constraint transactions_ad_id_fkey FOREIGN KEY (ad_id) REFERENCES ads(id);
alter table public.transactions add constraint transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table public.user_secrets add constraint user_secrets_id_fkey FOREIGN KEY (id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.user_verifications add constraint user_verifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.verification_requests add constraint verification_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

-- ─── visões ───
create view public.top_sellers_view with (security_invoker=true) as
SELECT p.id,
    p.name,
    p.avatar_url,
    p.verified,
    count(a.id) AS active_ads
   FROM (profiles p
     JOIN ads a ON ((a.user_id = p.id)))
  WHERE ((p.verified = true) AND (a.status = 'active'::ad_status))
  GROUP BY p.id
  ORDER BY (count(a.id)) DESC
 LIMIT 4;
create view public.public_profiles with (security_invoker=true) as
SELECT id,
    name,
    avatar_url,
    country,
    state,
    city,
    bio,
    verified,
    ads_count,
    created_at
   FROM profiles;

-- ─── índices ───
CREATE INDEX ad_quota_pending_deadline_idx ON public.ad_quota_pending USING btree (deadline);
CREATE INDEX ads_archive_category_id_idx ON public.ads_archive USING btree (category_id);
CREATE INDEX ads_archive_city_idx ON public.ads_archive USING btree (city);
CREATE INDEX ads_archive_country_state_city_idx ON public.ads_archive USING btree (country, state, city);
CREATE INDEX ads_archive_created_at_idx ON public.ads_archive USING btree (created_at DESC);
CREATE INDEX ads_archive_featured_status_created_at_idx ON public.ads_archive USING btree (featured, status, created_at DESC);
CREATE INDEX ads_archive_fts_idx ON public.ads_archive USING gin (fts);
CREATE INDEX ads_archive_location_text_idx ON public.ads_archive USING gin (location_text extensions.gin_trgm_ops);
CREATE INDEX ads_archive_price_idx ON public.ads_archive USING btree (price);
CREATE INDEX ads_archive_search_vector_idx ON public.ads_archive USING gin (search_vector);
CREATE INDEX ads_archive_state_idx ON public.ads_archive USING btree (state);
CREATE INDEX ads_archive_status_created_at_idx ON public.ads_archive USING btree (status, created_at DESC);
CREATE INDEX ads_archive_status_featured_created_at_idx ON public.ads_archive USING btree (status, featured DESC, created_at DESC);
CREATE INDEX ads_archive_status_idx ON public.ads_archive USING btree (status);
CREATE INDEX ads_archive_title_es_idx ON public.ads_archive USING gin (title_es extensions.gin_trgm_ops);
CREATE INDEX ads_archive_title_pt_idx ON public.ads_archive USING gin (title_pt extensions.gin_trgm_ops);
CREATE INDEX ads_archive_user_id_idx ON public.ads_archive USING btree (user_id);
CREATE INDEX ads_archive_user_id_status_created_at_idx ON public.ads_archive USING btree (user_id, status, created_at DESC);
CREATE INDEX ads_fts_idx ON public.ads USING gin (fts);
CREATE INDEX ads_geo_gist_idx ON public.ads USING gist (extensions.ll_to_earth(lat, lng)) WHERE ((lat IS NOT NULL) AND (lng IS NOT NULL) AND (status = 'active'::ad_status));
CREATE INDEX ads_lat_lng_idx ON public.ads USING btree (lat, lng) WHERE ((lat IS NOT NULL) AND (lng IS NOT NULL));
CREATE UNIQUE INDEX ads_slug_unique_idx ON public.ads USING btree (slug);
CREATE UNIQUE INDEX auction_events_slug_unique_idx ON public.auction_events USING btree (slug);
CREATE INDEX auction_lot_bids_lot_id_idx ON public.auction_lot_bids USING btree (lot_id);
CREATE INDEX avisos_anuncio_ad_idx ON public.avisos_anuncio USING btree (ad_id, criado_em DESC);
CREATE INDEX contact_messages_status_idx ON public.contact_messages USING btree (status, created_at DESC);
CREATE INDEX coupon_redemptions_user_id_idx ON public.coupon_redemptions USING btree (user_id);
CREATE UNIQUE INDEX eventos_slug_unique_idx ON public.eventos USING btree (slug);
CREATE INDEX idx_admin_audit_log_admin_id ON public.admin_audit_log USING btree (admin_id);
CREATE INDEX idx_admin_audit_log_created_at ON public.admin_audit_log USING btree (created_at DESC);
CREATE INDEX idx_admin_audit_log_target ON public.admin_audit_log USING btree (target_type, target_id);
CREATE INDEX idx_ads_category_id ON public.ads USING btree (category_id);
CREATE INDEX idx_ads_city ON public.ads USING btree (city);
CREATE INDEX idx_ads_city_trgm ON public.ads USING gin (city extensions.gin_trgm_ops);
CREATE INDEX idx_ads_country_trgm ON public.ads USING gin (country extensions.gin_trgm_ops);
CREATE INDEX idx_ads_created_at ON public.ads USING btree (created_at DESC);
CREATE INDEX idx_ads_featured_status ON public.ads USING btree (featured, status, created_at DESC);
CREATE INDEX idx_ads_location ON public.ads USING btree (country, state, city);
CREATE INDEX idx_ads_location_text_trgm ON public.ads USING gin (location_text extensions.gin_trgm_ops);
CREATE INDEX idx_ads_price ON public.ads USING btree (price);
CREATE INDEX idx_ads_recent_active ON public.ads USING btree (status, created_at DESC);
CREATE INDEX idx_ads_search_fts ON public.ads USING gin (search_vector);
CREATE INDEX idx_ads_state ON public.ads USING btree (state);
CREATE INDEX idx_ads_state_trgm ON public.ads USING gin (state extensions.gin_trgm_ops);
CREATE INDEX idx_ads_status ON public.ads USING btree (status);
CREATE INDEX idx_ads_status_featured_created ON public.ads USING btree (status, featured DESC, created_at DESC);
CREATE INDEX idx_ads_subcategory_id ON public.ads USING btree (subcategory_id);
CREATE INDEX idx_ads_title_es_trgm ON public.ads USING gin (title_es extensions.gin_trgm_ops);
CREATE INDEX idx_ads_title_pt_trgm ON public.ads USING gin (title_pt extensions.gin_trgm_ops);
CREATE INDEX idx_ads_user_id ON public.ads USING btree (user_id);
CREATE INDEX idx_ads_user_status ON public.ads USING btree (user_id, status, created_at DESC);
CREATE INDEX idx_api_keys_active ON public.api_keys USING btree (is_active, created_at DESC);
CREATE INDEX idx_api_keys_secret_hash ON public.api_keys USING btree (secret_hash);
CREATE INDEX idx_api_logs_recent ON public.api_request_logs USING btree (created_at DESC);
CREATE INDEX idx_api_request_logs_key_time ON public.api_request_logs USING btree (api_key_id, created_at DESC);
CREATE INDEX idx_auction_bids_auction_id ON public.auction_bids USING btree (auction_id);
CREATE INDEX idx_auction_bids_user_id ON public.auction_bids USING btree (user_id);
CREATE INDEX idx_auction_lot_bids_user_id ON public.auction_lot_bids USING btree (user_id);
CREATE INDEX idx_auction_lots_auction_id ON public.auction_lots USING btree (auction_id);
CREATE INDEX idx_auction_lots_winner_id ON public.auction_lots USING btree (winner_id);
CREATE INDEX idx_auctions_ad_id ON public.auctions USING btree (ad_id);
CREATE INDEX idx_auctions_winner_id ON public.auctions USING btree (winner_id);
CREATE INDEX idx_cidades_estado_id ON public.cidades USING btree (estado_id);
CREATE INDEX idx_cidades_nome_trgm ON public.cidades USING gin (nome extensions.gin_trgm_ops);
CREATE INDEX idx_contact_messages_replied_by ON public.contact_messages USING btree (replied_by);
CREATE INDEX idx_estados_pais_id ON public.estados USING btree (pais_id);
CREATE INDEX idx_favorites_ad_id ON public.favorites USING btree (ad_id);
CREATE INDEX idx_invoices_user_id ON public.invoices USING btree (user_id);
CREATE INDEX idx_messages_ad_id ON public.messages USING btree (ad_id);
CREATE INDEX idx_messages_nao_lidas ON public.messages USING btree (receiver_id) WHERE (read_at IS NULL);
CREATE INDEX idx_messages_receiver_id ON public.messages USING btree (receiver_id);
CREATE INDEX idx_messages_sender_id ON public.messages USING btree (sender_id);
CREATE INDEX idx_pending_password_recovery_user_id ON public.pending_password_recovery USING btree (user_id);
CREATE INDEX idx_profiles_created ON public.profiles USING btree (created_at);
CREATE INDEX idx_profiles_plan_id ON public.profiles USING btree (plan_id);
CREATE INDEX idx_profiles_status ON public.profiles USING btree (is_blocked);
CREATE INDEX idx_rate_limit_hits_bucket_time ON public.rate_limit_hits USING btree (bucket, hit_at DESC);
CREATE INDEX idx_reports_ad_id ON public.reports USING btree (ad_id);
CREATE INDEX idx_reports_reporter_id ON public.reports USING btree (reporter_id);
CREATE INDEX idx_reports_status ON public.reports USING btree (status);
CREATE INDEX idx_seller_reviews_reviewer_id ON public.seller_reviews USING btree (reviewer_id);
CREATE INDEX idx_subcategories_category_id ON public.subcategories USING btree (category_id);
CREATE INDEX idx_subscriptions_gateway_sub_id ON public.subscriptions USING btree (gateway_subscription_id) WHERE (gateway_subscription_id IS NOT NULL);
CREATE INDEX idx_subscriptions_user_active ON public.subscriptions USING btree (user_id, status) WHERE (status = 'active'::text);
CREATE INDEX idx_transactions_ad_id ON public.transactions USING btree (ad_id);
CREATE UNIQUE INDEX idx_transactions_payment_id ON public.transactions USING btree (payment_id) WHERE ((payment_id IS NOT NULL) AND (status = 'approved'::text));
CREATE INDEX idx_transactions_user_id ON public.transactions USING btree (user_id);
CREATE INDEX idx_user_verifications_user_id ON public.user_verifications USING btree (user_id);
CREATE INDEX idx_verification_requests_user_id ON public.verification_requests USING btree (user_id);
CREATE INDEX idx_view_debounce_viewed_at ON public.ad_view_debounce USING btree (viewed_at);
CREATE INDEX pending_password_recovery_created_at_idx ON public.pending_password_recovery USING btree (created_at);
CREATE UNIQUE INDEX profiles_slug_unique_idx ON public.profiles USING btree (slug);
CREATE INDEX render_events_log_occurred_at_idx ON public.render_events_log USING btree (occurred_at DESC);
CREATE UNIQUE INDEX subscriptions_credit_from_key ON public.subscriptions USING btree (credit_from) WHERE (credit_from IS NOT NULL);
CREATE INDEX subscriptions_promo_pending ON public.subscriptions USING btree (id) WHERE (promo_first_cycle_pending = true);
CREATE UNIQUE INDEX subscriptions_user_pending_lock ON public.subscriptions USING btree (user_id) WHERE (status = 'pending'::text);
CREATE INDEX system_health_samples_created_at_idx ON public.system_health_samples USING btree (created_at DESC);
CREATE UNIQUE INDEX user_secrets_document_number_unique ON public.user_secrets USING btree (regexp_replace(document_number, '\D'::text, ''::text, 'g'::text)) WHERE ((document_number IS NOT NULL) AND (document_number <> ''::text));
CREATE INDEX webhook_failures_created_at_idx ON public.webhook_failures USING btree (created_at DESC);

-- ─── gatilhos ───
CREATE TRIGGER aa_aproximar_localizacao BEFORE INSERT OR UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION aproximar_localizacao();
CREATE TRIGGER aa_guard_ad_insert BEFORE INSERT ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ad_insert();
CREATE TRIGGER aa_guard_ad_rejection_reason BEFORE INSERT OR UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ad_rejection_reason();
CREATE TRIGGER ads_search_vector_trigger BEFORE INSERT OR UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION ads_search_vector_update();
CREATE TRIGGER ads_set_slug BEFORE INSERT ON public.ads FOR EACH ROW EXECUTE FUNCTION set_ads_slug();
CREATE TRIGGER enforce_ad_media_plan_limits BEFORE INSERT OR UPDATE OF images, video_url ON public.ads FOR EACH ROW EXECUTE FUNCTION enforce_ad_media_plan_limits();
CREATE TRIGGER enforce_ad_quota BEFORE INSERT OR UPDATE OF status ON public.ads FOR EACH ROW EXECUTE FUNCTION enforce_ad_quota();
CREATE TRIGGER guard_ad_featured BEFORE INSERT OR UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ad_featured();
CREATE TRIGGER guard_ad_media_urls BEFORE INSERT OR UPDATE OF images, video_url ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ad_media_urls();
CREATE TRIGGER guard_ad_moderation BEFORE INSERT OR UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ad_moderation();
CREATE TRIGGER guard_ads_views_count BEFORE UPDATE OF views_count ON public.ads FOR EACH ROW EXECUTE FUNCTION guard_ads_views_count();
CREATE TRIGGER zz_liberar_destaque BEFORE UPDATE ON public.ads FOR EACH ROW EXECUTE FUNCTION liberar_destaque_fora_do_ar();
CREATE TRIGGER trg_api_keys_updated_at BEFORE UPDATE ON public.api_keys FOR EACH ROW EXECUTE FUNCTION update_api_keys_updated_at();
CREATE TRIGGER recusar_lance_de_bloqueado BEFORE INSERT ON public.auction_bids FOR EACH ROW EXECUTE FUNCTION recusar_lance_de_bloqueado();
CREATE TRIGGER auction_events_set_slug BEFORE INSERT ON public.auction_events FOR EACH ROW EXECUTE FUNCTION set_auction_events_slug();
CREATE TRIGGER recusar_lance_de_bloqueado BEFORE INSERT ON public.auction_lot_bids FOR EACH ROW EXECUTE FUNCTION recusar_lance_de_bloqueado();
CREATE TRIGGER guard_auctions_insert BEFORE INSERT ON public.auctions FOR EACH ROW EXECUTE FUNCTION guard_auctions_insert();
CREATE TRIGGER guard_auctions_owner_write BEFORE DELETE OR UPDATE ON public.auctions FOR EACH ROW EXECUTE FUNCTION guard_auctions_owner_write();
CREATE TRIGGER eventos_set_slug BEFORE INSERT ON public.eventos FOR EACH ROW EXECUTE FUNCTION set_eventos_slug();
CREATE TRIGGER aa_fixar_campos_do_servidor BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION fixar_campos_do_servidor();
CREATE TRIGGER enforce_message_rate_limit BEFORE INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION check_message_rate_limit();
CREATE TRIGGER enforce_profile_banner_plan_limit BEFORE UPDATE OF banner_url ON public.profiles FOR EACH ROW EXECUTE FUNCTION enforce_profile_banner_plan_limit();
CREATE TRIGGER guard_profile_verification BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION guard_profile_verification();
CREATE TRIGGER on_profile_created_secret AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION handle_new_profile_secret();
CREATE TRIGGER profiles_set_slug BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION set_profiles_slug();
CREATE TRIGGER tr_protect_sensitive_profile_fields BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION protect_sensitive_profile_fields();
CREATE TRIGGER zz_retirar_selo_ao_trocar_nome BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION retirar_selo_ao_trocar_nome();
CREATE TRIGGER aa_fixar_campos_do_servidor BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION fixar_campos_do_servidor();
CREATE TRIGGER enforce_report_rate_limit BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION check_report_rate_limit();
CREATE TRIGGER update_subscriptions_updated_at BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER guard_user_secrets_email BEFORE UPDATE OF email ON public.user_secrets FOR EACH ROW EXECUTE FUNCTION guard_user_secrets_email();
CREATE TRIGGER guard_user_secrets_kyc_lock BEFORE UPDATE OF document_number, document_type, kyc_doc_url, kyc_selfie_url ON public.user_secrets FOR EACH ROW EXECUTE FUNCTION guard_user_secrets_kyc_lock();
CREATE TRIGGER guard_user_secrets_privileged_columns BEFORE INSERT OR UPDATE ON public.user_secrets FOR EACH ROW EXECUTE FUNCTION guard_user_secrets_privileged_columns();
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
CREATE TRIGGER aa_fixar_campos_do_servidor BEFORE INSERT ON public.verification_requests FOR EACH ROW EXECUTE FUNCTION fixar_campos_do_servidor();
CREATE TRIGGER set_profile_kyc_pending AFTER INSERT ON public.verification_requests FOR EACH ROW EXECUTE FUNCTION set_profile_kyc_pending();

-- ─── baldes de arquivos ───
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ad-images', 'ad-images', true, 10485760, '{image/jpeg,image/png,image/webp,image/gif}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ad-videos', 'ad-videos', true, 52428800, '{video/mp4,video/webm}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('avatars', 'avatars', true, 5242880, '{image/jpeg,image/png,image/webp}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('kyc-docs', 'kyc-docs', false, 10485760, '{image/jpeg,image/png,image/webp,image/heic,image/heif}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('profile-banners', 'profile-banners', true, 5242880, '{image/png,image/jpeg,image/webp}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('site-assets', 'site-assets', true, 5242880, '{image/png,image/jpeg,image/webp}') on conflict (id) do nothing;

-- ─── regras de acesso (RLS) ───
create policy "Usuário lê a própria pendência de cota de anúncios" on public.ad_quota_pending as permissive for select to public using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Donos dos anúncios podem ver gráficos" on public.ad_views_daily as permissive for select to public using ((EXISTS ( SELECT 1
   FROM ads
  WHERE ((ads.id = ad_views_daily.ad_id) AND (ads.user_id = ( SELECT auth.uid() AS uid))))));
create policy "Admins leem o audit log" on public.admin_audit_log as permissive for select to public using (is_admin());
create policy "Active ads are viewable by everyone" on public.ads as permissive for select to public using ((((status = 'active'::ad_status) AND (NOT vendedor_bloqueado(user_id))) OR (user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
create policy "Admins removem anuncios" on public.ads as permissive for delete to public using (is_admin());
create policy "Bloqueado nao altera" on public.ads as restrictive for update to public using ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Bloqueado nao insere" on public.ads as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Dono pode alterar seu próprio anúncio" on public.ads as permissive for update to public using (((user_id = ( SELECT auth.uid() AS uid)) OR is_admin())) with check (((user_id = ( SELECT auth.uid() AS uid)) OR is_admin()));
create policy "Users can insert their own ads" on public.ads as permissive for insert to public with check ((((auth.uid() = user_id) AND is_email_confirmed()) OR is_admin()));
create policy "Admin full access on api_keys" on public.api_keys as permissive for all to public using (is_admin()) with check (is_admin());
create policy "Admin read on api_request_logs" on public.api_request_logs as permissive for select to public using (is_admin());
create policy "Admins atualizam lances" on public.auction_bids as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins removem lances" on public.auction_bids as permissive for delete to public using (is_admin());
create policy "Anyone can bid" on public.auction_bids as permissive for insert to public with check (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Bloqueado nao insere" on public.auction_bids as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Licitante e admin leem lances" on public.auction_bids as permissive for select to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
create policy "Admins atualizam eventos de leilao" on public.auction_events as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem eventos de leilao" on public.auction_events as permissive for insert to public with check (is_admin());
create policy "Admins removem eventos de leilao" on public.auction_events as permissive for delete to public using (is_admin());
create policy "Anyone can view published auction events" on public.auction_events as permissive for select to public using (((status <> 'draft'::text) OR is_admin()));
create policy "Admins atualizam lances de lote" on public.auction_lot_bids as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins removem lances de lote" on public.auction_lot_bids as permissive for delete to public using (is_admin());
create policy "Bloqueado nao insere" on public.auction_lot_bids as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Licitante e admin leem lances de lote" on public.auction_lot_bids as permissive for select to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
create policy "Usuário insere lance no próprio nome" on public.auction_lot_bids as permissive for insert to authenticated with check (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Admins atualizam lotes" on public.auction_lots as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem lotes" on public.auction_lots as permissive for insert to public with check (is_admin());
create policy "Admins removem lotes" on public.auction_lots as permissive for delete to public using (is_admin());
create policy "Anyone can view lots of published events" on public.auction_lots as permissive for select to public using (((EXISTS ( SELECT 1
   FROM auction_events e
  WHERE ((e.id = auction_lots.auction_id) AND (e.status <> 'draft'::text)))) OR is_admin()));
create policy "Auctions are public" on public.auctions as permissive for select to public using (true);
create policy "Bloqueado nao altera" on public.auctions as restrictive for update to public using ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Bloqueado nao insere" on public.auctions as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Proprietários atualizam leiloes" on public.auctions as permissive for update to public using (((( SELECT ads.user_id
   FROM ads
  WHERE (ads.id = auctions.ad_id)) = ( SELECT auth.uid() AS uid)) OR is_admin())) with check (((( SELECT ads.user_id
   FROM ads
  WHERE (ads.id = auctions.ad_id)) = ( SELECT auth.uid() AS uid)) OR is_admin()));
create policy "Proprietários inserem leiloes" on public.auctions as permissive for insert to public with check (((( SELECT ads.user_id
   FROM ads
  WHERE (ads.id = auctions.ad_id)) = ( SELECT auth.uid() AS uid)) OR is_admin()));
create policy "Proprietários removem leiloes" on public.auctions as permissive for delete to public using (((( SELECT ads.user_id
   FROM ads
  WHERE (ads.id = auctions.ad_id)) = ( SELECT auth.uid() AS uid)) OR is_admin()));
create policy "avisos_anuncio_admin_le" on public.avisos_anuncio as permissive for select to authenticated using (( SELECT is_admin() AS is_admin));
create policy "Admins atualizam banners" on public.banners as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem banners" on public.banners as permissive for insert to public with check (is_admin());
create policy "Admins removem banners" on public.banners as permissive for delete to public using (is_admin());
create policy "Leitura pública de banners ativos" on public.banners as permissive for select to public using (((status = 'active'::banner_status) OR is_admin()));
create policy "Admins atualizam categorias" on public.categories as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem categorias" on public.categories as permissive for insert to public with check (is_admin());
create policy "Admins removem categorias" on public.categories as permissive for delete to public using (is_admin());
create policy "Leitura pública de categorias ativas" on public.categories as permissive for select to public using (((active = true) OR is_admin()));
create policy "Admins atualizam cidades" on public.cidades as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem cidades" on public.cidades as permissive for insert to public with check (is_admin());
create policy "Admins removem cidades" on public.cidades as permissive for delete to public using (is_admin());
create policy "Leitura pública de cidades" on public.cidades as permissive for select to public using (true);
create policy "Admins gerenciam mensagens de contato" on public.contact_messages as permissive for all to public using (is_admin()) with check (is_admin());
create policy "Admins gerenciam cupons" on public.coupons as permissive for all to public using (is_admin()) with check (is_admin());
create policy "Usuários podem ver seus próprios customers" on public.customers as permissive for select to public using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Admins atualizam estados" on public.estados as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem estados" on public.estados as permissive for insert to public with check (is_admin());
create policy "Admins removem estados" on public.estados as permissive for delete to public using (is_admin());
create policy "Leitura pública de estados" on public.estados as permissive for select to public using (true);
create policy "Admins atualizam eventos" on public.eventos as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem eventos" on public.eventos as permissive for insert to public with check (is_admin());
create policy "Admins removem eventos" on public.eventos as permissive for delete to public using (is_admin());
create policy "Leitura publica de eventos" on public.eventos as permissive for select to public using (true);
create policy "Gerenciamento total dos próprios favoritos" on public.favorites as permissive for all to authenticated using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Admins atualizam paginas institucionais" on public.institutional_pages as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem paginas institucionais" on public.institutional_pages as permissive for insert to public with check (is_admin());
create policy "Admins removem paginas institucionais" on public.institutional_pages as permissive for delete to public using (is_admin());
create policy "Leitura pública de páginas institucionais" on public.institutional_pages as permissive for select to public using (true);
create policy "Usuários podem ver suas próprias faturas" on public.invoices as permissive for select to public using ((( SELECT auth.uid() AS uid) = user_id));
create policy "Bloqueado nao insere" on public.messages as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Usuários leem as próprias mensagens" on public.messages as permissive for select to public using (((( SELECT auth.uid() AS uid) = sender_id) OR (( SELECT auth.uid() AS uid) = receiver_id) OR is_admin()));
create policy "msgs_insert_dono_ou_resposta" on public.messages as permissive for insert to public with check (((( SELECT auth.uid() AS uid) = sender_id) AND (is_ad_owner(ad_id, receiver_id) OR recebi_mensagem_de(ad_id, receiver_id))));
create policy "Admins atualizam paises" on public.paises as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem paises" on public.paises as permissive for insert to public with check (is_admin());
create policy "Admins removem paises" on public.paises as permissive for delete to public using (is_admin());
create policy "Leitura pública de paises" on public.paises as permissive for select to public using (true);
create policy "Usuário gerencia a própria marcação de recuperação" on public.pending_password_recovery as permissive for all to public using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "Admins atualizam planos" on public.plans as permissive for update to public using ((is_admin() OR (( SELECT auth.role() AS role) = 'service_role'::text))) with check ((is_admin() OR (( SELECT auth.role() AS role) = 'service_role'::text)));
create policy "Admins inserem planos" on public.plans as permissive for insert to public with check ((is_admin() OR (( SELECT auth.role() AS role) = 'service_role'::text)));
create policy "Admins removem planos" on public.plans as permissive for delete to public using ((is_admin() OR (( SELECT auth.role() AS role) = 'service_role'::text)));
create policy "Public read active plans" on public.plans as permissive for select to public using (((is_active = true) OR is_admin() OR (( SELECT auth.role() AS role) = 'service_role'::text)));
create policy "Admins atualizam configurações não sensíveis" on public.platform_settings as permissive for update to public using ((is_admin() AND (NOT is_secret_setting_key(key)))) with check ((is_admin() AND (NOT is_secret_setting_key(key))));
create policy "Admins criam configurações não sensíveis" on public.platform_settings as permissive for insert to public with check ((is_admin() AND (NOT is_secret_setting_key(key))));
create policy "Admins removem configurações não sensíveis" on public.platform_settings as permissive for delete to public using ((is_admin() AND (NOT is_secret_setting_key(key))));
create policy "Configurações públicas são visíveis a qualquer um" on public.platform_settings as permissive for select to public using (((NOT is_secret_setting_key(key)) AND (is_admin() OR (key !~ '^(smtp_|s3_|email_)'::text))));
create policy "Admins leem todos os segredos" on public.profile_secrets as permissive for select to public using ((is_admin() OR (id = ( SELECT auth.uid() AS uid))));
create policy "Usuários atualizam seus próprios segredos" on public.profile_secrets as permissive for update to authenticated using ((id = ( SELECT auth.uid() AS uid))) with check ((id = ( SELECT auth.uid() AS uid)));
create policy "Usuários inserem seus próprios segredos" on public.profile_secrets as permissive for insert to authenticated with check ((id = ( SELECT auth.uid() AS uid)));
create policy "Usuários removem seus próprios segredos" on public.profile_secrets as permissive for delete to authenticated using ((id = ( SELECT auth.uid() AS uid)));
create policy "Admins inserem perfis" on public.profiles as permissive for insert to authenticated with check (is_admin());
create policy "Admins removem perfis" on public.profiles as permissive for delete to authenticated using (is_admin());
create policy "Public profiles are viewable by everyone" on public.profiles as permissive for select to public using (((NOT vendedor_bloqueado(id)) OR (id = ( SELECT auth.uid() AS uid)) OR ( SELECT is_admin() AS is_admin)));
create policy "Service role full access profiles" on public.profiles as permissive for all to service_role using (true) with check (true);
create policy "Users can update their own profile" on public.profiles as permissive for update to public using (((( SELECT auth.uid() AS uid) = id) OR is_admin()));
create policy "Admins leem eventos do Render" on public.render_events_log as permissive for select to public using (is_admin());
create policy "Admins atualizam denuncias" on public.reports as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins leem denuncias" on public.reports as permissive for select to public using (is_admin());
create policy "Admins removem denuncias" on public.reports as permissive for delete to public using (is_admin());
create policy "Anyone can report" on public.reports as permissive for insert to public with check (((( SELECT auth.uid() AS uid) = reporter_id) OR ((( SELECT auth.uid() AS uid) IS NULL) AND (reporter_id IS NULL)) OR is_admin()));
create policy "Bloqueado nao insere" on public.reports as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Admins leem as rotinas diárias" on public.rotinas_diarias as permissive for select to authenticated using (( SELECT is_admin() AS is_admin));
create policy "Apenas usuários autenticados podem criar reviews" on public.seller_reviews as permissive for insert to public with check (((( SELECT auth.uid() AS uid) = reviewer_id) AND is_email_confirmed()));
create policy "Avaliacoes sao publicas" on public.seller_reviews as permissive for select to public using (true);
create policy "Bloqueado nao altera" on public.seller_reviews as restrictive for update to public using ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Bloqueado nao insere" on public.seller_reviews as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Usuario apaga a propria avaliacao" on public.seller_reviews as permissive for delete to public using (((( SELECT auth.uid() AS uid) = reviewer_id) OR is_admin()));
create policy "Usuario edita a propria avaliacao" on public.seller_reviews as permissive for update to public using (((( SELECT auth.uid() AS uid) = reviewer_id) OR is_admin())) with check (((( SELECT auth.uid() AS uid) = reviewer_id) OR is_admin()));
create policy "Admins atualizam subcategorias" on public.subcategories as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem subcategorias" on public.subcategories as permissive for insert to public with check (is_admin());
create policy "Admins removem subcategorias" on public.subcategories as permissive for delete to public using (is_admin());
create policy "Leitura publica de subcategorias" on public.subcategories as permissive for select to public using (true);
create policy "Admins atualizam assinaturas" on public.subscriptions as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem assinaturas" on public.subscriptions as permissive for insert to public with check (is_admin());
create policy "Admins removem assinaturas" on public.subscriptions as permissive for delete to public using (is_admin());
create policy "Service role full access subscriptions" on public.subscriptions as permissive for all to service_role using (true) with check (true);
create policy "Usuário lê sua assinatura" on public.subscriptions as permissive for select to public using (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Admins leem amostras de saude do sistema" on public.system_health_samples as permissive for select to public using (is_admin());
create policy "Admins atualizam depoimentos" on public.testimonials as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins inserem depoimentos" on public.testimonials as permissive for insert to public with check (is_admin());
create policy "Admins removem depoimentos" on public.testimonials as permissive for delete to public using (is_admin());
create policy "Enable read access for all users" on public.testimonials as permissive for select to public using (true);
create policy "Usuário lê suas transações" on public.transactions as permissive for select to public using (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Users can insert their own secrets" on public.user_secrets as permissive for insert to public with check ((( SELECT auth.uid() AS uid) = id));
create policy "Users can update their own secrets" on public.user_secrets as permissive for update to public using ((id = ( SELECT auth.uid() AS uid))) with check ((id = ( SELECT auth.uid() AS uid)));
create policy "Users can view their own secrets" on public.user_secrets as permissive for select to public using ((id = ( SELECT auth.uid() AS uid)));
create policy "auth_admin_can_read_user_secrets" on public.user_secrets as permissive for select to supabase_auth_admin using (true);
create policy "Admins atualizam verificacoes" on public.user_verifications as permissive for update to public using (is_admin());
create policy "Admins removem verificacoes" on public.user_verifications as permissive for delete to public using (is_admin());
create policy "Usuário lê sua verificação" on public.user_verifications as permissive for select to public using (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Admins atualizam solicitacoes de verificacao" on public.verification_requests as permissive for update to public using (is_admin()) with check (is_admin());
create policy "Admins removem solicitacoes de verificacao" on public.verification_requests as permissive for delete to public using (is_admin());
create policy "Bloqueado nao insere" on public.verification_requests as restrictive for insert to public with check ((NOT ( SELECT usuario_bloqueado() AS usuario_bloqueado)));
create policy "Usuario cria sua propria solicitacao" on public.verification_requests as permissive for insert to public with check (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Usuario ve suas proprias solicitacoes" on public.verification_requests as permissive for select to public using (((( SELECT auth.uid() AS uid) = user_id) OR is_admin()));
create policy "Admins leem falhas de webhook" on public.webhook_failures as permissive for select to public using (is_admin());
create policy "Admin atualiza site-assets" on storage.objects as permissive for update to public using (((bucket_id = 'site-assets'::text) AND is_admin())) with check (((bucket_id = 'site-assets'::text) AND is_admin()));
create policy "Admin envia site-assets" on storage.objects as permissive for insert to public with check (((bucket_id = 'site-assets'::text) AND is_admin()));
create policy "Admin remove site-assets" on storage.objects as permissive for delete to public using (((bucket_id = 'site-assets'::text) AND is_admin()));
create policy "Admins leem todos os documentos KYC" on storage.objects as permissive for select to public using (((bucket_id = 'kyc-docs'::text) AND is_admin()));
create policy "Apenas admin sobe banners" on storage.objects as permissive for all to public using (((bucket_id = 'profile-banners'::text) AND is_admin())) with check (((bucket_id = 'profile-banners'::text) AND is_admin()));
create policy "Auth users can upload ad images" on storage.objects as permissive for insert to public with check (((bucket_id = 'ad-images'::text) AND (auth.role() = 'authenticated'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Limite de envios por hora" on storage.objects as restrictive for insert to authenticated with check ((is_admin() OR (envio_dentro_do_limite(bucket_id) AND (NOT usuario_bloqueado()))));
create policy "Midia de anuncio nao e substituida" on storage.objects as restrictive for update to authenticated using (((bucket_id <> ALL (ARRAY['ad-images'::text, 'ad-videos'::text])) OR is_admin()));
create policy "Trava kyc-docs apos aprovacao (delete)" on storage.objects as restrictive for delete to public using (((bucket_id <> 'kyc-docs'::text) OR is_admin() OR (NOT (EXISTS ( SELECT 1
   FROM verification_requests vr
  WHERE ((vr.user_id = auth.uid()) AND (vr.status = 'approved'::text)))))));
create policy "Trava kyc-docs apos aprovacao (update)" on storage.objects as restrictive for update to public using (((bucket_id <> 'kyc-docs'::text) OR is_admin() OR (NOT (EXISTS ( SELECT 1
   FROM verification_requests vr
  WHERE ((vr.user_id = auth.uid()) AND (vr.status = 'approved'::text)))))));
create policy "Users can delete own kyc docs" on storage.objects as permissive for delete to authenticated using (((bucket_id = 'kyc-docs'::text) AND (auth.uid() = owner)));
create policy "Users can delete their own images" on storage.objects as permissive for delete to public using (((bucket_id = 'ad-images'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Users can select own kyc docs" on storage.objects as permissive for select to authenticated using (((bucket_id = 'kyc-docs'::text) AND (auth.uid() = owner)));
create policy "Users can update own kyc docs" on storage.objects as permissive for update to authenticated using (((bucket_id = 'kyc-docs'::text) AND (auth.uid() = owner)));
create policy "Usuario le os proprios arquivos" on storage.objects as permissive for select to authenticated using (((bucket_id = ANY (ARRAY['ad-images'::text, 'ad-videos'::text, 'avatars'::text, 'profile-banners'::text])) AND (owner = ( SELECT auth.uid() AS uid))));
create policy "Usuario sobe o proprio avatar" on storage.objects as permissive for insert to public with check (((bucket_id = 'avatars'::text) AND (auth.role() = 'authenticated'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Usuario sobe o proprio banner" on storage.objects as permissive for insert to public with check (((bucket_id = 'profile-banners'::text) AND (auth.role() = 'authenticated'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Usuario sobe o proprio documento kyc" on storage.objects as permissive for insert to public with check (((bucket_id = 'kyc-docs'::text) AND (auth.role() = 'authenticated'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Usuário atualiza próprias imagens" on storage.objects as permissive for update to public using (((owner = auth.uid()) OR is_admin())) with check ((is_admin() OR ((owner = auth.uid()) AND (bucket_id = ANY (ARRAY['ad-images'::text, 'ad-videos'::text, 'avatars'::text, 'profile-banners'::text, 'kyc-docs'::text])) AND ((auth.uid())::text = ANY (storage.foldername(name))))));
create policy "Usuário deleta próprias imagens" on storage.objects as permissive for delete to public using (((owner = auth.uid()) OR is_admin()));
create policy "Usuários autenticados podem enviar vídeos" on storage.objects as permissive for insert to public with check (((bucket_id = 'ad-videos'::text) AND (auth.role() = 'authenticated'::text) AND (owner = auth.uid()) AND (is_admin() OR (EXISTS ( SELECT 1
   FROM (user_secrets us
     JOIN plans p ON (((p.id)::text = us.plan_id)))
  WHERE ((us.id = auth.uid()) AND p.has_video))))));
create policy "Usuários leem seus próprios documentos KYC" on storage.objects as permissive for select to authenticated using (((bucket_id = 'kyc-docs'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
create policy "Usuários podem atualizar próprios banners" on storage.objects as permissive for update to public using (((bucket_id = 'profile-banners'::text) AND (auth.uid() = owner)));
create policy "Usuários podem atualizar próprios vídeos" on storage.objects as permissive for update to public using (((bucket_id = 'ad-videos'::text) AND (auth.uid() = owner)));
create policy "Usuários podem deletar próprios banners" on storage.objects as permissive for delete to public using (((bucket_id = 'profile-banners'::text) AND (auth.uid() = owner)));
create policy "Usuários podem deletar próprios vídeos" on storage.objects as permissive for delete to public using (((bucket_id = 'ad-videos'::text) AND (auth.uid() = owner)));

-- ─── permissões ───
revoke all on public.ad_quota_pending from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.ad_quota_pending to anon;
grant insert, select, update, delete, references on public.ad_quota_pending to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.ad_quota_pending to service_role;
revoke all on public.ad_view_debounce from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.ad_view_debounce to anon;
grant insert, select, update, delete, references on public.ad_view_debounce to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.ad_view_debounce to service_role;
revoke all on public.ad_views_daily from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.ad_views_daily to anon;
grant insert, select, update, delete, references on public.ad_views_daily to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.ad_views_daily to service_role;
revoke all on public.admin_audit_log from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.admin_audit_log to anon;
grant insert, select, update, delete, references on public.admin_audit_log to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.admin_audit_log to service_role;
revoke all on public.ads from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.ads to anon;
grant insert, select, update, delete, references on public.ads to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.ads to service_role;
revoke all on public.ads_archive from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.ads_archive to service_role;
revoke all on public.api_keys from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.api_keys to anon;
grant insert, select, update, delete, references on public.api_keys to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.api_keys to service_role;
revoke all on public.api_request_logs from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.api_request_logs to service_role;
grant select on public.api_request_logs to authenticated;
revoke all on public.auction_bids from public, anon, authenticated, service_role;
grant select, references on public.auction_bids to anon;
grant select, references on public.auction_bids to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.auction_bids to service_role;
revoke all on public.auction_events from public, anon, authenticated, service_role;
grant select, references on public.auction_events to anon;
grant insert, select, update, delete, references on public.auction_events to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.auction_events to service_role;
revoke all on public.auction_lot_bids from public, anon, authenticated, service_role;
grant select, references on public.auction_lot_bids to anon;
grant select, references on public.auction_lot_bids to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.auction_lot_bids to service_role;
revoke all on public.auction_lots from public, anon, authenticated, service_role;
grant select, references on public.auction_lots to anon;
grant insert, select, update, delete, references on public.auction_lots to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.auction_lots to service_role;
revoke all on public.auctions from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.auctions to anon;
grant insert, select, update, delete, references on public.auctions to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.auctions to service_role;
revoke all on public.avisos_admin from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.avisos_admin to service_role;
revoke all on public.avisos_anuncio from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.avisos_anuncio to service_role;
grant select on public.avisos_anuncio to authenticated;
revoke all on public.banners from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.banners to anon;
grant insert, select, update, delete, references on public.banners to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.banners to service_role;
revoke all on public.categories from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.categories to anon;
grant insert, select, update, delete, references on public.categories to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.categories to service_role;
revoke all on public.cidades from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.cidades to anon;
grant insert, select, update, delete, references on public.cidades to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.cidades to service_role;
revoke all on public.contact_messages from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.contact_messages to anon;
grant insert, select, update, delete, references on public.contact_messages to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.contact_messages to service_role;
revoke all on public.coupon_redemptions from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.coupon_redemptions to service_role;
revoke all on public.coupons from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.coupons to anon;
grant insert, select, update, delete, references on public.coupons to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.coupons to service_role;
revoke all on public.customers from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.customers to anon;
grant insert, select, update, delete, references on public.customers to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.customers to service_role;
revoke all on public.estados from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.estados to anon;
grant insert, select, update, delete, references on public.estados to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.estados to service_role;
revoke all on public.eventos from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.eventos to anon;
grant insert, select, update, delete, references on public.eventos to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.eventos to service_role;
revoke all on public.favorites from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.favorites to anon;
grant insert, select, update, delete, references on public.favorites to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.favorites to service_role;
revoke all on public.institutional_pages from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.institutional_pages to anon;
grant insert, select, update, delete, references on public.institutional_pages to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.institutional_pages to service_role;
revoke all on public.invoices from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.invoices to anon;
grant insert, select, update, delete, references on public.invoices to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.invoices to service_role;
revoke all on public.messages from public, anon, authenticated, service_role;
grant insert, select, references on public.messages to anon;
grant insert, select, references on public.messages to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.messages to service_role;
revoke all on public.paises from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.paises to anon;
grant insert, select, update, delete, references on public.paises to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.paises to service_role;
revoke all on public.pending_password_recovery from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.pending_password_recovery to anon;
grant insert, select, update, delete, references on public.pending_password_recovery to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.pending_password_recovery to service_role;
revoke all on public.plans from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.plans to anon;
grant insert, select, update, delete, references on public.plans to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.plans to service_role;
revoke all on public.platform_settings from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.platform_settings to anon;
grant insert, select, update, delete, references on public.platform_settings to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.platform_settings to service_role;
revoke all on public.profile_secrets from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.profile_secrets to anon;
grant insert, select, update, delete, references on public.profile_secrets to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.profile_secrets to service_role;
revoke all on public.profiles from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.profiles to service_role;
revoke all on public.public_profiles from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.public_profiles to anon;
grant insert, select, update, delete, references on public.public_profiles to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.public_profiles to service_role;
revoke all on public.rate_limit_hits from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.rate_limit_hits to anon;
grant insert, select, update, delete, references on public.rate_limit_hits to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.rate_limit_hits to service_role;
revoke all on public.render_events_log from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.render_events_log to anon;
grant insert, select, update, delete, references on public.render_events_log to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.render_events_log to service_role;
revoke all on public.reports from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.reports to anon;
grant insert, select, update, delete, references on public.reports to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.reports to service_role;
revoke all on public.rotinas_diarias from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.rotinas_diarias to service_role;
grant select on public.rotinas_diarias to authenticated;
revoke all on public.search_metrics from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.search_metrics to anon;
grant insert, select, update, delete, references on public.search_metrics to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.search_metrics to service_role;
revoke all on public.seller_reviews from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.seller_reviews to anon;
grant insert, select, update, delete, references on public.seller_reviews to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.seller_reviews to service_role;
revoke all on public.subcategories from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.subcategories to anon;
grant insert, select, update, delete, references on public.subcategories to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.subcategories to service_role;
revoke all on public.subscriptions from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.subscriptions to anon;
grant insert, select, update, delete, references on public.subscriptions to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.subscriptions to service_role;
revoke all on public.system_health_samples from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.system_health_samples to anon;
grant insert, select, update, delete, references on public.system_health_samples to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.system_health_samples to service_role;
revoke all on public.testimonials from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.testimonials to anon;
grant insert, select, update, delete, references on public.testimonials to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.testimonials to service_role;
revoke all on public.top_sellers_view from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.top_sellers_view to anon;
grant insert, select, update, delete, references on public.top_sellers_view to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.top_sellers_view to service_role;
revoke all on public.transactions from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.transactions to anon;
grant insert, select, update, delete, references on public.transactions to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.transactions to service_role;
revoke all on public.user_secrets from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.user_secrets to anon;
grant insert, select, update, delete, references on public.user_secrets to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.user_secrets to service_role;
grant select on public.user_secrets to supabase_auth_admin;
revoke all on public.user_verifications from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.user_verifications to anon;
grant insert, select, update, delete, references on public.user_verifications to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.user_verifications to service_role;
revoke all on public.verification_requests from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.verification_requests to anon;
grant insert, select, update, delete, references on public.verification_requests to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.verification_requests to service_role;
revoke all on public.webhook_events from public, anon, authenticated, service_role;
grant insert, select, update, delete, truncate, references, trigger on public.webhook_events to service_role;
revoke all on public.webhook_failures from public, anon, authenticated, service_role;
grant insert, select, update, delete, references on public.webhook_failures to anon;
grant insert, select, update, delete, references on public.webhook_failures to authenticated;
grant insert, select, update, delete, truncate, references, trigger on public.webhook_failures to service_role;
grant update (slug) on public.eventos to anon;
grant update (slug) on public.eventos to authenticated;
grant select (ads_count) on public.profiles to anon;
grant select (ads_count) on public.profiles to authenticated;
grant select (avatar_url) on public.profiles to anon;
grant select (avatar_url), update (avatar_url) on public.profiles to authenticated;
grant select (banner_url) on public.profiles to anon;
grant select (banner_url), update (banner_url) on public.profiles to authenticated;
grant select (bio) on public.profiles to anon;
grant select (bio), update (bio) on public.profiles to authenticated;
grant select (city) on public.profiles to anon;
grant select (city), update (city) on public.profiles to authenticated;
grant select (country) on public.profiles to anon;
grant select (country), update (country) on public.profiles to authenticated;
grant select (created_at) on public.profiles to anon;
grant select (created_at) on public.profiles to authenticated;
grant select (display_name) on public.profiles to anon;
grant select (display_name), update (display_name) on public.profiles to authenticated;
grant select (email_verified) on public.profiles to anon;
grant select (email_verified) on public.profiles to authenticated;
grant select (id) on public.profiles to anon;
grant select (id) on public.profiles to authenticated;
grant select (kyc_status) on public.profiles to anon;
grant select (kyc_status) on public.profiles to authenticated;
grant select (name) on public.profiles to anon;
grant select (name), update (name) on public.profiles to authenticated;
grant select (phone_verified) on public.profiles to anon;
grant select (phone_verified) on public.profiles to authenticated;
grant select (slug) on public.profiles to anon;
grant select (slug) on public.profiles to authenticated;
grant select (state) on public.profiles to anon;
grant select (state), update (state) on public.profiles to authenticated;
grant select (updated_at) on public.profiles to anon;
grant select (updated_at), update (updated_at) on public.profiles to authenticated;
grant select (verified) on public.profiles to anon;
grant select (verified) on public.profiles to authenticated;
grant select (whatsapp_verified) on public.profiles to anon;
grant select (whatsapp_verified) on public.profiles to authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- ─── atualização em tempo real ───
alter publication supabase_realtime add table public.auction_events;
alter publication supabase_realtime add table public.auction_lots;
alter publication supabase_realtime add table public.messages;

-- ─── rotinas agendadas ───
select cron.schedule('advance-scheduled-auctions', '*/5 * * * *', 'select public.advance_scheduled_auctions()');
select cron.schedule('avisar-admin', '*/10 * * * *', 'select public.avisar_admin()');
select cron.schedule('expire-ads', '*/15 * * * *', 'select public.expire_ads()');
select cron.schedule('expire-stale-pending-subscriptions', '*/5 * * * *', 'select public.expire_stale_pending_subscriptions()');
select cron.schedule('purge-old-api-request-logs', '0 3 * * *', 'select public.purge_old_api_request_logs()');
select cron.schedule('purge-old-pending-password-recovery', '15 3 * * *', 'select public.purge_old_pending_password_recovery()');
select cron.schedule('purge-old-webhook-failures', '30 3 * * *', 'select public.purge_old_webhook_failures()');
select cron.schedule('rotinas-diarias', '*/5 5-7 * * *', 'select public.executar_rotinas_diarias()');
