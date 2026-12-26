import { expect, it } from 'vitest';
import { criarIcs } from './calendario';
it('monta o evento em UTC com alerta e texto escapado', () => {
  const s = criarIcs({ id: 'x', titulo: 'Leilão, Nelore; PO', inicio: new Date('2026-08-10T20:00:00Z'), url: 'https://a.b/c' });
  expect(s).toContain('DTSTART:20260810T200000Z\r\n');
  expect(s).toContain('DTEND:20260811T000000Z');
  expect(s).toContain('SUMMARY:Leilão\\, Nelore\\; PO');
  expect(s).toContain('TRIGGER:-PT30M');
});
