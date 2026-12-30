import { NextResponse } from 'next/server'
import { SUPABASE_URL } from '@/lib/supabase'
import { SECURITY_HEADERS } from '@/lib/seguranca/security-headers'

// ─── Host do Supabase (usado no CSP) ───────────────────────────
// Resolvido uma vez no boot. Se a env faltar, o CSP sai sem o host em vez de
// estourar `new URL('')` a cada requisição e derrubar todas as rotas.
const SUPABASE_HOST = (() => {
  try {
    return new URL(SUPABASE_URL).hostname;
  } catch {
    console.error('[proxy] NEXT_PUBLIC_SUPABASE_URL ausente ou inválida — CSP sairá sem o host do Supabase.');
    return '';
  }
})();

// ─── Allowlist de terceiros do CSP ─────────────────────────────
// Cada host existe por um motivo concreto; remover um quebra a feature
// correspondente em produção e o sintoma só aparece no console do browser.
//
// Gateways: o CheckoutModal carrega Stripe Elements e o Brick do Mercado Pago
// no cliente — ambos injetam script próprio e renderizam os campos de cartão
// em <iframe>. Pagar.me e Asaas não entram aqui: rodam apenas no servidor.
const STRIPE_SCRIPT = ['https://js.stripe.com', 'https://m.stripe.network'];
const STRIPE_FRAME = ['https://js.stripe.com', 'https://hooks.stripe.com', 'https://m.stripe.network'];
const STRIPE_CONNECT = ['https://api.stripe.com', 'https://m.stripe.com', 'https://m.stripe.network'];

const MP_SCRIPT = ['https://sdk.mercadopago.com', 'https://http2.mlstatic.com'];
const MP_FRAME = ['https://*.mercadopago.com', 'https://*.mercadolibre.com'];
// GAP DE INTEGRAÇÃO CORRIGIDO (auditoria completa, 2026-08-25): depois de
// liberar o script inline de bootstrap do Brick (ver isCheckoutRoute em
// buildCsp), ele passou a rodar e disparar chamadas de fingerprinting
// antifraude (device fingerprint / cookie de sessão) pra esses domínios —
// bloqueadas por connect-src/img-src, deixando o Brick sem inicializar do
// mesmo jeito, só que num ponto mais adiante do fluxo.
const MP_ANTIFRAUDE = ['https://*.mercadolibre.com', 'https://*.mercadolivre.com'];
// BUG CRÍTICO CORRIGIDO (teste completo do site, 2026-08-24): faltava
// http2.mlstatic.com aqui. O Brick de cartão (@mercadopago/sdk-react) busca
// seu JSON de i18n desse host via fetch() no navegador — sem ele em
// connect-src, o browser bloqueia a chamada por CSP e o Bricks.create()
// falha silenciosamente, deixando a tela de checkout sem NENHUM campo de
// cartão. mlstatic já estava liberado em script-src e img-src, só faltava
// aqui — checkout por cartão via Mercado Pago (gateway nacional ativo) não
// funcionava para nenhum usuário real até esta correção.
const MP_CONNECT = ['https://api.mercadopago.com', 'https://api.mercadolibre.com', 'https://events.mercadopago.com', 'https://http2.mlstatic.com', ...MP_ANTIFRAUDE];

// BUG CRÍTICO CORRIGIDO (achado testando o formulário novo da Pagar.me no
// navegador real, 2026-09-02 — mesma classe do bug do MP_CONNECT acima, só
// que pra Pagar.me): CheckoutModal.tsx::handlePagarmeCardSubmit tokeniza o
// cartão chamando api.pagar.me DIRETO do navegador (só com a public_key,
// nunca a secret — ver comentário em pagarme.ts). Sem este host em
// connect-src, o fetch() era bloqueado pelo próprio CSP do site antes de
// sair — "Failed to fetch" pro usuário, sem nenhuma chamada de rede chegando
// a sair do browser. Reproduzido ao vivo: console mostrava o bloqueio de CSP
// explicitamente ("Refused to connect... violates the document's Content
// Security Policy").
const PAGARME_CONNECT = ['https://api.pagar.me'];

