import { describe, it, expect, afterEach } from 'vitest';
import { GET } from './route';

const pedir = (headers: Record<string, string> = {}) => GET(new Request('http://x/api/health', { headers }));

describe('/api/health', () => {
  afterEach(() => { delete process.env.HEALTH_TOKEN; });

  it('sem HEALTH_TOKEN configurado, responde como antes (com memória)', async () => {
    const corpo = await (await pedir()).json();
    expect(corpo.status).toBe('ok');
    expect(corpo.memory.rss).toBeGreaterThan(0);
  });

  it('com HEALTH_TOKEN, visitante só recebe status ok', async () => {
    process.env.HEALTH_TOKEN = 'segredo-de-teste';
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('com HEALTH_TOKEN, token errado ou de outro tamanho não vê detalhes', async () => {
    process.env.HEALTH_TOKEN = 'segredo-de-teste';
    expect(await (await pedir({ 'x-health-token': 'segredo-de-testX' })).json()).toEqual({ status: 'ok' });
    expect(await (await pedir({ 'x-health-token': 'curto' })).json()).toEqual({ status: 'ok' });
  });

  it('com HEALTH_TOKEN, o token certo vê memória e uptime', async () => {
    process.env.HEALTH_TOKEN = 'segredo-de-teste';
    const corpo = await (await pedir({ 'x-health-token': 'segredo-de-teste' })).json();
    expect(corpo.memory.rss).toBeGreaterThan(0);
    expect(typeof corpo.uptimeSeconds).toBe('number');
  });
});
