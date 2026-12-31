-- Ajuda completa (planos, cobrança, cancelamento, 7 dias), prazo certo da devolução do Pix, cadastro como ele é
-- e espanhol com o mesmo tratamento do resto do site (rodada 14). Aplicar com a publicação. Reaplicável.
begin;
update public.institutional_pages set content = regexp_replace(content, '(<div class="faq-section">\s*<h2 data-i18n="inst_tpl_76">)', $t$<div class="faq-section" id="faq-planos">
  <h2>💳 Planos e Cobrança</h2>
  <details class="faq-item">
    <summary>Preciso pagar para anunciar?</summary>
    <div class="faq-answer">
      <p>Não. No plano <strong>Grátis</strong> você mantém até 3 anúncios no ar, com até 5 fotos cada. Os planos pagos permitem mais anúncios, mais fotos, vídeo e destaques. Compare em <a href="/planos">Planos</a>.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>Como funciona a cobrança do plano pago?</summary>
    <div class="faq-answer">
      <p>O pagamento é feito com <strong>cartão de crédito</strong> e se repete sozinho a cada mês ou a cada ano, conforme a sua escolha, até você cancelar. A data e o valor da próxima cobrança aparecem no painel, em <strong>Assinatura e Faturas</strong>.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>Como cancelo a assinatura?</summary>
    <div class="faq-answer">
      <p>No painel, abra <strong>Assinatura e Faturas</strong> e toque em <strong>"Cancelar Assinatura"</strong>. Não há multa. O plano continua funcionando até o fim do período já pago e depois não há novas cobranças.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>Assinei e me arrependi. Recebo o dinheiro de volta?</summary>
    <div class="faq-answer">
      <p>Sim, se for em até <strong>7 dias</strong> depois da compra. Use o botão de desistência em <strong>Assinatura e Faturas</strong>. Devolvemos o valor pago no mesmo cartão, e o prazo para aparecer na fatura depende do seu banco.</p>
    </div>
  </details>
</div>

$t$ || '\1')
 where id = 'ajuda' and content not like '%id="faq-planos"%';
update public.institutional_pages set content_es = regexp_replace(content_es, '(<div class="faq-section">\s*<h2 data-i18n="inst_tpl_76">)', $t$<div class="faq-section" id="faq-planos">
  <h2>💳 Planes y Cobros</h2>
  <details class="faq-item">
    <summary>¿Tengo que pagar para anunciar?</summary>
    <div class="faq-answer">
      <p>No. Con el plan <strong>Gratis</strong> mantienes hasta 3 anuncios publicados, con hasta 5 fotos cada uno. Los planes pagos permiten más anuncios, más fotos, video y destacados. Compáralos en <a href="/es/planos">Planes</a>.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>¿Cómo funciona el cobro del plan pago?</summary>
    <div class="faq-answer">
      <p>El pago se hace con <strong>tarjeta de crédito</strong> y se repite solo cada mes o cada año, según lo que elijas, hasta que canceles. La fecha y el valor del próximo cobro aparecen en el panel, en <strong>Suscripción y Facturas</strong>.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>¿Cómo cancelo la suscripción?</summary>
    <div class="faq-answer">
      <p>En el panel, abre <strong>Suscripción y Facturas</strong> y toca <strong>"Cancelar Suscripción"</strong>. No hay multa. El plan sigue funcionando hasta el final del período ya pagado y después no hay nuevos cobros.</p>
    </div>
  </details>
  <details class="faq-item">
    <summary>Me suscribí y me arrepentí. ¿Me devuelven el dinero?</summary>
    <div class="faq-answer">
      <p>Sí, si es dentro de los <strong>7 días</strong> después de la compra. Usa el botón de desistimiento en <strong>Suscripción y Facturas</strong>. Devolvemos el valor pagado en la misma tarjeta, y el plazo para verlo en el resumen depende de tu banco.</p>
    </div>
  </details>
</div>

$t$ || '\1')
 where id = 'ajuda' and content_es not like '%id="faq-planos"%';
