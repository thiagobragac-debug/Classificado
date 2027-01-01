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
    // 'pais' não existe em profiles (a coluna real é 'country') — a query inteira falhava (42703),
    // fazendo getCurrentUser() sempre devolver null. Função sem nenhum chamador hoje (código morto),
    // mas quebraria assim que alguém reativasse — corrigido preventivamente.
    .select('id, name:nome_publico, avatar_url, verified, country, user_secrets(plan)')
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

// Chave só usada na ponte do app nativo: guarda pra onde navegar DEPOIS do login, sem depender de
// query string no redirectTo. Lida de volta em components/CapacitorAuthBridge.tsx.
export const NATIVE_GOOGLE_NEXT_KEY = 'tc_native_google_next';

// Dentro do app nativo (WebView do Capacitor), o Google BLOQUEIA o redirect padrão pra tela de
// consentimento com o erro "disallowed_useragent" — é uma regra de segurança do próprio Google contra
// phishing via WebView embutida, não um bug daqui, e não tem como contornar mantendo o redirect dentro
// da mesma WebView. A correção documentada pelo próprio Supabase pra apps nativos: abrir a tela de
// consentimento no NAVEGADOR DO SISTEMA (skipBrowserRedirect: true + Browser.open, em vez do redirect
// padrão que navegaria a própria WebView), com o retorno indo pro esquema de URL customizado do app
// (br.com.tauzeclass.app://auth-callback, registrado nos dois projetos nativos em mobile/E na
// allow-list de Redirect URLs do painel do Supabase) em vez de uma URL https — só assim o sistema
// operacional entrega o retorno de volta pro app, não pro navegador.
// components/CapacitorAuthBridge.tsx (montado no layout raiz) escuta esse retorno e troca o code pela
// sessão.
//
// A allow-list do Supabase compara o redirectTo pedido contra um glob pattern (gobwas/glob) — a
// entrada cadastrada (br.com.tauzeclass.app://auth-callback) NÃO tem nenhum "*"/"**", então é um match
// EXATO por definição da própria lib de glob. redirectTo com "?next=..." colado (ideia original)
// arriscava não bater com essa entrada exata, dependendo de o GoTrue descartar ou não a query string
// antes de comparar — incerteza real, não documentada, que só apareceria quebrada num teste ao vivo
// num dispositivo de verdade. Eliminado o risco de vez: o `next` nunca viaja na URL do
// Google/Supabase, fica só no localStorage DESTE app (setado logo abaixo, lido de volta na ponte) — o
// redirectTo pedido fica idêntico, caractere por caractere, ao que está cadastrado na allow-list. O
// único acréscimo de query string que acontece depois é o "?code=..." que o PRÓPRIO GoTrue cola ao fim
// do fluxo — esse sim é garantido funcionar com entrada exata (é o mesmo mecanismo que todo app OAuth
// com PKCE depende pra funcionar, documentado e usado assim pelo próprio Supabase em exemplos oficiais
// de app mobile).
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
