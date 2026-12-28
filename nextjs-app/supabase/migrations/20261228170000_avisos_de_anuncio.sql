-- Registro dos e-mails de aprovação e recusa de anúncio, mostrado em /admin/anuncios.
-- Só o servidor grava; só o administrador lê. Reaplicável.
begin;

create table if not exists public.avisos_anuncio (
  id         bigint generated always as identity primary key,
  ad_id      uuid not null references public.ads(id) on delete cascade,
  decisao    text not null check (decisao in ('aprovado', 'recusado')),
  enviado    boolean not null,  -- false: o provedor de e-mail recusou ou não respondeu
  criado_em  timestamptz not null default now()
);
create index if not exists avisos_anuncio_ad_idx on public.avisos_anuncio (ad_id, criado_em desc);

alter table public.avisos_anuncio enable row level security;
revoke all on public.avisos_anuncio from anon, authenticated;
grant select on public.avisos_anuncio to authenticated;
grant select, insert on public.avisos_anuncio to service_role;

drop policy if exists "avisos_anuncio_admin_le" on public.avisos_anuncio;
create policy "avisos_anuncio_admin_le" on public.avisos_anuncio
  for select to authenticated using ((select public.is_admin()));

notify pgrst, 'reload schema';
commit;