// Login com Google via Google Identity Services (One Tap / botão
// customizado, lib/seguranca/google-identity.ts) — troca o fluxo antigo de redirect
// (supabase.auth.signInWithOAuth) por signInWithIdToken: o script da
// Google roda inteiramente na própria página (sem sair do domínio nem
// mostrar a tela "Prosseguir para <projeto>.supabase.co" no meio do
// caminho — essa tela só existe no fluxo de redirect, que dependia do
// Supabase como intermediário). O SDK carrega um <script src> externo
// (script-src), abre um iframe pro prompt/FedCM (frame-src) e faz suas
// próprias chamadas de rede pra trocar a credencial (connect-src) — os
// três precisam do host liberado.
const GOOGLE_IDENTITY = ['https://accounts.google.com'];

// Turnstile (Cloudflare) — CAPTCHA em login/cadastro/reset de senha,
// components/TurnstileWidget.tsx. Carrega script (script-src), renderiza o
// desafio num iframe (frame-src) e faz chamada própria de verificação
// (connect-src) — mesmo padrão dos outros SDKs de terceiro acima.
const TURNSTILE = ['https://challenges.cloudflare.com'];

// AdSense (components/AdBanner.tsx) — só entra em ação quando o admin
// configura Client ID + slot em /admin/configuracoes → Publicidade, mas o
// CSP precisa liberar os domínios do Google Ads SEMPRE (não dá pra
// condicionar a diretiva de CSP à configuração de um platform_setting,
// que só é lido no cliente). Confirmado ao vivo, mesma classe de bug já
// documentada acima pros outros gateways (Stripe/MP/Pagar.me): sem os
// hosts liberados aqui, o próprio script principal do AdSense
// (pagead2.googlesyndication.com/pagead/js/adsbygoogle.js) já é bloqueado
// pelo CSP antes de sair, mesmo com Client ID/slot corretos — "Refused to
// load the script... violates... script-src". doubleclick.net e
// tpc.googlesyndication.com renderizam o creative do anúncio em si dentro
// de um <iframe>; ep2.adtrafficquality.google é o script mais novo de
// verificação antifraude que o próprio AdSense injeta.
// BUG CORRIGIDO (achado ao vivo, 2ª rodada de teste): o script de
// verificação antifraude do próprio AdSense chamou "ep1.adtrafficquality.
// google" — subdomínio numerado diferente do que a documentação leva a
// supor (só viram "ep2" nos exemplos). Usa curinga (*.adtrafficquality.
// google) em vez de listar um número fixo — Google não documenta
// publicamente quantos existem nem garante que o número usado é estável.
const ADSENSE_SCRIPT = ['https://pagead2.googlesyndication.com', 'https://*.adtrafficquality.google'];
const ADSENSE_FRAME = ['https://googleads.g.doubleclick.net', 'https://tpc.googlesyndication.com', 'https://www.google.com', 'https://*.adtrafficquality.google'];
const ADSENSE_CONNECT = ['https://pagead2.googlesyndication.com', 'https://googleads.g.doubleclick.net', 'https://*.adtrafficquality.google'];
const ADSENSE_IMG = ['https://pagead2.googlesyndication.com', 'https://googleads.g.doubleclick.net', 'https://www.google.com', 'https://*.adtrafficquality.google'];
// csi.gstatic.com: telemetria de performance do próprio script do AdSense
// (não afeta o anúncio em si aparecer, mas fica sujando o console sem
// isto — mesmo domínio gstatic.com já confiável, usado por fonts.gstatic.
// com em font-src).
const ADSENSE_TELEMETRY = ['https://csi.gstatic.com'];

// Rotas onde o CheckoutModal roda (Card Payment Brick da Mercado Pago) — a
// única exceção à política de script-src baseada em nonce, ver comentário
// em buildCsp() abaixo.
const CHECKOUT_ROUTES = ['/planos'];

