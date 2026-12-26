-- Textos institucionais (2026-12-26): o Tauze Class e um site de classificados e
-- nao responde pelos anuncios de terceiros. Termos 3.0 (planos, desistencia em 7
-- dias, maioridade, leiloes e lances) e correcao de prazos e leis em Privacidade,
-- Ajuda, Contato, Denuncia, Imprensa e Sobre.
-- Troca so os trechos esperados: texto editado no admin gera aviso e nao muda.
-- Os Termos novos valem 10 dias depois para quem ja tinha conta (promessa da v2.0).
create or replace function pg_temp.trocar(p_id text, p_coluna text, p_de text, p_para text) returns void
language plpgsql as $f$
declare n integer;
begin
  execute format('update public.institutional_pages set %1$I = replace(%1$I, $1, $2), updated_at = now() where id = $3 and position($1 in %1$I) > 0', p_coluna)
    using p_de, p_para, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise warning 'trecho nao encontrado em % (%): %', p_id, p_coluna, left(p_de, 60); end if;
end $f$;

do $do$
begin
  perform pg_temp.trocar('privacidade', 'content', $t$Prazo de resposta: até 15 dias úteis (Art. 18, LGPD).$t$, $t$Prazo de resposta: até 15 dias (LGPD).$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$Plazo de respuesta: hasta 15 días hábiles (Art. 18, LGPD).$t$, $t$Plazo de respuesta: hasta 15 días (LGPD).$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$<p data-i18n="inst_tpl_html_336">O Tauze Class é um <strong data-i18n="inst_tpl_334">intermediário tecnológico neutro</strong>. Os dados pessoais inseridos pelos usuários nos anúncios (nome, telefone, localização) são de <strong data-i18n="inst_tpl_335">responsabilidade exclusiva do anunciante</strong>, que declara, ao publicar, que possui o direito de divulgar tais dados e que eles lhe pertencem ou foram disponibilizados com autorização expressa do titular.</p>$t$, $t$<p>O Tauze Class é um site de classificados. Os dados publicados no anúncio (nome, telefone, localização) são informados pelo anunciante, que <strong>responde por eles</strong> e declara que pode divulgá-los.</p>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<p data-i18n="inst_tpl_html_336">Tauze Class es un <strong data-i18n="inst_tpl_334">intermediario tecnológico neutral</strong>. Los datos personales incluidos por los usuarios en los anuncios (nombre, teléfono, ubicación) son de <strong data-i18n="inst_tpl_335">responsabilidad exclusiva del anunciante</strong>, quien declara, al publicar, que posee el derecho de divulgar tales datos y que estos le pertenecen o fueron puestos a su disposición con autorización expresa del titular.</p>$t$, $t$<p>Tauze Class es un sitio de clasificados. Los datos publicados en el anuncio (nombre, teléfono, ubicación) los informa el anunciante, que <strong>responde por ellos</strong> y declara que puede divulgarlos.</p>$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$nos termos dos Arts. 13 e 15 do Marco Civil da Internet$t$, $t$nos termos do Marco Civil da Internet$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$en los términos de los Arts. 13 y 15 del Marco Civil de Internet$t$, $t$en los términos del Marco Civil de Internet$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$<li data-i18n="inst_tpl_html_378"><strong data-i18n="inst_tpl_376">Dados de conta:</strong> Retidos enquanto ativa; excluídos ou anonimizados em até <strong data-i18n="inst_tpl_377">90 dias</strong> após encerramento.</li>$t$, $t$<li><strong>Dados de conta:</strong> Guardados enquanto a conta estiver ativa. Depois do pedido de exclusão, são excluídos ou anonimizados em até <strong>90 dias</strong>, salvo os que a lei manda guardar.</li>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<li data-i18n="inst_tpl_html_378"><strong data-i18n="inst_tpl_376">Datos de la cuenta:</strong> Conservados mientras esté activa; eliminados o anonimizados en hasta <strong data-i18n="inst_tpl_377">90 días</strong> tras su cierre.</li>$t$, $t$<li><strong>Datos de la cuenta:</strong> Se conservan mientras la cuenta esté activa. Después del pedido de eliminación, se eliminan o anonimizan en hasta <strong>90 días</strong>, salvo los que la ley manda conservar.</li>$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$<li data-i18n="inst_tpl_html_384"><strong data-i18n="inst_tpl_382">Registros de conexão:</strong> <strong data-i18n="inst_tpl_383">1 ano</strong> (Art. 13, Marco Civil).</li>$t$, $t$$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$<li data-i18n="inst_tpl_html_384"><strong data-i18n="inst_tpl_382">Registros de conexión:</strong> <strong data-i18n="inst_tpl_383">1 año</strong> (Art. 13, Marco Civil).</li>$t$, $t$$t$);
  perform pg_temp.trocar('privacidade', 'content', $t$data-i18n="inst_tpl_390">15 dias úteis</strong>$t$, $t$data-i18n="inst_tpl_390">15 dias</strong>$t$);
  perform pg_temp.trocar('privacidade', 'content_es', $t$data-i18n="inst_tpl_390">15 días hábiles</strong>$t$, $t$data-i18n="inst_tpl_390">15 días</strong>$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$agrotóxicos proibidos ou sem registro no MAPA; medicamentos veterinários sujeitos a receituário sem comprovação.$t$, $t$agrotóxicos, medicamentos veterinários e vacinas proibidos, falsificados ou sem registro. Quem anuncia esses produtos deve estar autorizado a vendê-los e exigir a receita quando a lei pedir.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$agroquímicos prohibidos o sin registro ante el MAPA; medicamentos veterinarios sujetos a receta sin comprobación.$t$, $t$agroquímicos, medicamentos veterinarios y vacunas prohibidos, falsificados o sin registro. Quien anuncia estos productos debe estar autorizado a venderlos y exigir la receta cuando la ley lo pida.$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$Conforme a LGPD (Art. 18), seus dados serão anonimizados ou excluídos em até <strong data-i18n="inst_tpl_92">90 dias</strong>, salvo obrigação legal de retenção.$t$, $t$Respondemos em até <strong>15 dias</strong>. Confirmado o pedido, seus dados são excluídos ou anonimizados em até <strong>90 dias</strong>, salvo os que a lei manda guardar.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$Conforme a la LGPD (Art. 18), tus datos serán anonimizados o eliminados en hasta <strong data-i18n="inst_tpl_92">90 días</strong>, salvo obligación legal de retención.$t$, $t$Respondemos en hasta <strong>15 días</strong>. Confirmado el pedido, tus datos se eliminan o anonimizan en hasta <strong>90 días</strong>, salvo los que la ley manda conservar.$t$);
  perform pg_temp.trocar('ajuda', 'content', $t$Prazo: até 15 dias úteis.$t$, $t$Respondemos em até 15 dias; a exclusão termina em até 90 dias.$t$);
  perform pg_temp.trocar('ajuda', 'content_es', $t$Plazo: hasta 15 días hábiles.$t$, $t$Respondemos en hasta 15 días; la eliminación termina en hasta 90 días.$t$);
  perform pg_temp.trocar('contato', 'content', $t$Resposta em até 15 dias úteis$t$, $t$Resposta em até 15 dias$t$);
  perform pg_temp.trocar('contato', 'content_es', $t$Respuesta en hasta 15 días hábiles$t$, $t$Respuesta en hasta 15 días$t$);
  perform pg_temp.trocar('denuncia', 'content', $t$<p data-i18n="inst_tpl_html_501">O canal de denúncias do Tauze Class é um <strong data-i18n="inst_tpl_497">mecanismo interno de moderação voluntária</strong>, sem caráter judicial ou policial. O Tauze Class atua como <strong data-i18n="inst_tpl_498">intermediário tecnológico de boa-fé</strong>, nos termos do <strong data-i18n="inst_tpl_499">Art. 19 da Lei nº 12.965/2014 (Marco Civil da Internet)</strong>, sendo responsável pela remoção de conteúdo de terceiros <strong data-i18n="inst_tpl_500">apenas após ordem judicial específica e fundamentada</strong>, salvo violação flagrante e evidente das Diretrizes.</p>$t$, $t$<p>O Tauze Class é um site de classificados e <strong>não é autor dos anúncios</strong>. A responsabilidade pelo anúncio é de quem o publicou. Este canal é uma moderação interna, sem caráter judicial ou policial: analisamos as denúncias e retiramos o que contraria nossas regras ou a lei.</p>$t$);
  perform pg_temp.trocar('denuncia', 'content_es', $t$<p data-i18n="inst_tpl_html_501">El canal de denuncias de Tauze Class es un <strong data-i18n="inst_tpl_497">mecanismo interno de moderación voluntaria</strong>, sin carácter judicial ni policial. Tauze Class actúa como <strong data-i18n="inst_tpl_498">intermediario tecnológico de buena fe</strong>, en los términos del <strong data-i18n="inst_tpl_499">Art. 19 de la Ley n.º 12.965/2014 (Marco Civil de Internet)</strong>, siendo responsable de la remoción de contenido de terceros <strong data-i18n="inst_tpl_500">solo después de una orden judicial específica y fundamentada</strong>, salvo violación flagrante y evidente de las Directrices.</p>$t$, $t$<p>Tauze Class es un sitio de clasificados y <strong>no es autor de los anuncios</strong>. La responsabilidad por el anuncio es de quien lo publicó. Este canal es una moderación interna, sin carácter judicial ni policial: analizamos las denuncias y retiramos lo que va contra nuestras reglas o la ley.</p>$t$);
  perform pg_temp.trocar('denuncia', 'content', $t$(Lei nº 7.802/1989)$t$, $t$(Lei nº 14.785/2023)$t$);
  perform pg_temp.trocar('denuncia', 'content_es', $t$(Ley n.º 7.802/1989)$t$, $t$(Ley n.º 14.785/2023)$t$);
  perform pg_temp.trocar('denuncia', 'content', $t$o Tauze Class preserva registros de acesso por <strong data-i18n="inst_tpl_552">6 meses</strong> (Art. 15) e de conexão por <strong data-i18n="inst_tpl_553">1 ano</strong> (Art. 13), além de$t$, $t$o Tauze Class preserva os registros de acesso pelo prazo previsto em lei, além de$t$);
  perform pg_temp.trocar('denuncia', 'content_es', $t$Tauze Class preserva los registros de acceso durante <strong data-i18n="inst_tpl_552">6 meses</strong> (Art. 15) y los de conexión durante <strong data-i18n="inst_tpl_553">1 año</strong> (Art. 13), además de$t$, $t$Tauze Class preserva los registros de acceso por el plazo previsto en la ley, además de$t$);
  perform pg_temp.trocar('imprensa', 'content', $t$a plataforma é intermediário tecnológico neutro, nos termos do Art. 19 do Marco Civil da Internet (Lei nº 12.965/2014);$t$, $t$o Tauze Class é um site de classificados e não participa das negociações;$t$);
  perform pg_temp.trocar('imprensa', 'content_es', $t$la plataforma es un intermediario tecnológico neutral, en los términos del Art. 19 del Marco Civil de Internet (Ley n.º 12.965/2014);$t$, $t$Tauze Class es un sitio de clasificados y no participa en las negociaciones;$t$);
  perform pg_temp.trocar('sobre', 'content', $t$mural de classificados neutro. Não interferimos nas negociações$t$, $t$mural de classificados. Não participamos das negociações$t$);
  perform pg_temp.trocar('sobre', 'content_es', $t$mural de clasificados neutral. No interferimos en las negociaciones$t$, $t$mural de clasificados. No participamos en las negociaciones$t$);
  perform pg_temp.trocar('sobre', 'content', $t$partes envolvidas, nos termos do Art. 19 da Lei nº 12.965/2014 (Marco Civil da Internet).$t$, $t$partes envolvidas, e cada anúncio é de responsabilidade de quem o publica.$t$);
  perform pg_temp.trocar('sobre', 'content_es', $t$partes involucradas, en los términos del Art. 19 de la Ley n.º 12.965/2014 (Marco Civil de Internet).$t$, $t$partes involucradas, y cada anuncio es responsabilidad de quien lo publica.$t$);
  perform pg_temp.trocar('sobre', 'content_es', $t$>El Tauze Class no es</strong>$t$, $t$>Tauze Class no es</strong>$t$);
