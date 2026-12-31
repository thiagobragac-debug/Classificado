-- Textos de Sobre, Ajuda, Cookies e Privacidade iguais ao que o site faz (rodada 13). Aplicar junto com a
-- publicação do código. Cada troca só age se o trecho antigo existir. Reaplicável.
begin;

update public.institutional_pages set subtitle = replace(subtitle, $t$A maior vitrine digital do agronegócio no Mercosul.$t$, $t$Classificados do agronegócio no Brasil e nos países vizinhos.$t$) where id = 'sobre';

update public.institutional_pages set subtitle_es = replace(subtitle_es, $t$La mayor vitrina digital del agronegocio en el Mercosur.$t$, $t$Clasificados del agronegocio en Brasil y los países vecinos.$t$) where id = 'sobre';

update public.institutional_pages set content = replace(content, $t$ Anúncios expirados podem ser renovados diretamente no painel do usuário.$t$, $t$ O anúncio não tem prazo de validade: fica no ar até você pausar ou excluir, enquanto couber no limite do seu plano.$t$) where id = 'ajuda';

update public.institutional_pages set content_es = replace(content_es, $t$ Los anuncios vencidos pueden renovarse directamente en el panel del usuario.$t$, $t$ El anuncio no tiene fecha de vencimiento: sigue publicado hasta que lo pauses o lo elimines, mientras quepa en el límite de tu plan.$t$) where id = 'ajuda';

update public.institutional_pages set content = replace(content, $t$anúncio expirado (renove no painel);$t$, $t$anúncio pausado (veja em Meus Anúncios, no painel);$t$) where id = 'ajuda';

update public.institutional_pages set content_es = replace(content_es, $t$anuncio vencido (renoválo en el panel);$t$, $t$anuncio pausado (miralo en Mis Anuncios, en el panel);$t$) where id = 'ajuda';

update public.institutional_pages set content = replace(content, $t$Envie solicitação para <a href="mailto:privacidade@tauzeclass.com.br" data-i18n="inst_tpl_90">privacidade@tauzeclass.com.br</a> com o assunto <em data-i18n="inst_tpl_91">"Exclusão de Conta"</em>. Respondemos em até <strong>15 dias</strong>. Confirmado o pedido, seus dados são excluídos ou anonimizados em até <strong>90 dias</strong>, salvo os que a lei manda guardar.$t$, $t$No painel, abra <strong>Meu Perfil</strong>, vá até o fim da página e toque em <strong>"Quero excluir minha conta"</strong>. Seus anúncios, fotos e dados são apagados, e guardamos só o que a lei exige. Se não conseguir entrar na conta, escreva para <a href="mailto:privacidade@tauzeclass.com.br">privacidade@tauzeclass.com.br</a>: respondemos em até <strong>15 dias</strong>.$t$) where id = 'ajuda';

update public.institutional_pages set content_es = replace(content_es, $t$Enviá tu solicitud a <a href="mailto:privacidade@tauzeclass.com.br" data-i18n="inst_tpl_90">privacidade@tauzeclass.com.br</a> con el asunto <em data-i18n="inst_tpl_91">"Exclusión de Cuenta"</em>. Respondemos en hasta <strong>15 días</strong>. Confirmado el pedido, tus datos se eliminan o anonimizan en hasta <strong>90 días</strong>, salvo los que la ley manda conservar.$t$, $t$En el panel, abrí <strong>Mi Perfil</strong>, bajá hasta el final de la página y tocá <strong>"Quiero eliminar mi cuenta"</strong>. Tus anuncios, fotos y datos se borran, y guardamos solo lo que exige la ley. Si no podés entrar a la cuenta, escribí a <a href="mailto:privacidade@tauzeclass.com.br">privacidade@tauzeclass.com.br</a>: respondemos en hasta <strong>15 días</strong>.$t$) where id = 'ajuda';

