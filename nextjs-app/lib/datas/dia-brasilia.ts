/**
 * O dia de uma cobrança ou vencimento, sempre no horário de Brasília. No horário do aparelho, quem está em
 * Mato Grosso, Amazonas ou Acre via um dia antes quando a cobrança cai entre 0h e 2h.
 */
export function diaEmBrasilia(quando: string | Date, lang: string, formato: Intl.DateTimeFormatOptions = {}): string {
  return new Date(quando).toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { ...formato, timeZone: 'America/Sao_Paulo' })
}