end $do$;

do $do$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  n integer;
begin
  update public.institutional_pages
     set content = replace(replace($t$<p style="background:rgba(234,179,8,.07);border-left:4px solid #ca8a04;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#713f12;font-size:.9375rem;margin-bottom:2rem"><strong>Versão 3.0</strong>, publicada em DATA_PUB. Para quem já tinha conta, vale a partir de DATA_VALE.<br><strong>Resumo:</strong> o Tauze Class é um site de classificados. Cada anúncio é de responsabilidade de quem o publica, e a negociação é feita diretamente entre comprador e vendedor.</p>
<h2>1. Quem somos</h2>
<p>O Tauze Class é um site de classificados do agronegócio. Contato: <a href="mailto:contato@tauzeclass.com.br">contato@tauzeclass.com.br</a>. Ao criar conta, anunciar, dar lances ou contratar um plano, você concorda com estes Termos.</p>
<h2>2. O que fazemos e o que não fazemos</h2>
<p>Publicamos anúncios feitos por terceiros e oferecemos planos pagos a quem anuncia. A negociação, o pagamento, a entrega e os documentos são combinados diretamente entre comprador e vendedor, fora do site.</p>
<p>O Tauze Class não é vendedor, comprador, corretor, leiloeiro, transportador, representante nem fiador de nenhuma das partes. Não recebemos o valor das vendas, não cobramos comissão sobre elas e não oferecemos garantia, seguro, custódia de valores ou entrega.</p>
<h2>3. Responsabilidade pelos anúncios</h2>
<p>O anunciante é o único responsável pelo anúncio: textos, fotos, preço, origem, qualidade, estado sanitário, documentos e legalidade do que oferece.</p>
<p>Nos limites da lei, o Tauze Class não responde por:</p>
<ul><li>conteúdo, veracidade ou legalidade dos anúncios de terceiros;</li><li>existência, qualidade, procedência, entrega ou defeito do que foi anunciado;</li><li>falta de pagamento, desistência, golpe, fraude ou qualquer descumprimento entre usuários;</li><li>prejuízos decorrentes de negociação feita entre usuários.</li></ul>
<h2>4. Análise dos anúncios e selo de verificado</h2>
<p>Analisamos os anúncios antes da publicação para barrar o que contraria estas regras. A análise se baseia no que o anunciante informa. Ela não é vistoria, não confirma que o produto existe e não representa garantia nem recomendação do Tauze Class.</p>
<p>O selo de verificado indica apenas que conferimos a identidade do anunciante na data da verificação. Ele não garante a conduta do anunciante, o produto ou o negócio.</p>
<h2>5. Cuidados de quem compra</h2>
<p>Antes de pagar, veja o animal ou produto pessoalmente, confirme a identidade do vendedor e peça os documentos, como nota fiscal e, para animais, a GTA. Desconfie de preço muito baixo e de pedido de pagamento antecipado. Em caso de golpe, registre boletim de ocorrência e denuncie o anúncio.</p>
<h2>6. Quem pode usar</h2>
<p>Para criar conta e anunciar é preciso ter 18 anos ou mais e capacidade para contratar, ou representar legalmente a empresa anunciante. Os dados do cadastro devem ser verdadeiros. Cada pessoa cuida da própria senha.</p>
<h2>7. O que não pode ser anunciado</h2>
<ul><li>agrotóxicos e defensivos proibidos, falsificados ou sem registro no MAPA (Lei nº 14.785/2023);</li><li>medicamentos veterinários e vacinas proibidos, falsificados ou sem registro;</li><li>animais silvestres sem autorização do órgão ambiental;</li><li>animais doentes ou sem condições sanitárias de venda;</li><li>itens roubados, falsificados, contrabandeados ou sem origem comprovada;</li><li>armas, munições, explosivos e drogas;</li><li>conteúdo ofensivo, discriminatório ou que use imagens e marcas de terceiros sem autorização;</li><li>qualquer item cuja venda seja proibida por lei.</li></ul>
<p>Quem anuncia defensivos, medicamentos ou vacinas declara que o produto tem registro e que está autorizado a vendê-lo, e deve exigir a receita ou autorização quando a lei pedir. Essa responsabilidade é só do anunciante.</p>
<h2>8. Retirada de anúncios, suspensão e recurso</h2>
<p>Podemos recusar, pausar ou retirar anúncios e suspender contas que contrariem estas regras ou a lei. O usuário pode pedir revisão em até 5 dias úteis pelo e-mail <a href="mailto:seguranca@tauzeclass.com.br">seguranca@tauzeclass.com.br</a>.</p>
<p>Qualquer pessoa pode denunciar um anúncio pelo botão "Denunciar". Analisamos as denúncias e retiramos o conteúdo irregular conforme estas regras, a legislação e as decisões judiciais em vigor.</p>
<h2>9. Planos pagos</h2>
<p>Os planos dão direito a mais anúncios e recursos de divulgação. Não garantem visitas, contatos nem vendas. Preço, limites e recursos aparecem na página Planos antes da contratação.</p>
<ul><li><strong>Cobrança:</strong> no cartão de crédito, com renovação automática no fim de cada período, mensal ou anual.</li><li><strong>Promoção:</strong> quem contrata com desconto no primeiro período recebe um e-mail antes da primeira cobrança com o preço normal: 7 dias antes no plano mensal e 30 dias antes no anual.</li><li><strong>Cancelamento:</strong> a qualquer momento, no painel, aba Assinatura, sem multa. O plano continua até o fim do período já pago.</li><li><strong>Desistência em 7 dias:</strong> quem contratou pela internet pode desistir em até 7 dias da contratação e receber de volta o valor pago. Basta pedir pelo e-mail contato@tauzeclass.com.br.</li><li><strong>Fim do plano:</strong> a conta volta ao limite do plano Grátis. Os anúncios acima do limite são pausados depois de 7 dias.</li></ul>
<h2>10. Leilões e lances</h2>
<p>Os leilões exibidos no site são organizados e conduzidos por terceiros: a leiloeira ou o organizador do evento. O Tauze Class divulga o leilão e registra os lances feitos pelo site. Não é leiloeiro e, nos limites da lei, não responde pelos lotes, pelo resultado, pelo pagamento, pela entrega nem pelos documentos.</p>
<ul><li>Para dar lances é preciso ter conta e e-mail confirmado.</li><li>O lance é um compromisso de compra pelo valor confirmado. Confira o lote, os documentos e as regras do leilão antes.</li><li>O maior lance registrado no site não garante a compra do lote. O resultado depende da confirmação da leiloeira, que pode receber lances por outros meios.</li><li>Pagamento, comissão da leiloeira, transporte e entrega são tratados com a leiloeira ou o vendedor.</li><li>Falhas de conexão podem impedir ou atrasar um lance.</li></ul>
<h2>11. Conteúdo enviado e marca</h2>
<p>O anunciante autoriza o Tauze Class a exibir textos, fotos e vídeos do anúncio no site e em sua divulgação enquanto o anúncio estiver ativo. A marca, o design e o código do site pertencem ao Tauze Class.</p>
<h2>12. Ressarcimento</h2>
<p>Se o Tauze Class for cobrado, multado ou condenado por causa de anúncio, lance ou conduta de um usuário, poderá exigir dele o ressarcimento dos valores pagos, incluindo despesas com advogado. Essa obrigação continua depois do encerramento da conta.</p>
<h2>13. Funcionamento do site e limite de responsabilidade</h2>
<p>Trabalhamos para manter o site no ar, mas pode haver interrupções para manutenção ou por falhas de terceiros. Isso não afasta os direitos do assinante sobre o plano que pagou.</p>
<p>Nos limites da lei, a responsabilidade do Tauze Class perante um usuário não passa do valor que ele pagou ao site nos 12 meses anteriores ao fato.</p>
<h2>14. Mudanças nestes Termos</h2>
<p>Avisamos mudanças importantes com pelo menos 10 dias de antecedência, por e-mail ou aviso no site.</p>
<h2>15. Lei e foro</h2>
<p>Aplica-se a lei brasileira. Fica eleito o foro de Belo Horizonte, MG, respeitado o direito do consumidor de usar o foro do seu domicílio.</p>$t$, 'DATA_PUB', to_char(v_hoje, 'DD/MM/YYYY')), 'DATA_VALE', to_char(v_hoje + 10, 'DD/MM/YYYY')),
         content_es = replace(replace($t$<p style="background:rgba(234,179,8,.07);border-left:4px solid #ca8a04;padding:1rem 1.25rem;border-radius:0 8px 8px 0;color:#713f12;font-size:.9375rem;margin-bottom:2rem"><strong>Versión 3.0</strong>, publicada el DATA_PUB. Para quienes ya tenían cuenta, rige a partir del DATA_VALE.<br><strong>Resumen:</strong> Tauze Class es un sitio de clasificados. Cada anuncio es responsabilidad de quien lo publica, y la negociación se hace directamente entre comprador y vendedor.</p>
<h2>1. Quiénes somos</h2>
<p>Tauze Class es un sitio de clasificados del agro. Contacto: <a href="mailto:contato@tauzeclass.com.br">contato@tauzeclass.com.br</a>. Al crear una cuenta, anunciar, pujar o contratar un plan, aceptás estos Términos.</p>
<h2>2. Qué hacemos y qué no hacemos</h2>
<p>Publicamos anuncios hechos por terceros y ofrecemos planes pagos a quienes anuncian. La negociación, el pago, la entrega y los documentos se acuerdan directamente entre comprador y vendedor, fuera del sitio.</p>
<p>Tauze Class no es vendedor, comprador, corredor, rematador, transportista, representante ni fiador de ninguna de las partes. No recibimos el valor de las ventas, no cobramos comisión sobre ellas y no ofrecemos garantía, seguro, custodia de valores ni entrega.</p>
<h2>3. Responsabilidad por los anuncios</h2>
<p>El anunciante es el único responsable del anuncio: textos, fotos, precio, origen, calidad, estado sanitario, documentos y legalidad de lo que ofrece.</p>
<p>Dentro de los límites de la ley, Tauze Class no responde por:</p>
<ul><li>el contenido, la veracidad o la legalidad de los anuncios de terceros;</li><li>la existencia, calidad, procedencia, entrega o defectos de lo anunciado;</li><li>la falta de pago, el desistimiento, la estafa, el fraude o cualquier incumplimiento entre usuarios;</li><li>los perjuicios derivados de negociaciones entre usuarios.</li></ul>
<h2>4. Revisión de los anuncios e insignia de verificado</h2>
<p>Revisamos los anuncios antes de publicarlos para frenar lo que va contra estas reglas. La revisión se basa en lo que informa el anunciante. No es una inspección, no confirma que el producto exista y no representa garantía ni recomendación de Tauze Class.</p>
<p>La insignia de verificado indica solamente que comprobamos la identidad del anunciante en la fecha de la verificación. No garantiza la conducta del anunciante, el producto ni el negocio.</p>
<h2>5. Cuidados de quien compra</h2>
<p>Antes de pagar, mirá el animal o producto en persona, confirmá la identidad del vendedor y pedí los documentos, como la factura y, para animales, la guía de tránsito. Desconfiá de precios muy bajos y de pedidos de pago por adelantado. En caso de estafa, hacé la denuncia policial y denunciá el anuncio.</p>
<h2>6. Quién puede usar el sitio</h2>
<p>Para crear una cuenta y anunciar hay que tener 18 años o más y capacidad para contratar, o representar legalmente a la empresa anunciante. Los datos del registro deben ser verdaderos. Cada persona cuida su propia contraseña.</p>
<h2>7. Qué no se puede anunciar</h2>
<ul><li>agroquímicos prohibidos, falsificados o sin registro ante el MAPA (Ley n.º 14.785/2023 de Brasil);</li><li>medicamentos veterinarios y vacunas prohibidos, falsificados o sin registro;</li><li>animales silvestres sin autorización del organismo ambiental;</li><li>animales enfermos o sin condiciones sanitarias de venta;</li><li>artículos robados, falsificados, de contrabando o sin origen comprobado;</li><li>armas, municiones, explosivos y drogas;</li><li>contenido ofensivo, discriminatorio o que use imágenes y marcas de terceros sin autorización;</li><li>cualquier artículo cuya venta esté prohibida por ley.</li></ul>
<p>Quien anuncia agroquímicos, medicamentos o vacunas declara que el producto tiene registro y que está autorizado a venderlo, y debe exigir la receta o autorización cuando la ley lo pida. Esa responsabilidad es solo del anunciante.</p>
<h2>8. Retiro de anuncios, suspensión y recurso</h2>
<p>Podemos rechazar, pausar o retirar anuncios y suspender cuentas que vayan contra estas reglas o la ley. El usuario puede pedir una revisión dentro de los 5 días hábiles al correo <a href="mailto:seguranca@tauzeclass.com.br">seguranca@tauzeclass.com.br</a>.</p>
<p>Cualquier persona puede denunciar un anuncio con el botón "Denunciar". Analizamos las denuncias y retiramos el contenido irregular según estas reglas, la legislación y las decisiones judiciales vigentes.</p>
<h2>9. Planes pagos</h2>
<p>Los planes dan derecho a más anuncios y recursos de difusión. No garantizan visitas, contactos ni ventas. El precio, los límites y los recursos aparecen en la página Planes antes de contratar.</p>
<ul><li><strong>Cobro:</strong> con tarjeta de crédito, con renovación automática al final de cada período, mensual o anual.</li><li><strong>Promoción:</strong> quien contrata con descuento en el primer período recibe un correo antes del primer cobro con el precio normal: 7 días antes en el plan mensual y 30 días antes en el anual.</li><li><strong>Cancelación:</strong> en cualquier momento, en el panel, pestaña Suscripción, sin multa. El plan sigue hasta el final del período ya pagado.</li><li><strong>Arrepentimiento en 7 días:</strong> quien contrató por internet puede desistir dentro de los 7 días de la contratación y recibir de vuelta lo pagado. Alcanza con pedirlo a contato@tauzeclass.com.br.</li><li><strong>Fin del plan:</strong> la cuenta vuelve al límite del plan Gratis. Los anuncios por encima del límite se pausan después de 7 días.</li></ul>
<h2>10. Remates y pujas</h2>
<p>Los remates que se muestran en el sitio son organizados y conducidos por terceros: la casa de remates o el organizador del evento. Tauze Class publica el remate y registra las pujas hechas en el sitio. No es rematador y, dentro de los límites de la ley, no responde por los lotes, el resultado, el pago, la entrega ni los documentos.</p>
<ul><li>Para pujar hay que tener cuenta y correo confirmado.</li><li>La puja es un compromiso de compra por el valor confirmado. Revisá antes el lote, los documentos y las reglas del remate.</li><li>La puja más alta registrada en el sitio no garantiza la compra del lote. El resultado depende de la confirmación de la casa de remates, que puede recibir pujas por otros medios.</li><li>El pago, la comisión de la casa de remates, el transporte y la entrega se tratan con la casa de remates o el vendedor.</li><li>Las fallas de conexión pueden impedir o demorar una puja.</li></ul>
<h2>11. Contenido enviado y marca</h2>
<p>El anunciante autoriza a Tauze Class a mostrar textos, fotos y videos del anuncio en el sitio y en su difusión mientras el anuncio esté activo. La marca, el diseño y el código del sitio pertenecen a Tauze Class.</p>
<h2>12. Resarcimiento</h2>
<p>Si Tauze Class recibe un reclamo, una multa o una condena por un anuncio, una puja o la conducta de un usuario, podrá exigirle el resarcimiento de lo pagado, incluidos los gastos de abogado. Esta obligación continúa después del cierre de la cuenta.</p>
<h2>13. Funcionamiento del sitio y límite de responsabilidad</h2>
<p>Trabajamos para mantener el sitio en línea, pero puede haber interrupciones por mantenimiento o por fallas de terceros. Esto no quita los derechos del suscriptor sobre el plan que pagó.</p>
<p>Dentro de los límites de la ley, la responsabilidad de Tauze Class ante un usuario no supera lo que ese usuario pagó al sitio en los 12 meses anteriores al hecho.</p>
<h2>14. Cambios en estos Términos</h2>
<p>Avisamos los cambios importantes con al menos 10 días de anticipación, por correo o con un aviso en el sitio.</p>
<h2>15. Ley y jurisdicción</h2>
<p>Se aplica la ley brasileña. Se elige la jurisdicción de Belo Horizonte, MG, Brasil, respetando el derecho del consumidor a usar la de su domicilio.</p>$t$, 'DATA_PUB', to_char(v_hoje, 'DD/MM/YYYY')), 'DATA_VALE', to_char(v_hoje + 10, 'DD/MM/YYYY')),
         updated_at = now()
   where id = 'termos' and content like '%Versão 2.0%' and content_es like '%Versión 2.0%';
  get diagnostics n = row_count;
  if n = 0 then raise warning 'Termos: a versao 2.0 nao foi encontrada, nada mudou'; end if;
end $do$;
