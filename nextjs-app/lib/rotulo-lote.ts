/** "LOTE 01" mesmo quando o admin já cadastrou o número como "Lote 01". */
export const rotuloLote = (numero: string | number | null | undefined): string =>
  `LOTE ${String(numero ?? '').replace(/^\s*lote\s*/i, '')}`.trim();

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): auction_lots.sire/dam
// (e sire_es/dam_es) já vêm do banco com o rótulo embutido no próprio texto
// (ex.: sire = "Pai: REM Armador", sire_es = "Padre: REM Armador" —
// confirmado contra produção) — o componente prefixava "Pai:"/"Mãe:" de
// novo por cima, duplicando ("Pai: Pai: REM Armador"). Em vez de confiar
// que o dado SEMPRE vem com o prefixo (frágil), removemos qualquer prefixo
// pt/es já embutido no valor e deixamos só o componente controlar o rótulo
// — funciona tanto com dado prefixado quanto sem prefixo.
export function stripLabelPrefix(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/^\s*(pai|m[aã]e|padre|madre)\s*:\s*/i, '').trim();
}