update public.institutional_pages set content = replace(content, $t$a qualquer momento. Envie para <a href="mailto:privacidade@tauzeclass.com.br" data-i18n="inst_tpl_111">privacidade@tauzeclass.com.br</a>. Respondemos em até 15 dias; a exclusão termina em até 90 dias.$t$, $t$a qualquer momento. Para excluir a conta e os dados, use a opção no fim da página <strong>Meu Perfil</strong>, no painel. Para os outros pedidos, escreva para <a href="mailto:privacidade@tauzeclass.com.br">privacidade@tauzeclass.com.br</a>. Respondemos em até 15 dias.$t$) where id = 'ajuda';

update public.institutional_pages set content_es = replace(content_es, $t$en cualquier momento. Enviá tu solicitud a <a href="mailto:privacidade@tauzeclass.com.br" data-i18n="inst_tpl_111">privacidade@tauzeclass.com.br</a>. Respondemos en hasta 15 días; la eliminación termina en hasta 90 días.$t$, $t$en cualquier momento. Para eliminar la cuenta y los datos, usá la opción al final de la página <strong>Mi Perfil</strong>, en el panel. Para los demás pedidos, escribí a <a href="mailto:privacidade@tauzeclass.com.br">privacidade@tauzeclass.com.br</a>. Respondemos en hasta 15 días.$t$) where id = 'ajuda';

update public.institutional_pages set content = replace(content, $t$Expira ao fechar o navegador ou após inatividade prolongada.$t$, $t$Continua no aparelho depois de fechar o navegador. Em aparelho de outra pessoa, use "Sair".$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$Vence al cerrar el navegador o tras inactividad prolongada.$t$, $t$Sigue en el dispositivo después de cerrar el navegador. En un dispositivo ajeno, usá "Salir".$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_579"><strong data-i18n="inst_tpl_578">Token CSRF:</strong> Protege contra ataques de Cross-Site Request Forgery.</li>$t$, $t$<li><strong>Escolha de cookies:</strong> Lembra o que você respondeu no aviso, por 6 meses.</li>
      <li><strong>Guardados só no seu aparelho:</strong> rascunho do anúncio, anúncios vistos recentemente e, para quem não entrou na conta, favoritos.</li>
      <li><strong>Região desta visita:</strong> Mostra anúncios perto de você. Sem o seu aceite, some quando você fecha a aba.</li>$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_579"><strong data-i18n="inst_tpl_578">Token CSRF:</strong> Protege contra ataques de Cross-Site Request Forgery.</li>$t$, $t$<li><strong>Elección de cookies:</strong> Recuerda lo que respondiste en el aviso, por 6 meses.</li>
      <li><strong>Guardados solo en tu dispositivo:</strong> borrador del anuncio, anuncios vistos recientemente y, para quien no entró a la cuenta, favoritos.</li>
      <li><strong>Región de esta visita:</strong> Muestra anuncios cerca de vos. Sin tu aceptación, se borra al cerrar la pestaña.</li>$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_587"><strong data-i18n="inst_tpl_586">Fluxo de publicação:</strong> Para detectar e corrigir dificuldades no processo de criação de anúncios.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_587"><strong data-i18n="inst_tpl_586">Flujo de publicación:</strong> Para detectar y corregir dificultades en el proceso de creación de anuncios.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_591"><strong data-i18n="inst_tpl_590">Filtros de busca:</strong> Lembra sua última pesquisa, categoria e localização.</li>$t$, $t$<li><strong>Sua região:</strong> Lembra cidade, estado e país para a próxima visita já mostrar anúncios perto de você.</li>$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_593"><strong data-i18n="inst_tpl_592">Modo de visualização:</strong> Grade ou lista na página de anúncios.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_591"><strong data-i18n="inst_tpl_590">Filtros de búsqueda:</strong> Recuerda tu última búsqueda, categoría y ubicación.</li>$t$, $t$<li><strong>Tu región:</strong> Recuerda ciudad, provincia y país para que la próxima visita ya muestre anuncios cerca de vos.</li>$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_593"><strong data-i18n="inst_tpl_592">Modo de visualización:</strong> Grilla o lista en la página de anuncios.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_614"><strong data-i18n="inst_tpl_613">Cookies de sessão:</strong> Expiram ao fechar o navegador.</li>$t$, $t$<li><strong>Login:</strong> Até você sair da conta ou, sem uso, por até 400 dias.</li>
      <li><strong>Região (com o seu aceite):</strong> Até 30 dias depois da última visita.</li>$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_617"><strong data-i18n="inst_tpl_615">Cookies de funcionalidade:</strong> Até <strong data-i18n="inst_tpl_616">12 meses</strong>.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_614"><strong data-i18n="inst_tpl_613">Cookies de sesión:</strong> Vencen al cerrar el navegador.</li>$t$, $t$<li><strong>Inicio de sesión:</strong> Hasta que salgas de la cuenta o, sin uso, por hasta 400 días.</li>
      <li><strong>Región (con tu aceptación):</strong> Hasta 30 días después de la última visita.</li>$t$) where id = 'cookies';

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_617"><strong data-i18n="inst_tpl_615">Cookies de funcionalidad:</strong> Hasta <strong data-i18n="inst_tpl_616">12 meses</strong>.</li>$t$, $t$$t$) where id = 'cookies';

