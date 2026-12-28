-- Repasse do contato do vencedor a leiloeira (2026-12-28): Termos 3.1, Politica de
-- Privacidade e Ajuda, em PT e ES. Tudo ou nada: se algum trecho mudou no admin,
-- a migration para sem alterar nada. Reaplicavel (se ja estiver na 3.1, nao faz nada).
do $do$
declare
  v_pub  text := to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY');
  v_vale text := to_char((now() at time zone 'America/Sao_Paulo')::date + 10, 'DD/MM/YYYY');
  r record;
  n integer;
begin
  if exists (select 1 from public.institutional_pages where id = 'termos' and content like '%Versão 3.1%') then return; end if;
  for r in select * from (values
    ('termos', 'content', $t$<strong>Versão 3.0</strong>, publicada em 26/12/2026. Para quem já tinha conta, vale a partir de 05/01/2027.$t$,
      $t$<strong>Versão 3.1</strong>, publicada em DATA_PUB. Para quem já tinha conta, vale a partir de DATA_VALE.$t$),
    ('termos', 'content_es', $t$<strong>Versión 3.0</strong>, publicada el 26/12/2026. Para quienes ya tenían cuenta, rige a partir del 05/01/2027.$t$,
      $t$<strong>Versión 3.1</strong>, publicada el DATA_PUB. Para quienes ya tenían cuenta, rige a partir del DATA_VALE.$t$),
    ('termos', 'content', $t$<li>Falhas de conexão podem impedir ou atrasar um lance.</li>$t$,
      $t$<li>Se o seu lance for o maior quando o leilão terminar, passamos seu nome, telefone e e-mail à leiloeira ou ao organizador, para confirmar o resultado e combinar pagamento e entrega. Os dados de quem não deu o maior lance não são repassados.</li><li>Falhas de conexão podem impedir ou atrasar um lance.</li>$t$),
    ('termos', 'content_es', $t$<li>Las fallas de conexión pueden impedir o demorar una puja.</li>$t$,
      $t$<li>Si tu puja es la más alta cuando termina el remate, pasamos tu nombre, teléfono y correo a la casa de remates o al organizador, para confirmar el resultado y coordinar el pago y la entrega. No se pasan los datos de quienes no hicieron la puja más alta.</li><li>Las fallas de conexión pueden impedir o demorar una puja.</li>$t$),
    ('privacidade', 'content', $t$<li><strong>Pagamentos:</strong> Pagar.me e Stripe, para processar assinaturas.</li>$t$,
      $t$<li><strong>Pagamentos:</strong> Pagar.me e Stripe, para processar assinaturas.</li><li><strong>Leiloeiras:</strong> se o seu lance for o maior de um lote, passamos seu nome, telefone e e-mail à leiloeira ou ao organizador daquele leilão, para confirmar o resultado e combinar pagamento e entrega.</li>$t$),
    ('privacidade', 'content_es', $t$<li><strong>Pagos:</strong> Pagar.me y Stripe, para procesar suscripciones.</li>$t$,
      $t$<li><strong>Pagos:</strong> Pagar.me y Stripe, para procesar suscripciones.</li><li><strong>Casas de remates:</strong> si tu puja es la más alta de un lote, pasamos tu nombre, teléfono y correo a la casa de remates o al organizador de ese remate, para confirmar el resultado y coordinar el pago y la entrega.</li>$t$),
    ('ajuda', 'content', $t$O compartilhamento ocorre apenas com fornecedores de infraestrutura (Supabase) e, exclusivamente mediante <strong data-i18n="inst_tpl_106">ordem judicial</strong>, com autoridades públicas.$t$,
      $t$Só compartilhamos dados com os serviços que fazem o site funcionar, com a leiloeira quando o seu lance é o maior de um lote e, mediante <strong>ordem judicial</strong>, com autoridades públicas.$t$),
    ('ajuda', 'content_es', $t$El intercambio de datos ocurre solo con proveedores de infraestructura (Supabase) y, exclusivamente mediante <strong data-i18n="inst_tpl_106">orden judicial</strong>, con autoridades públicas.$t$,
      $t$Solo compartimos datos con los servicios que hacen funcionar el sitio, con la casa de remates cuando tu puja es la más alta de un lote y, mediante <strong>orden judicial</strong>, con autoridades públicas.$t$)
  ) as t(id, coluna, de, para) loop
    execute format('update public.institutional_pages set %1$I = replace(%1$I, $1, $2), updated_at = now() where id = $3 and position($1 in %1$I) > 0', r.coluna)
      using r.de, replace(replace(r.para, 'DATA_PUB', v_pub), 'DATA_VALE', v_vale), r.id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'trecho nao encontrado em % (%): %', r.id, r.coluna, left(r.de, 60); end if;
  end loop;
end $do$;
