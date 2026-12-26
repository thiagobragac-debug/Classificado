-- user_secrets.email e o e-mail que o admin ve na lista de usuarios e na fila
-- de verificacao. Ele so nasce pelo gatilho on_profile_created_secret
-- (SECURITY DEFINER, copia de auth.users) -- nenhuma tela grava esse campo --
-- mas a policy de UPDATE deixava o proprio usuario troca-lo pelo REST direto
-- e aparecer para o admin com um e-mail que nao e o da conta.
-- Mesmo padrao dos outros gatilhos (INVOKER + current_user): valor antigo
-- mantido em silencio para gravacao direta; service_role e funcoes do
-- servidor passam.
create or replace function public.guard_user_secrets_email()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('service_role', 'postgres', 'supabase_admin') or public.is_admin() then
    return new;
  end if;
  new.email := old.email;
  return new;
end;
$$;

revoke execute on function public.guard_user_secrets_email() from public, anon, authenticated;

drop trigger if exists guard_user_secrets_email on public.user_secrets;
create trigger guard_user_secrets_email
  before update of email on public.user_secrets
  for each row execute function public.guard_user_secrets_email();
