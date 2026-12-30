const HORA = 3600000

/**
 * Fim do leilão para agenda e buscadores. Sem término informado, estima 4 horas; o
 * banco só encerra sozinho 48 h depois do início (advance_scheduled_auctions).
 */
export function fimDoLeilao(l: { date: string; ends_at?: string | null }): Date {
  return l.ends_at ? new Date(l.ends_at) : new Date(new Date(l.date).getTime() + 4 * HORA)
}

/** "14 de dezembro de 2030, às 22h30" / "14 de diciembre de 2030, a las 22:30". */
export function terminoPorExtenso(endsAt: string | null | undefined, lang: string): string | null {
  if (!endsAt) return null
  const d = new Date(endsAt)
  const fuso = { timeZone: 'America/Sao_Paulo' } as const
  const [h, m] = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', ...fuso }).split(':')
  const dia = d.toLocaleDateString(lang === 'es' ? 'es-AR' : 'pt-BR', { dateStyle: 'long', ...fuso })
  return lang === 'es' ? `Termina el ${dia}, a las ${h}:${m} (Brasilia)` : `Termina em ${dia}, às ${h}h${m === '00' ? '' : m} (Brasília)`
}
