-- Pagina propria do lote (mais fotos), WhatsApp da leiloeira e pedido de
-- divulgacao de leilao, que e respondido por WhatsApp e nao exige e-mail.
-- Aplicar ANTES de publicar o site: as consultas ja pedem as colunas.
alter table public.auction_lots add column if not exists images text[] not null default '{}';
comment on column public.auction_lots.images is 'Fotos alem da principal (coluna image).';
alter table public.auction_lots drop constraint if exists auction_lots_images_limite;
alter table public.auction_lots add constraint auction_lots_images_limite check (cardinality(images) <= 9);

alter table public.auction_events add column if not exists organizer_whatsapp text;
comment on column public.auction_events.organizer_whatsapp is 'WhatsApp publico da leiloeira, so digitos e com codigo do pais.';
alter table public.auction_events drop constraint if exists auction_events_organizer_whatsapp_valido;
alter table public.auction_events add constraint auction_events_organizer_whatsapp_valido
  check (organizer_whatsapp is null or organizer_whatsapp ~ '^[0-9]{10,15}$');

alter table public.contact_messages alter column email drop not null;
alter table public.contact_messages drop constraint if exists contact_messages_com_contato;
alter table public.contact_messages add constraint contact_messages_com_contato
  check (email is not null or phone is not null);
