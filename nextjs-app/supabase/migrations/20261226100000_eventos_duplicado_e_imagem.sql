-- Conteudo de demonstracao na agenda (teste de 2026-12-26).
-- "Expo Zebu 2026" repete a "ExpoZebu" (mesma feira, cidade e periodo).
delete from public.eventos
 where id = 'f959137d-c6fb-4018-b45f-69920f226df8' and title = 'Expo Zebu 2026';

-- A foto do AgroShow Sul nao existe mais no Unsplash (404).
update public.eventos
   set image = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=800&auto=format&fit=crop'
 where id = '24984d2d-c7c7-43ad-9250-dd1bf345901c'
   and image like '%photo-1592982537447%';
