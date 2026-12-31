const semAcento = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

const SIGLAS: Record<string, string> = {
  argentina: 'AR', uruguai: 'UY', uruguay: 'UY', paraguai: 'PY', paraguay: 'PY', bolivia: 'BO',
};

/** Sigla do país de um local escrito como "Soriano, Uruguay" ou "Esteio, RS". Sem país no fim, é Brasil. */
export function siglaDoPais(local: string | null | undefined): string {
  const fim = (local || '').split(/[,(–/]|\s-\s/).at(-1)!.replace(')', '');
  return SIGLAS[semAcento(fim)] ?? 'BR';
}
