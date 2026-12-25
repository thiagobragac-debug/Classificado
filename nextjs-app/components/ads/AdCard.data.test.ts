import { describe, it, expect } from 'vitest';
import fs from 'fs';

// Datas em componentes renderizados no servidor precisam de fuso fixo: sem ele, o
// servidor (UTC) e o navegador escrevem dias diferentes (React #418, 2026-12-25).
describe('datas dos anúncios', () => {
  it.each(['AdCard.tsx', 'AdSidebar.tsx'])('%s sempre informa o fuso', (arquivo) => {
    const chamadas = fs.readFileSync(`components/ads/${arquivo}`, 'utf8').match(/toLocaleDateString\([^\n]*/g) || [];
    expect(chamadas.length).toBeGreaterThan(0);
    for (const c of chamadas) expect(c).toContain("timeZone: 'America/Sao_Paulo'");
  });
});
