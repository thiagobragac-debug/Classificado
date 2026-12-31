-- Aplicar DEPOIS de o site que usa nome_publico estar no ar: a versão anterior pede profiles.name e deixaria de abrir.
revoke select (name) on public.profiles from public, anon, authenticated;
