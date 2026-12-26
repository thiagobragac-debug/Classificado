-- 1) O selo de verificado passa a depender so da conferencia de identidade:
--    sai da lista de beneficios dos planos. So mexe nesses itens, para nao
--    desfazer textos que o admin tenha editado.
create or replace function pg_temp.sem_selo(lista jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(to_jsonb(regexp_replace(x, '^\s*sell?o\s+(de\s+vendedor\s+)?verificado\s*\+\s*', '', 'i')) order by n), '[]'::jsonb)
  from jsonb_array_elements_text(lista) with ordinality t(x, n)
  where x !~* '^\s*sell?o\s+(de\s+vendedor\s+)?verificado\s*$'
$$;

update public.plans set features = pg_temp.sem_selo(features)
 where jsonb_typeof(features) = 'array' and features::text ~* 'sell?o';
update public.plans set features_es = pg_temp.sem_selo(features_es)
 where jsonb_typeof(features_es) = 'array' and features_es::text ~* 'sell?o';

-- 2) A coluna era NOT NULL com ON DELETE SET NULL: excluir a conta de um admin
--    que ja tinha agido sempre falhava. O registro da acao continua guardado.
alter table public.admin_audit_log alter column admin_id drop not null;
