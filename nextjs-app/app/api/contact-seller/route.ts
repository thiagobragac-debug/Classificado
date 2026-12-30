import { NextRequest, NextResponse } from 'next/server';
import { telefoneParaWhatsApp } from '@/lib/contas/telefone-whatsapp';
import { createClient, createClientForToken } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { getRequestLang } from '@/lib/idioma/api-lang';
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback';
import { isForbiddenOrigin, resolveTrustedOrigin } from '@/lib/seguranca/csrf-origin';

// ─── Rate Limiting ──────────────────────────────────────────────
const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
let ratelimit: Ratelimit | null = null;

if (redisUrl && redisToken) {
  ratelimit = new Ratelimit({
    redis: new Redis({ url: redisUrl, token: redisToken }),
    // Limite por user_id autenticado (mais preciso que IP)
    limiter: Ratelimit.slidingWindow(10, '1 m'),
    analytics: false,
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// A rota abre numa aba do navegador: erro em JSON virava uma tela de código para quem
// só tocou em "WhatsApp". O navegador recebe uma página simples; apps seguem com JSON.
const PAGINA = {
  pt: {
    limite: ['Aguarde um momento', 'Você pediu muitos contatos em pouco tempo. Espere um minuto e tente de novo.'],
    limiteDia: ['Limite de contatos de hoje', 'Você já abriu o WhatsApp de muitos vendedores hoje. Volte amanhã ou envie uma mensagem pelo próprio site.'],
    fora: ['Este anúncio não está mais no ar', 'O vendedor pode ter vendido, pausado ou retirado o anúncio.'],
    semContato: ['Este vendedor não tem WhatsApp disponível', 'Volte ao anúncio e envie uma mensagem pelo próprio site.'],
    email: ['Confirme o seu e-mail primeiro', 'Para ver o WhatsApp dos vendedores, abra o link de confirmação que enviamos para o seu e-mail.'],
    erro: ['Não foi possível abrir o WhatsApp', 'Tente de novo em instantes. Você também pode enviar uma mensagem pelo próprio site.'],
    anuncio: 'Voltar ao anúncio', lista: 'Ver outros anúncios', painel: 'Ir para o meu painel',
  },
  es: {
    limite: ['Espera un momento', 'Pediste muchos contactos en poco tiempo. Espera un minuto e inténtalo de nuevo.'],
    limiteDia: ['Límite de contactos de hoy', 'Ya abriste el WhatsApp de muchos vendedores hoy. Vuelve mañana o envía un mensaje por el propio sitio.'],
    fora: ['Este anuncio ya no está disponible', 'El vendedor pudo haberlo vendido, pausado o retirado.'],
    semContato: ['Este vendedor no tiene WhatsApp disponible', 'Vuelve al anuncio y envía un mensaje por el propio sitio.'],
    email: ['Confirma tu correo primero', 'Para ver el WhatsApp de los vendedores, abre el enlace de confirmación que enviamos a tu correo.'],
    erro: ['No se pudo abrir WhatsApp', 'Inténtalo de nuevo en unos instantes. También puedes enviar un mensaje por el propio sitio.'],
    anuncio: 'Volver al anuncio', lista: 'Ver otros anuncios', painel: 'Ir a mi panel',
  },
} as const;

async function paginaDeErro(tipo: 'limite' | 'limiteDia' | 'fora' | 'semContato' | 'email' | 'erro', status: number, adId: string | null, headers: Record<string, string> = {}) {
  const lang = await getRequestLang();
  const t = PAGINA[lang];
  const [titulo, texto] = t[tipo];
  const [href, rotulo] = tipo === 'email' ? ['/painel', t.painel]
    : tipo !== 'fora' && adId && UUID_REGEX.test(adId) ? [`/anuncio/${adId}`, t.anuncio] : ['/listagem', t.lista];
  return new NextResponse(`<!doctype html><html lang="${lang === 'es' ? 'es' : 'pt-BR'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title></head>
<body style="margin:0;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;display:flex;min-height:100vh;align-items:center;justify-content:center"><main style="max-width:420px;padding:32px 24px;text-align:center"><h1 style="font-size:1.5rem;margin:0 0 12px">${titulo}</h1><p style="font-size:1.05rem;line-height:1.6;color:#475569;margin:0 0 24px">${texto}</p><a href="${href}" style="display:inline-block;background:#166534;color:#fff;padding:14px 28px;border-radius:12px;font-weight:700;text-decoration:none">${rotulo}</a></main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, no-cache, private', ...headers } });
}

export async function GET(request: NextRequest) {
  // ─── Verificação de Origin (CSRF protection) ─────────────────
  // BUG CORRIGIDO (achado ao vivo em produção, 2026-09-25, mesma causa do
  // app/api/contact/route.ts): a allowlist própria desta rota (agora
  // removida) esquecia 'https://www.tauzeclass.com.br' — só tinha o domínio
  // sem www. Na prática o risco era baixo aqui (rota é aberta via <a
  // target="_blank">, navegação de topo normalmente não manda header Origin
  // — diferente do POST via fetch() de app/api/contact), mas ainda assim
  // divergia da allowlist certa. Trocado pelo utilitário compartilhado
  // lib/seguranca/csrf-origin.ts.
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const adId = searchParams.get('adId');

  // ─── Autenticação ───────────────────────────────────────────────
  // O número de WhatsApp é dado pessoal — só usuários autenticados podem
  // acessar. Dois caminhos:
  // (a) Bearer token (`Authorization: Bearer <jwt>`) — apps nativos, que não
  //     têm cookie de sessão de browser. Resposta é JSON, não redirect,
  //     porque um cliente HTTP nativo trata redirect de forma diferente de
  //     um <a target="_blank"> de browser.
  // (b) Cookie de sessão — comportamento original do site, inalterado.
  // GAP CORRIGIDO (reteste do site, 2026-08-25): esta rota é aberta direto
  // pelo navegador (<a target="_blank">), não chamada via fetch/XHR — um
  // visitante deslogado clicando "Falar com Vendedor" no mobile abria uma
  // aba nova mostrando o JSON crú {"error":"Unauthorized",...} em vez de
  // uma tela reconhecível. Agora redireciona pro login com `next` de volta
  // pro anúncio, igual ao padrão já usado no resto do site.
  const authHeader = request.headers.get('Authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const isNativeBearer = bearerToken !== null;

  let supabase;
  let user;
  if (isNativeBearer) {
    // Validar o JWT com o client admin (mesmo padrão de app/api/checkout/route.ts)
    // antes de usá-lo — nunca confiar cegamente num token vindo do header.
    const { data, error } = await createAdminClient().auth.getUser(bearerToken);
    if (error || !data.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    user = data.user;
    // Client escopado no JWT do próprio usuário (não o service role) — é o
    // que faz auth.uid() resolver corretamente dentro de get_seller_phone
    // (SECURITY DEFINER que lê auth.uid() internamente).
    supabase = createClientForToken(bearerToken);
  } else {
    supabase = await createClient();
    const { data: { user: cookieUser } } = await supabase.auth.getUser();
    if (!cookieUser) {
      // request.url atrás do proxy da Render é o host interno
      // (http://0.0.0.0:10000) — mesmo erro já corrigido em auth/callback.
      const loginUrl = new URL('/login', resolveTrustedOrigin(request));
      if (adId && UUID_REGEX.test(adId)) {
        loginUrl.searchParams.set('next', `/anuncio/${adId}`);
      }
      return NextResponse.redirect(loginUrl, {
        status: 302,
        headers: {
          'Cache-Control': 'no-store, no-cache, private',
          'Pragma': 'no-cache',
        },
      });
    }
    user = cookieUser;
  }

  // ─── E-mail verificado obrigatório (auditoria de segurança) ────
  // GAP CORRIGIDO: até aqui, qualquer conta recém-criada (mesmo sem nunca
  // confirmar o e-mail) já conseguia pedir o WhatsApp de vendedores — a
  // única barreira era o rate limit de 10/min por conta. Como o cadastro é
  // self-service e não tem CAPTCHA, isso permitia colher contato de vários
  // vendedores criando contas descartáveis em série (cada uma dentro do
  // próprio limite). Exigir e-mail confirmado encarece esse abuso sem
  // afetar usuários reais: contas via Google OAuth já chegam com
  // email_confirmed_at preenchido pelo provedor; é o mesmo campo já usado
  // em app/(public)/painel/_components/ProfileTab.tsx pro badge
  // Verificado/Pendente, não uma checagem nova inventada aqui.
  if (!user.email_confirmed_at) {
    if (isNativeBearer) {
      return NextResponse.json({ error: 'Email not confirmed' }, { status: 403 });
    }
    return paginaDeErro('email', 403, adId);
  }

  // ─── Rate limiting por user_id (não por IP — mais preciso) ───
  if (ratelimit) {
    const { success, limit, remaining } = await ratelimit.limit(`contact_user_${user.id}`);
    if (!success) {
      if (!isNativeBearer) return paginaDeErro('limite', 429, adId, { 'Retry-After': '60' });
      return NextResponse.json(
        { error: 'Too Many Requests', message: 'Você enviou muitas solicitações. Aguarde um momento.' },
        {
          status: 429,
          headers: {
            'Retry-After': '60',
            'X-RateLimit-Limit': String(limit),
            'X-RateLimit-Remaining': String(remaining),
          },
        }
      );
    }
  } else {
    // BUG CORRIGIDO (varredura de segurança): sem Upstash configurado, esta
    // rota ficava sem NENHUM limite (diferente de app/api/contact/route.ts
    // e do próprio proxy.ts, que sempre têm um fallback via Postgres) —
    // um único usuário autenticado podia colher telefone de vendedor sem
    // teto algum. Mesma RPC check_rate_limit já usada em proxy.ts.
    const permitido = await dentroDoLimiteFallback({
      bucket: `contact_user_${user.id}`,
      limit: 10,
      logPrefix: 'contact-seller',
    });
    if (!permitido) {
      if (!isNativeBearer) return paginaDeErro('limite', 429, adId, { 'Retry-After': '60' });
      return NextResponse.json(
        { error: 'Too Many Requests', message: 'Você enviou muitas solicitações. Aguarde um momento.' },
        { status: 429, headers: { 'Retry-After': '60' } }
      );
    }
  }

  // ─── Validação do adId ────────────────────────────────────────
  if (!isNativeBearer && (!adId || !UUID_REGEX.test(adId))) return paginaDeErro('fora', 400, adId);
  if (!adId) {
    return NextResponse.json({ error: 'Missing adId parameter' }, { status: 400 });
  }

  if (!UUID_REGEX.test(adId)) {
    return NextResponse.json({ error: 'Invalid adId format' }, { status: 400 });
  }

  // ─── Busca do anúncio ──────────────────────────────────────────
  // BUG CORRIGIDO (fechamento pré-produção): phone_whatsapp mudou de
  // profiles pra user_secrets (migration 20260829130000) — RLS de
  // user_secrets é self-only, então nem o cliente da sessão (comprador)
  // consegue mais ler o telefone do VENDEDOR via embed direto (isso é
  // intencional: é o mesmo modelo de RLS que protege email/documento/etc.).
  // A leitura cruzada legítima (comprador -> telefone do vendedor de um
  // anúncio ativo) agora passa pela RPC get_seller_phone, que faz sua
  // própria checagem de autorização (SECURITY DEFINER).
  try {
    const { data: ad, error } = await supabase
      .from('ads')
      .select('title_pt, title_es, status, country')
      .eq('id', adId)
      .eq('status', 'active') // apenas anúncios ativos
      .single();

    if (error || !ad) {
      if (!isNativeBearer) return error && error.code !== 'PGRST116' ? paginaDeErro('erro', 500, adId) : paginaDeErro('fora', 404, adId);
      return NextResponse.json({ error: 'Ad not found or inactive' }, { status: 404 });
    }

    const { data: phone, error: phoneError } = await supabase.rpc('get_seller_phone', { p_ad_id: adId });
    if (phoneError?.message.includes('limite_diario_de_contatos')) {
      if (!isNativeBearer) return paginaDeErro('limiteDia', 429, adId);
      return NextResponse.json({ error: 'Too Many Requests', message: 'Você atingiu o limite de contatos de hoje.' }, { status: 429 });
    }
    if (phoneError) {
      console.error('[contact-seller] get_seller_phone falhou:', phoneError.message);
      if (!isNativeBearer) return paginaDeErro('erro', 500, adId);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
    if (!phone) {
      if (!isNativeBearer) return paginaDeErro('semContato', 404, adId);
      return NextResponse.json({ error: 'Seller contact not available' }, { status: 404 });
    }

    const lang = await getRequestLang();
    const title = (lang === 'es' && ad.title_es) || ad.title_pt || ad.title_es || 'Anúncio';
    const cleanPhone = telefoneParaWhatsApp(phone, ad.country);
    if (!cleanPhone) {
      if (!isNativeBearer) return paginaDeErro('semContato', 404, adId);
      return NextResponse.json({ error: 'Invalid seller phone number' }, { status: 404 });
    }
    const message = encodeURIComponent(lang === 'es' ? `¡Hola! Me interesa el anuncio: ${title}` : `Olá! Tenho interesse no anúncio: ${title}`);
    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${message}`;

    // Cache-Control: private + no-store para evitar que CDNs cacheiem a resposta/redirecionamento pessoal
    const cacheHeaders = { 'Cache-Control': 'no-store, no-cache, private', 'Pragma': 'no-cache' };

    // Apps nativos: JSON, o cliente HTTP nativo decide como abrir a URL
    // (Intent.ACTION_VIEW / UIApplication.open) — um redirect 302 misturaria
    // "sucesso" com "siga esta URL", que nem todo cliente HTTP nativo segue
    // automaticamente do jeito que um browser segue.
    if (isNativeBearer) {
      return NextResponse.json({ whatsappUrl }, { headers: cacheHeaders });
    }

    return NextResponse.redirect(whatsappUrl, { status: 302, headers: cacheHeaders });
  } catch (err) {
    console.error('[contact-seller] Erro interno:', err);
    if (!isNativeBearer) return paginaDeErro('erro', 500, adId);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
