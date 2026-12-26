/**
 * GET /api/health
 * Endpoint leve pro keep-alive (.github/workflows/keep-alive.yml) manter o
 * Render Free Tier acordado — não toca banco nem faz nada custoso, só
 * confirma que o processo Node está de pé.
 *
 * Campo `memory` adicionado (achado ao vivo, 26-27/set/2026: 3 crashes de
 * OOM em ~36h) pro monitor externo (scripts/monitor-render-supabase.mjs)
 * conseguir amostrar o uso de memória REAL do processo em produção — o
 * Render bloqueia o gráfico oficial de memória/CPU atrás de um plano pago
 * (confirmado ao vivo no dashboard), então esta é a forma gratuita de ter
 * histórico real. process.memoryUsage() é síncrono e não custoso — não
 * muda o caráter "leve" deste endpoint.
 *
 * Campo `upstashConfigured` (mesma leva de indicadores extras, 27/set/2026):
 * só checa a PRESENÇA das env vars (nunca o valor) -- achado ao vivo nos
 * logs de produção ("[proxy] Upstash não configurado — rate limiting de
 * /login e /auth usando a janela no Postgres"), sem nenhum lugar que
 * deixasse isso visível fora do log efêmero do Render.
 */
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

// HEALTH_TOKEN (opcional): memória, uptime e o estado do rate limit dizem a
// um atacante quanto falta para o processo cair por falta de memória. Com a
// variável definida, esses campos só saem para quem manda o mesmo valor no
// cabeçalho `x-health-token` (o monitor externo); o keep-alive e o health
// check do Render continuam recebendo `{ status: 'ok' }`. Sem a variável, o
// comportamento é o de antes — nada quebra até ela ser configurada.
function podeVerDetalhes(request: Request): boolean {
  const esperado = process.env.HEALTH_TOKEN;
  if (!esperado) return true;
  const recebido = request.headers.get('x-health-token') ?? '';
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!podeVerDetalhes(request)) {
    return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const mem = process.memoryUsage();
  return NextResponse.json(
    {
      status: 'ok',
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
      uptimeSeconds: Math.round(process.uptime()),
      upstashConfigured: !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
