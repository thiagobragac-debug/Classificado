import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resolveGeo } from './geoip';

function cabecalhos(ip: string) {
  return new Headers({ 'cf-connecting-ip': ip });
}

describe('cache de geolocalização por IP', () => {
  let chamadas: string[];

  beforeEach(() => {
    chamadas = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      chamadas.push(String(url));
      if (String(url).includes('198.51.100.99')) return new Response('{}', { status: 500 });
      return new Response(JSON.stringify({ success: true, country_code: 'br', city: 'Sao Paulo', region: 'Sao Paulo', region_code: 'SP', latitude: -23.5, longitude: -46.6 }));
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('a segunda consulta do mesmo IP não chama o provedor de novo', async () => {
    const a = await resolveGeo(cabecalhos('203.0.113.10'), 'pt');
    const b = await resolveGeo(cabecalhos('203.0.113.10'), 'pt');
    expect(a?.countryCode).toBe('BR');
    expect(b).toEqual(a);
    expect(chamadas).toHaveLength(1);
  });

  it('IPs diferentes consultam separadamente', async () => {
    await resolveGeo(cabecalhos('203.0.113.11'), 'pt');
    await resolveGeo(cabecalhos('203.0.113.12'), 'pt');
    expect(chamadas).toHaveLength(2);
  });

  it('falha dos provedores não entra no cache (tenta de novo na próxima)', async () => {
    expect(await resolveGeo(cabecalhos('198.51.100.99'), 'pt')).toBeNull();
    const depoisDaPrimeira = chamadas.length;
    expect(await resolveGeo(cabecalhos('198.51.100.99'), 'pt')).toBeNull();
    expect(chamadas.length).toBe(depoisDaPrimeira * 2);
  });

  it('a entrada expira depois de 1 hora', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T10:00:00Z'));
    await resolveGeo(cabecalhos('203.0.113.13'), 'pt');
    vi.setSystemTime(new Date('2026-12-25T10:59:00Z'));
    await resolveGeo(cabecalhos('203.0.113.13'), 'pt');
    expect(chamadas).toHaveLength(1);
    vi.setSystemTime(new Date('2026-12-25T11:01:00Z'));
    await resolveGeo(cabecalhos('203.0.113.13'), 'pt');
    expect(chamadas).toHaveLength(2);
  });

  it('o cache tem teto: não cresce sem limite com IPs novos', async () => {
    for (let i = 0; i < 520; i++) await resolveGeo(cabecalhos(`45.${Math.floor(i / 250)}.${i % 250}.7`), 'pt');
    const antes = chamadas.length;
    // O primeiro IP da leva já foi descartado para dar lugar aos mais novos.
    await resolveGeo(cabecalhos('45.0.0.7'), 'pt');
    expect(chamadas.length).toBe(antes + 1);
  });
});
