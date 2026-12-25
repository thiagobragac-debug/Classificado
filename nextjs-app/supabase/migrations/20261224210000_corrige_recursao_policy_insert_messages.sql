-- BUG CRÍTICO (achado ao vivo em produção, 2026-12-24): NENHUMA mensagem do
-- chat comprador↔vendedor podia ser enviada. Todo INSERT em public.messages
-- (caixa "Enviar Mensagem" da página do anúncio E resposta pela aba Mensagens
-- do painel) voltava HTTP 500 do Postgrest:
--
--   42P17  infinite recursion detected in policy for relation "messages"
--
-- e a tela mostrava só "Erro ao enviar. Tente novamente." A última mensagem
-- gravada com sucesso em produção era de 2026-07-15.
--
-- Causa: a policy de INSERT "msgs_insert_dono_ou_resposta" (migration
-- 20260902010000) tem, no WITH CHECK, um EXISTS que consulta a PRÓPRIA tabela
-- public.messages (o ramo "é uma resposta a quem já me escreveu"). O Postgres
-- não permite que a policy de uma tabela consulte essa mesma tabela
-- diretamente: ao reescrever a consulta ele precisa aplicar as policies de
-- messages dentro da policy de messages e aborta com 42P17 — sempre, ainda no
-- planejamento, mesmo quando o primeiro ramo (is_ad_owner) seria verdadeiro.
--
-- Correção: o mesmo teste passa a morar numa função SECURITY DEFINER (mesmo
-- padrão de is_ad_owner, logo acima daquela policy). O corpo da função é
-- planejado à parte e roda como o dono da tabela, então não entra na
-- reescrita da policy e não há recursão. A regra de negócio é IDÊNTICA:
-- só envia quem é o próprio remetente E (o destinatário é o dono do anúncio
-- OU o destinatário já me mandou mensagem sobre este mesmo anúncio).
--
-- auth.uid() é lido DENTRO da função (do JWT de quem chamou), nunca recebido
-- por parâmetro — não dá pra perguntar "fulano recebeu mensagem de sicrano?"
-- sobre terceiros.

create or replace function public.recebi_mensagem_de(p_ad_id uuid, p_remetente uuid)
returns boolean
language sql
security definer
stable
set search_path to 'public'
as $$
  select exists (
    select 1
      from public.messages m
     where m.ad_id = p_ad_id
       and m.sender_id = p_remetente
       and m.receiver_id = (select auth.uid())
  );
$$;

revoke all on function public.recebi_mensagem_de(uuid, uuid) from public;
revoke execute on function public.recebi_mensagem_de(uuid, uuid) from anon;
grant execute on function public.recebi_mensagem_de(uuid, uuid) to authenticated;

drop policy if exists "msgs_insert_dono_ou_resposta" on public.messages;

create policy "msgs_insert_dono_ou_resposta"
on public.messages for insert
with check (
  (select auth.uid()) = sender_id
  and (
    public.is_ad_owner(messages.ad_id, messages.receiver_id)
    or public.recebi_mensagem_de(messages.ad_id, messages.receiver_id)
  )
);

-- Conferência depois de aplicar (rodar no SQL Editor):
--   select policyname, with_check from pg_policies
--    where schemaname = 'public' and tablename = 'messages' and cmd = 'INSERT';
-- O with_check não pode mais conter "FROM messages".