update public.institutional_pages set content = replace(content, $t$Acione seu banco para tentativa de estorno (especialmente em Pix recentes — até 80 min);$t$, $t$Fale com o seu banco na hora e peça a devolução. No Pix, o pedido pelo MED pode ser feito em até 80 dias, mas quanto antes, maior a chance de o dinheiro ainda estar na conta;$t$) where id = 'ajuda';
update public.institutional_pages set content_es = replace(content_es, $t$Comunicate con tu banco para intentar la devolución (especialmente en Pix recientes — hasta 80 min);$t$, $t$Habla con tu banco de inmediato y pide la devolución. En Pix, el pedido por el MED se puede hacer hasta 80 días después, pero cuanto antes, más posibilidades de que el dinero siga en la cuenta;$t$) where id = 'ajuda';
update public.institutional_pages set content = replace(content, $t$Preencha nome, e-mail e senha. Se pedirmos a confirmação do e-mail, use o link que enviamos (verifique o spam).$t$, $t$Preencha seus dados e o e-mail. Você não cria a senha nessa hora: enviamos um link para o seu e-mail e a senha é criada por ele (verifique o spam).$t$) where id = 'ajuda';
update public.institutional_pages set content = replace(content, $t$Cada conta pode manter anúncios ativos conforme o plano.$t$, $t$No plano Grátis você mantém até 3 anúncios no ar; os planos pagos permitem mais.$t$) where id = 'ajuda';
update public.institutional_pages set content_es = replace(content_es, $t$Cada cuenta puede mantener anuncios activos según el plan.$t$, $t$Con el plan Gratis mantienes hasta 3 anuncios publicados; los planes pagos permiten más.$t$) where id = 'ajuda';
update public.institutional_pages set content = replace(content, $t$não oferece escrow, garantia de entrega, seguro de transação nem reembolso$t$, $t$não guarda o dinheiro da compra, não garante a entrega, não oferece seguro nem reembolso$t$) where id = 'ajuda';
update public.institutional_pages set content_es = replace(content_es, $t$no ofrece escrow, garantía de entrega, seguro de transacción ni reembolso$t$, $t$no guarda el dinero de la compra, no garantiza la entrega, no ofrece seguro ni reembolso$t$) where id = 'ajuda';
update public.institutional_pages set content_es = replace(content_es, $t$Completá nombre, correo electrónico y contraseña. Si te pedimos confirmar el correo, usá el enlace que te enviamos (revisá el spam).$t$, $t$Completa tus datos y el correo. No creas la contraseña en ese momento: te enviamos un enlace a tu correo y la creas con él (revisa el spam).$t$) where id = 'ajuda';
update public.institutional_pages set content = replace(content, $t$mailto:contato@tauzeclass.com.br" data-i18n="inst_tpl_87">contato@tauzeclass.com.br$t$, $t$mailto:seguranca@tauzeclass.com.br" data-i18n="inst_tpl_87">seguranca@tauzeclass.com.br$t$) where id = 'ajuda';
update public.institutional_pages set content_es = replace(content_es, $t$mailto:contato@tauzeclass.com.br" data-i18n="inst_tpl_87">contato@tauzeclass.com.br$t$, $t$mailto:seguranca@tauzeclass.com.br" data-i18n="inst_tpl_87">seguranca@tauzeclass.com.br$t$) where id = 'ajuda';
do $do$
declare p text[];
begin
  foreach p slice 1 in array array[['hacé','haz'],['tenés','tienes'],['elegí','elige'],['completá','completa'],['agregá','agrega'],['negociá','negocia'],['ingresá','ingresa'],['ubicá','ubica'],['pausá','pausa'],['eliminá','elimina'],['exigí','exige'],['preferí','prefiere'],['solicitá','solicita'],['desconfiá','desconfía'],['confirmá','confirma'],['buscá','busca'],['seguí','sigue'],['registrá','registra'],['bloqueá','bloquea'],['informá','informa'],['denunciá','denuncia'],['guardá','guarda'],['comunicate','comunícate'],['acudí','acude'],['consultá','consulta'],['enviá','envía'],['seleccioná','selecciona'],['usá','usa'],['revisá','revisa'],['indicá','indica'],['esperá','espera'],['abrí','abre'],['bajá','baja'],['tocá','toca'],['podés','puedes'],['escribí','escribe'],['miralo','míralo'],['contactá','contacta'],['necesitás','necesitas'],['hablá','habla'],['sincronizá','sincroniza'],['publicá','publica'],['gestioná','gestiona'],['mostrá','muestra'],['integrá','integra'],['autenticá','autentica'],['visitás','visitas'],['aceptás','aceptas'],['permitís','permites'],['escribís','escribes'],['mirá','mira'],['pedí','pide'],['sos','eres'],['Hacé','Haz'],['Tenés','Tienes'],['Elegí','Elige'],['Completá','Completa'],['Agregá','Agrega'],['Negociá','Negocia'],['Ingresá','Ingresa'],['Ubicá','Ubica'],['Pausá','Pausa'],['Eliminá','Elimina'],['Exigí','Exige'],['Preferí','Prefiere'],['Solicitá','Solicita'],['Desconfiá','Desconfía'],['Confirmá','Confirma'],['Buscá','Busca'],['Seguí','Sigue'],['Registrá','Registra'],['Bloqueá','Bloquea'],['Informá','Informa'],['Denunciá','Denuncia'],['Guardá','Guarda'],['Comunicate','Comunícate'],['Acudí','Acude'],['Consultá','Consulta'],['Enviá','Envía'],['Seleccioná','Selecciona'],['Usá','Usa'],['Revisá','Revisa'],['Indicá','Indica'],['Esperá','Espera'],['Abrí','Abre'],['Bajá','Baja'],['Tocá','Toca'],['Podés','Puedes'],['Escribí','Escribe'],['Miralo','Míralo'],['Contactá','Contacta'],['Necesitás','Necesitas'],['Hablá','Habla'],['Sincronizá','Sincroniza'],['Publicá','Publica'],['Gestioná','Gestiona'],['Mostrá','Muestra'],['Integrá','Integra'],['Autenticá','Autentica'],['Visitás','Visitas'],['Aceptás','Aceptas'],['Permitís','Permites'],['Escribís','Escribes'],['Mirá','Mira'],['Pedí','Pide'],['Sos','Eres'],['de vos','de ti']] loop
    update public.institutional_pages set content_es = regexp_replace(content_es, '\m' || p[1] || '\M', p[2], 'g')
     where content_es ~ ('\m' || p[1] || '\M');
  end loop;
end $do$;
commit;
