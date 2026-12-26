-- 1) Contador de visitas: qualquer visitante chamava estas funcoes direto pela API
--    e inflava as visitas de um anuncio. So o servidor do site as usa.
--    APLICAR DEPOIS de publicar o codigo que chama com a chave de servico: antes
--    disso a pagina continua abrindo, mas as visitas deixam de ser contadas.
revoke execute on function public.increment_ad_view_safe(uuid, text) from public, anon, authenticated;
revoke execute on function public.increment_ad_view_safe(uuid) from public, anon, authenticated;
revoke execute on function public.increment_ad_views(uuid) from public, anon, authenticated;
grant execute on function public.increment_ad_view_safe(uuid, text) to service_role;

-- 2) Planos: tira promessas que o site nao entrega (WhatsApp sem numero publicado e
--    "analise avancada" inexistente) e a contagem de fotos, que a tela ja mostra.
update public.plans
   set features = '["Vídeo no anúncio","Suporte por email","Selo de Vendedor Verificado"]',
       features_es = '["Video en el anuncio","Soporte por correo electrónico","Sello de Vendedor Verificado"]'
 where id = '22222222-2222-2222-2222-222222222222';
update public.plans
   set features = '["Vídeo no anúncio","Suporte por email","Selo Verificado + Banner Premium"]',
       features_es = '["Video en el anuncio","Soporte por correo electrónico","Sello Verificado + Banner Premium"]'
 where id = '33333333-3333-3333-3333-333333333333';

-- 3) Leiloes: o "catalogo" era um PDF de exemplo do W3C.
update public.auction_events set catalog = null where catalog like 'https://www.w3.org/%dummy.pdf';

