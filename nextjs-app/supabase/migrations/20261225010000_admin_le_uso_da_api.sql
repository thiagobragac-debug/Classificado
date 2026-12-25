-- Admin > Chaves de API > Uso mostrava sempre zero (achado ao vivo, 2026-12-25):
-- a policy "Admin read on api_request_logs" existe, mas falta o GRANT de SELECT,
-- então todo admin recebia 403. A RLS continua sendo a barreira: só is_admin()
-- enxerga linhas. A função agregada evita o teto de 1000 linhas da consulta.
grant select on public.api_request_logs to authenticated;

create or replace function public.get_api_daily_stats(since_date timestamptz)
returns table(day text, total bigint, success bigint, errors bigint, avg_ms integer)
language sql stable security invoker set search_path to 'public'
as $$
  select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD'),
         count(*),
         count(*) filter (where status_code < 400),
         count(*) filter (where status_code >= 400),
         coalesce(round(avg(duration_ms)), 0)::int
    from public.api_request_logs
   where created_at >= since_date
   group by 1 order by 1;
$$;
revoke all on function public.get_api_daily_stats(timestamptz) from public, anon;
grant execute on function public.get_api_daily_stats(timestamptz) to authenticated;
notify pgrst, 'reload schema';
