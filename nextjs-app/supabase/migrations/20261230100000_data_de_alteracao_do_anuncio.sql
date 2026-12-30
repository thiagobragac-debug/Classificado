-- ads.updated_at passa a ser gravada pelo banco sempre que o anúncio muda. Antes dependia de
-- quem gravava, e a edição pela tela do vendedor não a mexia: o admin podia aprovar um texto
-- trocado depois de lido. O valor enviado pelo cliente é ignorado: se ele pudesse repor a data
-- antiga, a conferência da aprovação não valeria. Visita e destaque não contam como mudança.
-- Reaplicável. Pode entrar antes ou depois do código.
begin;

create or replace function public.marcar_alteracao_do_anuncio()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
declare
  fora constant text[] := array['updated_at','views_count','search_vector','fts','featured'];
begin
  if (to_jsonb(new) - fora) is distinct from (to_jsonb(old) - fora) then
    new.updated_at := clock_timestamp();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$function$;
revoke all on function public.marcar_alteracao_do_anuncio() from public, anon, authenticated;

-- "zz_u": o último dos gatilhos BEFORE, para ver a linha como ela vai ser gravada.
drop trigger if exists zz_updated_at_do_anuncio on public.ads;
create trigger zz_updated_at_do_anuncio before update on public.ads
  for each row execute function public.marcar_alteracao_do_anuncio();

commit;
