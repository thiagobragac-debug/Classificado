-- Decisao do dono (2026-12-26): poderes de admin exigem verificacao em duas
-- etapas. is_admin() e usada por todas as policies e gatilhos de admin; agora
-- so vale em sessao aal2 (senha + codigo do aplicativo autenticador).
--
-- APLICAR POR ULTIMO: primeiro publicar o codigo com /verificacao-admin, o
-- admin cadastrar o autenticador e entrar no painel; so entao aplicar aqui.
-- Aplicada antes, o painel abre sem dados ate o cadastro ser feito.
--
-- Celular perdido: no painel do Supabase, Authentication > Users > o admin >
-- remover o fator; no proximo acesso o site pede um novo cadastro.
create or replace function public.is_admin()
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  return coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (
       select 1 from public.user_secrets
       where id = auth.uid() and is_admin = true
     );
end;
$function$;
