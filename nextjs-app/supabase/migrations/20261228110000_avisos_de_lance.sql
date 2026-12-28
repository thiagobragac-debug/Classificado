-- Avisos de lance por e-mail (2026-12-28): lance superado e maior lance.
-- APLICAR ANTES de publicar o codigo. Sem ela o lance continua funcionando,
-- so os e-mails nao saem.
--
-- As marcas ficam no proprio lance: quem for enviar reserva a linha primeiro
-- (update ... where marca is null), entao o mesmo aviso nunca sai duas vezes.
alter table public.auction_lot_bids add column if not exists outbid_notified_at timestamptz;
alter table public.auction_lot_bids add column if not exists winner_notified_at timestamptz;
comment on column public.auction_lot_bids.outbid_notified_at is 'Quando o autor foi avisado por e-mail de que este lance foi superado.';
comment on column public.auction_lot_bids.winner_notified_at is 'Quando o autor foi avisado por e-mail de que este foi o maior lance do lote.';

-- Lances anteriores a esta regra nao geram aviso retroativo.
update public.auction_lot_bids set winner_notified_at = now() where winner_notified_at is null;
