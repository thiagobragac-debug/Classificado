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

-- O prazo passa a constar da Política de Privacidade, em Retenção e Exclusão de Dados.
do $do$
declare r record; n integer;
begin
  for r in select * from (values
    ('content', '<strong data-i18n="inst_tpl_379">Logs de acesso:</strong>', '<li><strong>Fotos do documento e selfie da verificação:</strong> apagadas 180 dias depois da decisão. Ficam só o resultado e a data.</li>'),
    ('content_es', '<strong data-i18n="inst_tpl_379">Registros de acceso:</strong>', '<li><strong>Fotos del documento y selfie de la verificación:</strong> se eliminan 180 días después de la decisión. Solo quedan el resultado y la fecha.</li>')
  ) t(coluna, marca, novo) loop
    execute format($q$update public.institutional_pages set %1$I = replace(%1$I, $1, $2), updated_at = now()
      where id = 'privacidade' and position($1 in %1$I) > 0 and position($3 in %1$I) = 0$q$, r.coluna)
      using '<li data-i18n="inst_tpl_html_381">' || r.marca, r.novo || E'\n      <li data-i18n="inst_tpl_html_381">' || r.marca, r.novo;
    get diagnostics n = row_count;
    if n = 0 then raise warning 'privacidade (%): texto ja incluido ou trecho nao encontrado', r.coluna; end if;
  end loop;
end $do$;

notify pgrst, 'reload schema';
