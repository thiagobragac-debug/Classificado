/**
 * GET /api/health
 * Endpoint leve pro keep-alive (.github/workflows/keep-alive.yml) manter o
 * Render Free Tier acordado — não toca banco nem faz nada custoso, só
 * confirma que o processo Node está de pé.
 *
 * Campo `memory` adicionado pro monitor externo (scripts/monitor-render-supabase.mjs) conseguir
 * amostrar o uso de memória REAL do processo em produção — o Render bloqueia o gráfico oficial de
 * memória/CPU atrás de um plano pago, então esta é a forma gratuita de ter histórico real.
 * process.memoryUsage() é síncrono e não custoso — não muda o caráter "leve" deste endpoint.
 *
 * Campo `upstashConfigured` (mesma leva de indicadores extras, 27/set/2026):
 * só checa a PRESENÇA das env vars (nunca o valor) -- achado ao vivo nos
 * logs de produção ("[proxy] Upstash não configurado — rate limiting de
 * /login e /auth usando a janela no Postgres"), sem nenhum lugar que
 * deixasse isso visível fora do log efêmero do Render.
 */
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

// Memória e uptime dizem a um atacante quanto falta para o processo cair. Só saem para
// quem manda HEALTH_TOKEN (ou, sem ele, CRON_SECRET) no cabeçalho `x-health-token`: o
// monitor externo. Render e keep-alive recebem `{ status: 'ok' }`.
function podeVerDetalhes(request: Request): boolean {
  const esperado = process.env.HEALTH_TOKEN || process.env.CRON_SECRET;
  if (!esperado) return process.env.NODE_ENV !== 'production';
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
