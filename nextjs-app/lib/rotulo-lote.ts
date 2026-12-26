/** "LOTE 01" mesmo quando o admin já cadastrou o número como "Lote 01". */
export const rotuloLote = (numero: string | number | null | undefined): string =>
  `LOTE ${String(numero ?? '').replace(/^\s*lote\s*/i, '')}`.trim();
