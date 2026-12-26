-- Decisao do dono (2026-12-26): apagar uma mensagem nao pode remove-la para os
-- dois lados. A policy de DELETE deixava qualquer participante apagar, pela
-- API, a linha unica da mensagem (inclusive a que o outro escreveu). O site
-- nao tem botao de apagar, entao nada na tela muda. Isso tambem fecha um
-- desvio do limite de envio, que conta as linhas existentes.
drop policy if exists "Usuários apagam as próprias conversas" on public.messages;
revoke delete on public.messages from anon, authenticated;