-- 4) Politicas de Privacidade e de Cookies: passam a descrever o que o site faz.
--    Troca so os trechos errados; se o texto foi editado no admin, avisa e nao mexe.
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
  perform pg_temp.trocar('privacidade', 'content', $t$<li data-i18n="inst_tpl_html_343"><strong data-i18n="inst_tpl_342">Dados de Cadastro:</strong> Nome, e-mail, telefone e estado/cidade, fornecidos voluntariamente para criação de conta e publicação de anúncios.</li>$t$, $t$<li><strong>Dados de Cadastro:</strong> Nome, e-mail, telefone, CPF ou CNPJ, CEP e endereço, para criação da conta, publicação de anúncios e cobrança de assinaturas.</li>
      <li><strong>Verificação de Identidade (opcional):</strong> Foto do documento e selfie, enviadas somente por quem pede a verificação do perfil e usadas para conferir a identidade.</li>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<li data-i18n="inst_tpl_html_343"><strong data-i18n="inst_tpl_342">Datos de Registro:</strong> Nombre, correo electrónico, teléfono y estado/ciudad, proporcionados voluntariamente para la creación de la cuenta y la publicación de anuncios.</li>$t$, $t$<li><strong>Datos de Registro:</strong> Nombre, correo electrónico, teléfono, CPF o CNPJ, código postal y dirección, para la creación de la cuenta, la publicación de anuncios y el cobro de suscripciones.</li>
      <li><strong>Verificación de Identidad (opcional):</strong> Foto del documento y selfie, enviadas solo por quien solicita la verificación del perfil y usadas para comprobar la identidad.</li>$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$<p data-i18n="inst_tpl_html_351">O Tauze Class <strong data-i18n="inst_tpl_350">não coleta</strong> dados sensíveis (Art. 5º, II, LGPD) como CPF, RG, dados biométricos, bancários ou de saúde. Dados de pagamento são processados exclusivamente por gateways certificados (PCI-DSS), sem acesso do Tauze Class aos dados completos do cartão.</p>$t$, $t$<p>Os dados completos do cartão são processados pelas empresas de pagamento e não ficam guardados no Tauze Class. Não pedimos dados de saúde, religião, opinião política ou origem racial.</p>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<p data-i18n="inst_tpl_html_351">Tauze Class <strong data-i18n="inst_tpl_350">no recolecta</strong> datos sensibles (Art. 5.º, II, LGPD) como CPF, RG, datos biométricos, bancarios o de salud. Los datos de pago son procesados exclusivamente por pasarelas certificadas (PCI-DSS), sin acceso de Tauze Class a los datos completos de la tarjeta.</p>$t$, $t$<p>Los datos completos de la tarjeta son procesados por las empresas de pago y no quedan guardados en Tauze Class. No pedimos datos de salud, religión, opinión política u origen racial.</p>$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$<li data-i18n="inst_tpl_html_365"><strong data-i18n="inst_tpl_364">Fornecedores de Infraestrutura:</strong> Supabase (banco de dados e autenticação), mediante cláusulas de confidencialidade compatíveis com a LGPD.</li>$t$, $t$<li><strong>Fornecedores de Infraestrutura:</strong> Supabase (banco de dados e autenticação), Render (hospedagem) e Resend (envio de e-mails).</li>
      <li><strong>Pagamentos:</strong> Pagar.me e Stripe, para processar assinaturas.</li>
      <li><strong>Google:</strong> Login com Google, se você escolher usá-lo; e Google Analytics e Google AdSense, somente se você aceitar os cookies não essenciais.</li>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<li data-i18n="inst_tpl_html_365"><strong data-i18n="inst_tpl_364">Proveedores de Infraestructura:</strong> Supabase (base de datos y autenticación), mediante cláusulas de confidencialidad compatibles con la LGPD.</li>$t$, $t$<li><strong>Proveedores de Infraestructura:</strong> Supabase (base de datos y autenticación), Render (alojamiento) y Resend (envío de correos).</li>
      <li><strong>Pagos:</strong> Pagar.me y Stripe, para procesar suscripciones.</li>
      <li><strong>Google:</strong> Inicio de sesión con Google, si eliges usarlo; y Google Analytics y Google AdSense, solo si aceptas las cookies no esenciales.</li>$t$);
  perform pg_temp.trocar('cookies', 'content', $t$ O Tauze Class <strong data-i18n="inst_tpl_567">não utiliza cookies para fins publicitários, rastreamento entre sites (cross-site tracking) ou comercialização de dados a anunciantes</strong>.$t$, $t$ Cookies de medição e de publicidade do Google só são usados depois que você aceita no aviso de cookies.$t$);
  perform pg_temp.trocar('cookies', 'content_es', $t$ Tauze Class <strong data-i18n="inst_tpl_567">no utiliza cookies con fines publicitarios, rastreo entre sitios (cross-site tracking) ni comercialización de datos a anunciantes</strong>.$t$, $t$ Las cookies de medición y de publicidad de Google solo se usan después de que las aceptas en el aviso de cookies.$t$);
  perform pg_temp.trocar('cookies', 'content', $t$<li data-i18n="inst_tpl_html_600"><strong data-i18n="inst_tpl_599">jsDelivr CDN:</strong> Entrega de arquivos JavaScript — sem coleta de dados pessoais identificáveis.</li>$t$, $t$<li><strong>Google Analytics e Google AdSense (somente com o seu aceite):</strong> <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">Como o Google usa os dados</a></li>$t$);
  perform pg_temp.trocar('cookies', 'content_es', $t$<li data-i18n="inst_tpl_html_600"><strong data-i18n="inst_tpl_599">jsDelivr CDN:</strong> Entrega de archivos JavaScript — sin recolección de datos personales identificables.</li>$t$, $t$<li><strong>Google Analytics y Google AdSense (solo con tu aceptación):</strong> <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">Cómo usa Google los datos</a></li>$t$);
  perform pg_temp.trocar('cookies', 'content', $t$<h2 data-i18n="inst_tpl_601">4. Como Gerenciar e Recusar Cookies</h2>$t$, $t$<h2 data-i18n="inst_tpl_601">4. Como Gerenciar e Recusar Cookies</h2>
    <p>Você pode mudar sua escolha a qualquer momento em "Preferências de cookies", no rodapé do site. Também é possível bloquear cookies no navegador:</p>$t$);
  perform pg_temp.trocar('cookies', 'content_es', $t$<h2 data-i18n="inst_tpl_601">4. Cómo Gestionar y Rechazar Cookies</h2>$t$, $t$<h2 data-i18n="inst_tpl_601">4. Cómo Gestionar y Rechazar Cookies</h2>
    <p>Puedes cambiar tu elección en cualquier momento en "Preferencias de cookies", al pie del sitio. También es posible bloquear cookies en el navegador:</p>$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$Julho de 2026 &nbsp;|&nbsp; Versão 2.0$t$, $t$Dezembro de 2026 &nbsp;|&nbsp; Versão 2.1$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$Julio de 2026 &nbsp;|&nbsp; Versión 2.0$t$, $t$Diciembre de 2026 &nbsp;|&nbsp; Versión 2.1$t$);
  perform pg_temp.trocar('cookies', 'content', $t$Julho de 2026 &nbsp;|&nbsp; Versão 2.0$t$, $t$Dezembro de 2026 &nbsp;|&nbsp; Versão 2.1$t$);
  perform pg_temp.trocar('cookies', 'content_es', $t$Julio de 2026 &nbsp;|&nbsp; Versión 2.0$t$, $t$Diciembre de 2026 &nbsp;|&nbsp; Versión 2.1$t$);
end $do$;
