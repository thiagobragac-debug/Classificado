const HORA = 3600000

/**
 * Hora em que o banco encerra o leilão sozinho (mesma conta de advance_scheduled_auctions):
 * no término informado ou, sem ele, 48 h depois do início.
 */
export function encerraSozinhoEm(l: { date: string; ends_at?: string | null }): Date {
  return l.ends_at ? new Date(l.ends_at) : new Date(new Date(l.date).getTime() + 48 * HORA)
}

/** Voltar este leilão ao ar sem novo término não adianta: a rotina o encerra em minutos. */
export const precisaDeNovoTermino = (l: { date: string; ends_at?: string | null }, novoStatus: string, agora = new Date()) =>
  ['scheduled', 'live'].includes(novoStatus) && encerraSozinhoEm(l) <= agora

/** Data no formato do campo datetime-local, no horário do computador. */
export function paraCampoDeData(data: Date | string): string {
  const d = new Date(data)
  const dois = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}`
}
