-- Aplicar DEPOIS que o site com a rodada 8 estiver no ar: a versão anterior lê esta coluna na
-- página do anúncio, e sem a permissão a página inteira deixa de abrir.
-- Qualquer visitante lia, com o nome, quem está com a verificação pendente ou recusada.
-- O selo continua público em profiles.verified; o próprio dono usa meu_kyc_status().
revoke select (kyc_status) on public.profiles from public, anon, authenticated;
notify pgrst, 'reload schema';
