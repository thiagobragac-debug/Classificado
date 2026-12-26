-- Ajuda e Denuncia: passam a descrever o que o site faz hoje (moderacao antes de
-- publicar, fotos por plano, botao Denunciar, contato por mensagem).
-- Troca so os trechos errados; se o texto foi editado no admin, avisa e nao mexe.
create or replace function pg_temp.trocar(p_id text, p_coluna text, p_de text, p_para text) returns void
language plpgsql as $f$
declare n integer;
begin
  execute format('update public.institutional_pages set %1$I = replace(%1$I, $1, $2), updated_at = now() where id = $3 and position($1 in %1$I) > 0 and position($2 in %1$I) = 0', p_coluna)
    using p_de, p_para, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise warning 'trecho nao encontrado em % (%): %', p_id, p_coluna, left(p_de, 60); end if;
end $f$;

do $do$
begin
  perform pg_temp.trocar('ajuda', 'content', $t$<strong data-i18n="inst_tpl_3">"+ Novo Anúncio"</strong>$t$, $t$<strong>"Anunciar"</strong>$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$<strong data-i18n="inst_tpl_3">"+ Nuevo Anuncio"</strong>$t$, $t$<strong>"Anunciar"</strong>$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$adicione fotos (mínimo 1, máximo 12)$t$, $t$adicione fotos (a quantidade depende do seu plano)$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$agregá fotos (mínimo 1, máximo 12)$t$, $t$agregá fotos (la cantidad depende de tu plan)$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$O anúncio ficará disponível em instantes.$t$, $t$O anúncio passa por uma análise da nossa equipe antes de aparecer no site.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$El anuncio estará disponible en instantes.$t$, $t$El anuncio pasa por una revisión de nuestro equipo antes de aparecer en el sitio.$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$Anúncios vendidos podem ser marcados como tal e são arquivados automaticamente.$t$, $t$Se já vendeu, pause ou exclua o anúncio.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$Los anuncios vendidos pueden marcarse como tales y se archivan automáticamente.$t$, $t$Si ya vendiste, pausá o eliminá el anuncio.$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$<p data-i18n="inst_tpl_html_75">Envie e-mail para$t$, $t$<p>Clique em "Denunciar" na página do anúncio ou envie e-mail para$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$<p data-i18n="inst_tpl_html_75">Enviá un correo a$t$, $t$<p>Hacé clic en "Denunciar" en la página del anuncio o enviá un correo a$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$Confirme pelo link enviado ao seu e-mail (verifique o spam).$t$, $t$Se pedirmos a confirmação do e-mail, use o link que enviamos (verifique o spam).$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$Confirmá con el enlace enviado a tu correo (revisá el spam).$t$, $t$Si te pedimos confirmar el correo, usá el enlace que te enviamos (revisá el spam).$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$anúncio em análise (primeiros minutos após publicação); conta não confirmada por e-mail; $t$, $t$anúncio em análise pela nossa equipe; $t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$anuncio en análisis (primeros minutos tras la publicación); cuenta no confirmada por correo electrónico; $t$, $t$anuncio en análisis por nuestro equipo; $t$);
  perform pg_temp.trocar('ajuda', 'content', $t$Cada anúncio exibe o <strong data-i18n="inst_tpl_98">telefone ou WhatsApp</strong> informado pelo anunciante.$t$, $t$Entre na sua conta e envie uma <strong>mensagem pela página do anúncio</strong>. Quando o anunciante informa o WhatsApp, o botão também aparece ali.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$Cada anuncio muestra el <strong data-i18n="inst_tpl_98">teléfono o WhatsApp</strong> indicado por el anunciante.$t$, $t$Ingresá a tu cuenta y enviá un <strong>mensaje desde la página del anuncio</strong>. Cuando el anunciante informa su WhatsApp, el botón también aparece ahí.$t$);
  perform pg_temp.trocar('denuncia', 'content', $t$<li data-i18n="inst_tpl_html_536"><strong data-i18n="inst_tpl_535">Confirmação (até 24h):</strong> Protocolo de recebimento automático.</li>$t$, $t$<li><strong>Recebimento:</strong> A denúncia feita pelo site entra na fila da moderação.</li>$t$);
  perform pg_temp.trocar('denuncia', 'content_es', $t$<li data-i18n="inst_tpl_html_536"><strong data-i18n="inst_tpl_535">Confirmación (hasta 24h):</strong> Protocolo de recepción automático.</li>$t$, $t$<li><strong>Recepción:</strong> La denuncia hecha en el sitio entra en la cola de moderación.</li>$t$);
end $do$;
