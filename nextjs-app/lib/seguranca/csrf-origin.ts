// BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS
// pedida pelo usuário, 2026-09-24): as rotas de mutação do admin
// (app/api/admin/**) autenticavam só via cookie de sessão + is_admin, sem
// nenhuma checagem de Origin/Referer — diferente de app/api/contact-seller
// e app/api/contact, que já validam Origin contra uma allowlist como
// proteção CSRF explícita. O risco prático já era reduzido (cookie de
// sessão do Supabase usa sameSite: 'lax' por padrão, sem override em todo o
// repo — bloqueia o cookie num POST cross-site clássico via <form>), mas é
// uma camada de defesa a menos exatamente nas ações mais privilegiadas do
// sistema (convidar e-mail arbitrário, bloquear/desbloquear usuário,
// aprovar/rejeitar KYC, cancelar assinatura de qualquer usuário, alterar
// chaves de gateway de pagamento). Extraído aqui (mesmo padrão já usado em
// lib/seguranca/sanitize.ts/lib/seguranca/ip-utils.ts) em vez de copiar a allowlist em cada
// rota — evita a mesma classe de divergência silenciosa que motivou essas
// outras extrações.
const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SITE_URL,
  'https://www.tauzeclass.com.br',
  'https://tauzeclass.com.br',
  // Só fora de produção: em produção nenhuma página legítima roda em
  // localhost, e aceitar essa origem só ampliava a allowlist à toa.
  process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : undefined,
].filter(Boolean) as string[];

/**
 * Bloqueia a requisição (retorna true) se o header Origin estiver presente
 * e não bater com a allowlist. Ausência de Origin não é bloqueada de
 * propósito (clientes non-browser legítimos — cron interno, curl de teste
 * manual do próprio admin — não mandam esse header; a defesa real contra
 * CSRF de browser é justamente exigir bater com a allowlist QUANDO o
 * browser manda o header, que ele sempre manda em POST cross-origin).
 */
export function isForbiddenOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return !!origin && !ALLOWED_ORIGINS.includes(origin);
}

const KNOWN_HOSTS = new Set(
  ALLOWED_ORIGINS.map((o) => {
    try {
      return new URL(o).host;
    } catch {
      return null;
    }
  }).filter(Boolean) as string[]
);

/**
 * BUG CORRIGIDO (achado ao vivo, 2026-09-24): rotas que redirecionavam pra
 * `new URL(request.url).origin` mandavam o usuário pra `http://0.0.0.0:10000`
 * em produção — esse é o host:porta interno em que o processo Next escuta
 * atrás do proxy da Render, não o domínio público (login via Google OAuth e
 * logout, os dois casos reais encontrados). `x-forwarded-host`/`x-forwarded-
 * proto` são os headers que a Render de fato preenche com o domínio real que
 * o usuário acessou (só o proxy deles alcança o container, não dá pra forjar
 * de fora); validados contra os hosts conhecidos como defesa extra, com
 * NEXT_PUBLIC_SITE_URL (mesma env var já usada em isForbiddenOrigin acima)
 * como fallback seguro pros casos em que o header vem ausente/inesperado
 * (dev local, por exemplo).
 */
export function resolveTrustedOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  if (forwardedHost && KNOWN_HOSTS.has(forwardedHost)) {
    const forwardedProto = request.headers.get('x-forwarded-proto') ?? 'https';
    return `${forwardedProto}://${forwardedHost}`;
  }
  return process.env.NEXT_PUBLIC_SITE_URL || 'https://tauzeclass.com.br';
}
