/** Dia (AAAA-MM-DD, "a partir de") ou mês (AAAA-MM) escolhido, no horário de Brasília e não no do servidor. */
export function periodoDoFiltro(valor: string | undefined): { de?: string; ate?: string } {
  const m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(valor || '');
  if (!m) return {};
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined];
  if (mes < 1 || mes > 12 || (dia !== undefined && (dia < 1 || dia > 31))) return {};
  const inicioDoDia = (a: number, mesBase1: number, d: number) => new Date(Date.UTC(a, mesBase1 - 1, d, 3)).toISOString();
  return dia ? { de: inicioDoDia(ano, mes, dia) } : { de: inicioDoDia(ano, mes, 1), ate: inicioDoDia(ano, mes + 1, 1) };
}

const GRUPO: Record<string, number> = { live: 0, scheduled: 1 };

/** Ao vivo, depois os próximos (o mais perto primeiro), depois os que já passaram (o mais recente primeiro). */
export function ordenarLeiloes<T extends { status?: string | null; date: string }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const ga = GRUPO[a.status || ''] ?? 2, gb = GRUPO[b.status || ''] ?? 2;
    const dif = new Date(a.date).getTime() - new Date(b.date).getTime();
    return ga - gb || (ga === 2 ? -dif : dif);
  });
}
