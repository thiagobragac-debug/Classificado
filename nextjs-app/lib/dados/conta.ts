import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { flattenOne, getSupabase } from '@/lib/dados/cliente'

// ─── AUTH ─────────────────────────────────────────────────────

export async function getSession() {
  const { data, error } = await getSupabase().auth.getSession();
  if (error) return null;
  return data?.session ?? null;
}

export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;
  const { data: profileRaw } = await getSupabase()
    .from('profiles')
    // BUG CORRIGIDO (teste completo do site, 2026-08-24): 'pais' não existe
    // em profiles (a coluna real é 'country') — a query inteira falhava
    // (42703), fazendo getCurrentUser() sempre devolver null. Função sem
    // nenhum chamador hoje (código morto), mas quebraria assim que alguém
    // reativasse — corrigido preventivamente.
    .select('id, name, display_name, avatar_url, verified, country, user_secrets(plan)')
    .eq('id', session.user.id)
    .maybeSingle();

  const profile = profileRaw ? {
    ...profileRaw,
    plan: flattenOne(profileRaw.user_secrets)?.plan
  } : null;

  return { ...session.user, profile };
}

// captchaToken: opcional de propósito — só é exigido pelo GoTrue quando a
// proteção está habilitada no projeto (Attack Protection); sem a env var
// NEXT_PUBLIC_TURNSTILE_SITE_KEY (TurnstileWidget não renderiza), o
// chamador nunca tem um token pra passar, e login/cadastro/reset seguem
// funcionando normalmente nesses ambientes (dev local, por exemplo).
export async function loginWithEmail(email: string, password: string, captchaToken?: string) {
  const { data, error } = await getSupabase().auth.signInWithPassword({
    email, password,
    options: captchaToken ? { captchaToken } : undefined,
  });
  if (error) throw error;
  return data;
}

export interface NovaConta { email: string; name: string; perfil: Record<string, string>; captchaToken?: string; destino?: string; lang: string }

/** Cria a conta pelo servidor. Ela só entra depois do link de confirmação enviado por e-mail. */
export async function signupWithEmail(conta: NovaConta) {
  // Só chega aqui com a caixa dos Termos marcada; o servidor registra a data do aceite.
  const res = await fetch('/api/auth/cadastro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(conta) });
  if (!res.ok) throw new Error(`cadastro recusado: ${res.status}`);
}

// BUG CORRIGIDO (achado ao vivo em produção, 2026-09-02): a gravação do
// cookie de sessão (feita pelo SDK internamente, de forma assíncrona) e o
// `window.location.href` que o chamador dispara logo depois de
// loginWithGoogleIdToken() resolver corriam em paralelo — confirmado ao
// vivo que o servidor RECONHECE uma sessão nova perfeitamente bem já na
// 1ª requisição quando o cookie chega certo (testado direto via curl com
// um cookie construído manualmente), então o problema nunca foi o lado do
// servidor: era a navegação disparando antes do cookie de fato estar em
// document.cookie. Poll curto e direto no PRÓPRIO cookie (o sinal que
// realmente importa pra próxima requisição, não um proxy indireto como
// estado em memória do SDK) antes de devolver o controle pro chamador.
async function waitForSessionCookie(timeoutMs = 2000): Promise<void> {
  if (typeof document === 'undefined') return;
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    if (/(?:^|;\s*)sb-[^=;]*-auth-token[^=;]*=/.test(document.cookie)) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  console.warn('[loginWithGoogleIdToken] Cookie de sessão não apareceu em', timeoutMs, 'ms — navegando mesmo assim.');
}

// BUG CORRIGIDO (feature aprovada pelo usuário, 2026-09-02): caminho
// PRINCIPAL do login com Google agora é este — signInWithIdToken aceita o
// ID token que o Google Identity Services devolve direto no navegador (ver
// lib/seguranca/google-identity.ts), sem nenhum redirect, então a tela "Prosseguir
// para <projeto>.supabase.co" nunca aparece. Não precisa de rota de
// callback (não existe /auth/callback?code=... pra trocar por sessão) — o
// resultado já vem pronto aqui, o chamador só decide pra onde navegar.
export async function loginWithGoogleIdToken(idToken: string, nonce: string) {
  const { data, error } = await getSupabase().auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
    nonce,
  });
  if (error) throw error;
  await waitForSessionCookie();
  return data;
}

