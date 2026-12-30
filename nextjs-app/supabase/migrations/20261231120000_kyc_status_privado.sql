-- Aplicar DEPOIS que o site com a rodada 8 estiver no ar: a versão anterior lê esta coluna na
-- página do anúncio, e sem a permissão a página inteira deixa de abrir.
-- Qualquer visitante lia, com o nome, quem está com a verificação pendente ou recusada.
-- O selo continua público em profiles.verified; o próprio dono usa meu_kyc_status().
revoke select (kyc_status) on public.profiles from public, anon, authenticated;

-- Só o servidor grava foto de anúncio (a versão anterior do site envia com a sessão da pessoa).
-- O admin continua enviando os banners pela tela dele.
drop policy if exists "Auth users can upload ad images" on storage.objects;
drop policy if exists "Admin envia imagens de anuncio e banner" on storage.objects;
create policy "Admin envia imagens de anuncio e banner" on storage.objects for insert to authenticated
  with check (bucket_id = 'ad-images' and public.is_admin() and (select auth.uid())::text = (storage.foldername(name))[1]);

-- Documento e selfie saem 180 dias depois da decisão. A rota só existe no site novo.
insert into public.rotinas_diarias (rota, ordem) values ('purge-kyc-docs', 80) on conflict (rota) do nothing;

notify pgrst, 'reload schema';