// ─── CSP Builder ───────────────────────────────────────────────
// export só pra proxy.test.ts poder testar isolado (mudança
// aditiva, nenhum comportamento muda) -- ver comentário no topo daquele
// arquivo sobre por que esta função em particular é a que mais silenciosamente
// quebra integrações de terceiro (Stripe/MP/Pagar.me/AdSense/GA4/Turnstile
// já tiveram bug real de CSP faltando host, cada um só descoberto ao vivo).
export function buildCsp(nonce: string, pathname: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const supabaseHttp = SUPABASE_HOST ? [`https://${SUPABASE_HOST}`] : [];
  const supabaseWs = SUPABASE_HOST ? [`wss://${SUPABASE_HOST}`] : [];

  const directive = (name: string, values: string[]) => `${name} ${values.join(' ')}`;

  // GAP DE INTEGRAÇÃO CORRIGIDO (auditoria completa, 2026-08-25): o Card
  // Payment Brick do Mercado Pago (usado só nesta rota, via CheckoutModal)
  // injeta um <script> inline PRÓPRIO durante a inicialização (bootstrap de
  // cookie/Storage Access API — os campos de cartão em si já rodam isolados
  // num iframe da própria Mercado Pago, com o CSP deles, não o nosso) sem
  // carregar o nonce por requisição desta página. É uma lacuna reconhecida
  // e não resolvida do SDK deles (sem workaround oficial, confirmado na
  // documentação e no repositório deles) — e não dá pra usar um hash
  // fixo no lugar do nonce: o conteúdo desse script muda a cada sessão
  // (mesmo tamanho, hash diferente em cada carregamento, confirmado ao
  // vivo), então 'sha256-...' nunca bateria pro próximo usuário.
  //
  // Correção: só NESTA rota, o script-src abre mão do nonce (permitindo
  // 'unsafe-inline') — o resto do site inteiro continua exatamente com a
  // mesma política estrita baseada em nonce de sempre. É a forma padrão de
  // isolar uma dependência de terceiro que não suporta nonce, sem
  // enfraquecer a proteção nas páginas que não precisam dela.
  //
  // Os gateways em uso são Pagar.me e Stripe, que funcionam com nonce. A
  // exceção fica desligada; para voltar a usar o Mercado Pago é preciso
  // definir CSP_MERCADOPAGO_BRICK=true no servidor (avisado também em
  // Admin > Configurações, ao escolher esse gateway).
  const isCheckoutRoute = process.env.CSP_MERCADOPAGO_BRICK === 'true'
    && CHECKOUT_ROUTES.some(r => pathname === r || pathname.startsWith(`${r}/`));

  return [
    `default-src 'self'`,
    // nonce obrigatório para scripts inline do Next.js (hydration) — exceto
    // na(s) rota(s) de checkout, ver comentário acima.
    directive('script-src', [
      `'self'`,
      ...(isCheckoutRoute ? [`'unsafe-inline'`] : [`'nonce-${nonce}'`]),
      ...STRIPE_SCRIPT,
      ...MP_SCRIPT,
      ...GOOGLE_IDENTITY,
      ...TURNSTILE,
      ...ADSENSE_SCRIPT,
      // BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance,
      // 2026-09-24): img-src e connect-src já liberavam googletagmanager.com
      // pro beacon/fetch do GA4 (ver comentários abaixo), mas faltava aqui —
      // o próprio <script src="https://www.googletagmanager.com/gtag/js?...">
      // é bloqueado por script-src, independente do nonce (nonce só cobre
      // script inline, não o host de um script externo). Console mostrava
      // "Refused to load the script... violates... script-src" e o GA4 nunca
      // chegava a carregar.
      'https://www.googletagmanager.com',
      // Turbopack / React Refresh precisam de eval apenas em desenvolvimento
      ...(isProd ? [] : [`'unsafe-eval'`]),
    ]),
    // CSS inline é aceitável (sem vetor de execução de código)
    // Google Identity Services carrega sua própria folha de estilo
    // (accounts.google.com/gsi/style) pro botão/prompt — achado ao vivo
    // testando o login novo, mesma classe de bug já vista com script-src/
    // connect-src/frame-src pra outros SDKs de terceiro (Stripe, MP,
    // Pagar.me): faltava aqui também.
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${GOOGLE_IDENTITY.join(' ')}`,
    // Imagens: self + Supabase Storage + avatares Google + base64 + CDNs em uso
    directive('img-src', [
      `'self'`,
      'data:',
      'blob:',
      ...supabaseHttp,
      'https://lh3.googleusercontent.com',
      'https://flagcdn.com',
      'https://images.unsplash.com',
      'https://placehold.co',
      'https://*.stripe.com',
      'https://http2.mlstatic.com',
      ...MP_ANTIFRAUDE,
      ...ADSENSE_IMG,
      // BUG CORRIGIDO (achado ao vivo testando o GA4 com Measurement ID
      // real pela 1ª vez — NEXT_PUBLIC_GA_MEASUREMENT_ID nunca tinha sido
      // configurado até agora, então este bloqueio nunca tinha aparecido).
      // gtag.js usa um beacon de imagem (googletagmanager.com/td?...) como
      // parte do rastreamento, além do fetch/sendBeacon já coberto por
      // connect-src — são diretivas de CSP diferentes; liberar só
      // connect-src (já feito) não bastava, o <img> do beacon continuava
      // bloqueado e o evento se perdia, sem erro visível pro usuário.
      'https://www.googletagmanager.com',
    ]),
    // Vídeo do anúncio (planos pagos), guardado no Storage; blob: é a prévia antes de enviar.
    directive('media-src', [`'self'`, 'blob:', ...supabaseHttp]),
    // Fontes
    `font-src 'self' data: https://fonts.gstatic.com`,
    // Conexões fetch/XHR/WebSocket feitas pelo browser
    directive('connect-src', [
      `'self'`,
      ...supabaseHttp,
      ...supabaseWs,
      'https://ipapi.co',                     // useGeoLocation
      'https://viacep.com.br',                // autocompletar CEP (ProfileTab)
      'https://nominatim.openstreetmap.org',  // geocodificação reversa (StepLocation)
      ...STRIPE_CONNECT,
      ...MP_CONNECT,
      ...PAGARME_CONNECT,
      ...GOOGLE_IDENTITY,
      ...TURNSTILE,
      ...ADSENSE_CONNECT,
      ...ADSENSE_TELEMETRY,
      // BUG CORRIGIDO (auditoria de SEO, 2ª rodada): GA4 (app/(public)/
      // layout.tsx, carregado só se NEXT_PUBLIC_GA_MEASUREMENT_ID existir)
      // usa nonce pra passar em script-src, mas o beacon de medição em si
      // é um fetch/sendBeacon — isso é connect-src, o nonce não cobre.
      // Sem esses hosts aqui, o script carregaria mas todo evento seria
      // bloqueado em silêncio pelo CSP assim que alguém configurar a env
      // var, dando a falsa impressão de que o analytics "não funciona".
      'https://www.google-analytics.com',
      'https://analytics.google.com',
      'https://www.googletagmanager.com',
    ]),
    // Frames: YouTube (leilões ao vivo) + iframes de cartão dos gateways
    directive('frame-src', ['https://www.youtube.com', ...STRIPE_FRAME, ...MP_FRAME, ...GOOGLE_IDENTITY, ...TURNSTILE, ...ADSENSE_FRAME]),
    `frame-ancestors 'none'`,
    // Bloquear plugins e object injection
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    // Service Worker
    `worker-src 'self'`,
    `manifest-src 'self'`,
  ].join('; ');
}

// ─── Aplicação dos cabeçalhos ──────────────────────────────────
// export só pra proxy.test.ts (ver comentário em cima de buildCsp).
export function applySecurityHeaders(res: NextResponse, csp: string): NextResponse {
  for (const { key, value } of SECURITY_HEADERS) {
    res.headers.set(key, value);
  }
  res.headers.set('Content-Security-Policy', csp);
  return res;
}