update public.institutional_pages set content = replace(content, $t$<li><strong>Google:</strong> Login com Google$t$, $t$<li><strong>Localização aproximada:</strong> ipwho.is e ipapi.co recebem o seu endereço IP para dizer cidade, estado e país. Se você permitir a localização do aparelho, o OpenStreetMap recebe as coordenadas para dizer o nome da cidade.</li>
      <li><strong>Endereço e cidades:</strong> ViaCEP recebe o CEP que você digita, e o IBGE fornece a lista de cidades do estado escolhido.</li>
      <li><strong>Segurança e imagens:</strong> Cloudflare (protege o site e confere, no login e no cadastro, se quem acessa é uma pessoa), Unsplash (fotos de ilustração) e YouTube (vídeo de leilão, quando houver).</li>
      <li><strong>Google:</strong> Login com Google$t$) where id = 'privacidade' and position('ipwho.is' in content) = 0;

update public.institutional_pages set content_es = replace(content_es, $t$<li><strong>Google:</strong> Inicio de sesión con Google$t$, $t$<li><strong>Ubicación aproximada:</strong> ipwho.is e ipapi.co reciben tu dirección IP para indicar ciudad, provincia y país. Si permitís la ubicación del dispositivo, OpenStreetMap recibe las coordenadas para indicar el nombre de la ciudad.</li>
      <li><strong>Dirección y ciudades:</strong> ViaCEP recibe el código postal que escribís, y el IBGE entrega la lista de ciudades del estado elegido.</li>
      <li><strong>Seguridad e imágenes:</strong> Cloudflare (protege el sitio y comprueba, al entrar y al registrarse, si quien accede es una persona), Unsplash (fotos de ilustración) y YouTube (video del remate, cuando lo haya).</li>
      <li><strong>Google:</strong> Inicio de sesión con Google$t$) where id = 'privacidade' and position('ipwho.is' in content_es) = 0;

update public.institutional_pages set content = replace(content, $t$<li data-i18n="inst_tpl_html_349"><strong data-i18n="inst_tpl_348">Dados de Suporte:$t$, $t$<li><strong>Localização:</strong> Cidade, estado e país aproximados, para mostrar anúncios perto de você. Só ficam guardados no aparelho para a próxima visita se você aceitar todos os cookies.</li>
      <li data-i18n="inst_tpl_html_349"><strong data-i18n="inst_tpl_348">Dados de Suporte:$t$) where id = 'privacidade' and position('<li><strong>Localização:</strong>' in content) = 0;

update public.institutional_pages set content_es = replace(content_es, $t$<li data-i18n="inst_tpl_html_349"><strong data-i18n="inst_tpl_348">Datos de Soporte:$t$, $t$<li><strong>Ubicación:</strong> Ciudad, provincia y país aproximados, para mostrar anuncios cerca de vos. Solo quedan guardados en el dispositivo para la próxima visita si aceptás todas las cookies.</li>
      <li data-i18n="inst_tpl_html_349"><strong data-i18n="inst_tpl_348">Datos de Soporte:$t$) where id = 'privacidade' and position('<li><strong>Ubicación:</strong>' in content_es) = 0;

commit;
