import { describe, it, expect } from 'vitest';
import { lerCorpoLimitado } from './read-limited-body';

const req = (body: BodyInit | null, extra: RequestInit = {}) => new Request('http://x', { method: 'POST', body, ...extra });

describe('lerCorpoLimitado', () => {
  it('devolve o texto idêntico, inclusive acento partido entre pedaços', async () => {
    const texto = '{"nome":"São João ✓"}';
    const bytes = new TextEncoder().encode(texto);
    const emPedacos = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close(); } });
    expect(await lerCorpoLimitado(req(texto), 100)).toBe(texto);
    expect(await lerCorpoLimitado(req(emPedacos, { duplex: 'half' } as RequestInit), 100)).toBe(texto);
  });
  it('aceita exatamente o limite e recusa um byte a mais', async () => {
    expect(await lerCorpoLimitado(req('a'.repeat(100)), 100)).toHaveLength(100);
    expect(await lerCorpoLimitado(req('a'.repeat(101)), 100)).toBeNull();
  });
  it('sem content-length, para de ler ao passar do limite', async () => {
    let lidos = 0;
    const infinito = new ReadableStream({ pull(c) { lidos++; c.enqueue(new Uint8Array(1000)); } });
    expect(await lerCorpoLimitado(req(infinito, { duplex: 'half' } as RequestInit), 5000)).toBeNull();
    expect(lidos).toBeLessThan(20);
  });
  it('content-length grande é recusado sem ler', async () => {
    expect(await lerCorpoLimitado(new Request('http://x', { method: 'POST', body: 'a', headers: { 'content-length': '999999' } }), 100)).toBeNull();
  });
  it('corpo vazio vira texto vazio', async () => {
    expect(await lerCorpoLimitado(req(null), 100)).toBe('');
  });
});