// FALLBACK do login com Google (achado ao vivo, 2026-09-02): o fluxo
// principal acima (signInWithIdToken) depende do seletor de conta do
// Google (FedCM) conseguir abrir — testado ao vivo e confirmado que isso
// falha em aba anônima (Chrome desliga FedCM de propósito, por
// privacidade) e em qualquer Chrome sem login feito NO PRÓPRIO
// NAVEGADOR (diferente de estar logado no Gmail numa aba) — os dois são
// cenários reais que uma parte real dos usuários vai bater. Mantido como
// segunda opção: LoginForm.tsx cai pra este fluxo automaticamente quando
// o seletor de conta não consegue nem abrir (GoogleIdentityUnavailable),
// nunca quando o usuário só fechou o seletor sem escolher nada
// (GoogleSignInCancelled) — nesse caso a intenção do usuário foi não
// logar agora, não "tenta de outro jeito".
// Chave só usada nesta ponte nativa — guarda pra onde navegar DEPOIS do
// login, sem depender de query string no redirectTo (ver comentário
// abaixo do porquê). Lida de volta em components/CapacitorAuthBridge.tsx.
export const NATIVE_GOOGLE_NEXT_KEY = 'tc_native_google_next';

// BUG CORRIGIDO (app Android/iOS, ver mobile/README.md): dentro do app
// nativo (WebView do Capacitor), o Google BLOQUEIA o redirect padrão pra
// tela de consentimento com o erro "disallowed_useragent" — é uma regra
// de segurança do próprio Google contra phishing via WebView embutida,
// não um bug daqui, e não tem como contornar mantendo o redirect dentro
// da mesma WebView. A correção documentada pelo próprio Supabase pra apps
// nativos: abrir a tela de consentimento no NAVEGADOR DO SISTEMA
// (skipBrowserRedirect: true + Browser.open, em vez do redirect padrão
// que navegaria a própria WebView), com o retorno indo pro esquema de URL
// customizado do app (br.com.tauzeclass.app://auth-callback, registrado
// nos dois projetos nativos em mobile/ E na allow-list de Redirect URLs
// do painel do Supabase) em vez de uma URL https — só assim o sistema
// operacional entrega o retorno de volta pro app, não pro navegador.
// components/CapacitorAuthBridge.tsx (montado no layout raiz) escuta esse
// retorno e troca o code pela sessão.
//
// BUG CORRIGIDO (validação ao vivo da allow-list, achado por leitura do
// código-fonte do GoTrue): a allow-list do Supabase compara o redirectTo
// pedido contra um glob pattern (gobwas/glob) — a entrada cadastrada
// (br.com.tauzeclass.app://auth-callback) NÃO tem nenhum "*"/"**", então
// é um match EXATO por definição da própria lib de glob. redirectTo com
// "?next=..." colado (ideia original) arriscava não bater com essa
// entrada exata, dependendo de o GoTrue descartar ou não a query string
// antes de comparar — incerteza real, não documentada, que só apareceria
// quebrada num teste ao vivo num dispositivo de verdade. Eliminado o
// risco de vez: o `next` nunca viaja na URL do Google/Supabase, fica só
// no localStorage DESTE app (setado logo abaixo, lido de volta na ponte)
// — o redirectTo pedido fica idêntico, caractere por caractere, ao que
// está cadastrado na allow-list. O único acréscimo de query string que
// acontece depois é o "?code=..." que o PRÓPRIO GoTrue cola ao fim do
// fluxo — esse sim é garantido funcionar com entrada exata (é o mesmo
// mecanismo que todo app OAuth com PKCE depende pra funcionar, documentado
// e usado assim pelo próprio Supabase em exemplos oficiais de app mobile).
export async function loginWithGoogle(redirectTo?: string) {
  const path = redirectTo || '/painel';

  if (Capacitor.isNativePlatform()) {
    try {
      localStorage.setItem(NATIVE_GOOGLE_NEXT_KEY, path);
    } catch { /* localStorage indisponível — CapacitorAuthBridge cai no fallback /painel */ }

    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'br.com.tauzeclass.app://auth-callback',
        skipBrowserRedirect: true,
      },
    });
    if (error) throw error;
    if (data.url) await Browser.open({ url: data.url });
    return;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(path)}` }
  });
  if (error) throw error;
}

export async function resetPassword(email: string, captchaToken?: string, lang: 'pt' | 'es' = 'pt') {
  const res = await fetch('/api/auth/recuperar-senha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, captchaToken, lang }),
  });
  if (!res.ok) throw new Error(`recuperar-senha respondeu ${res.status}`);
}

export async function logout(reason?: 'inactivity') {
  await getSupabase().auth.signOut();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('tc_favorites');
    localStorage.removeItem('tc_user_initials');
    localStorage.removeItem('tc_user_id');
  }
  if (typeof window !== 'undefined') window.location.href = reason ? `/?logout=${reason}` : '/';
}
