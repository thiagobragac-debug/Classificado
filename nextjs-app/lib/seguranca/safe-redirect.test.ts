import { describe, expect, it, vi } from 'vitest';
import { getSafeRedirect } from './safe-redirect';
describe('getSafeRedirect', () => {
  vi.stubGlobal('window', { location: { origin: 'https://www.tauzeclass.com.br' } });
  it('mantém caminhos do próprio site', () => {
    expect(getSafeRedirect('/planos?plan_id=1#a')).toBe('/planos?plan_id=1#a');
    expect(getSafeRedirect(null)).toBe('/painel');
  });
  it.each(['//evil.com', '/\\evil.com', '/.//evil.com', '/x/..//evil.com', '/%2e//evil.com', 'https://evil.com', 'javascript:alert(1)', '/./\\evil.com'])('recusa %s', (mau) => {
    const r = getSafeRedirect(mau);
    expect(new URL(r, window.location.origin).origin).toBe('https://www.tauzeclass.com.br');
  });
});
