const DIA = 86_400_000;

/**
 * Texto do tempo que falta para o leilão. Os segundos só aparecem nas últimas
 * 24 horas: antes disso, contar segundos não ajuda ninguém.
 */
export function tempoAteLeilao(faltaMs: number, lang: string): string {
  const es = lang === 'es';
  if (faltaMs <= 0) return es ? 'Comenzando…' : 'Iniciando…';
  if (faltaMs >= DIA) {
    const dias = Math.floor(faltaMs / DIA);
    const numero = dias.toLocaleString(es ? 'es-AR' : 'pt-BR');
    if (dias === 1) return es ? 'Falta 1 día' : 'Falta 1 dia';
    return es ? `Faltan ${numero} días` : `Faltam ${numero} dias`;
  }
  const s = Math.floor(faltaMs / 1000);
  const dois = (n: number) => String(n).padStart(2, '0');
  const horas = Math.floor(s / 3600);
  const resto = `${dois(Math.floor((s % 3600) / 60))}min ${dois(s % 60)}s`;
  return `${es ? 'Comienza en' : 'Começa em'} ${horas > 0 ? `${horas}h ` : ''}${resto}`;
}
