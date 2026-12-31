// Brasília não tem horário de verão desde 2019: o desvio é fixo. Contar no
// calendário daqui (e não no fuso do processo) faz servidor e navegador darem a
// mesma data.
const BRASILIA_MS = 3 * 3600000

/**
 * Soma (ou subtrai) meses sem estourar para o mês seguinte: 31/01 + 1 mês é 28/02,
 * não 03/03 como em `setMonth`.
 *
 * `ancora` é a data em que a assinatura começou. Sem ela, quem assinou no dia 31
 * passaria para o dia 28 em fevereiro e ficaria no 28 para sempre, com o plano
 * vencendo três dias antes de cada cobrança.
 */
export function somarMeses(data: Date, meses: number, ancora?: Date | string | null): Date {
  const local = new Date(data.getTime() - BRASILIA_MS)
  const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate()
  let dia = local.getUTCDate()
  if (ancora && dia === ultimoDia(local.getUTCFullYear(), local.getUTCMonth())) {
    const a = new Date(new Date(ancora).getTime() - BRASILIA_MS)
    if (!Number.isNaN(a.getTime())) dia = Math.max(dia, a.getUTCDate())
  }
  const alvo = new Date(local)
  alvo.setUTCDate(1)
  alvo.setUTCMonth(alvo.getUTCMonth() + meses)
  alvo.setUTCDate(Math.min(dia, ultimoDia(alvo.getUTCFullYear(), alvo.getUTCMonth())))
  return new Date(alvo.getTime() + BRASILIA_MS)
}

/** Soma ciclos de cobrança (mensal ou anual). */
export function somarCiclo(data: Date, ciclo: string | null | undefined, vezes = 1, ancora?: Date | string | null): Date {
  return somarMeses(data, (ciclo === 'annual' ? 12 : 1) * vezes, ancora)
}

interface CicloEmCurso {
  billing_cycle?: string | null
  current_period_end?: string | null
  current_period_start?: string | null
  credit_until?: string | null
  created_at?: string | null
}
/** Até quando vale o plano se a cobrança do próximo ciclo for paga agora. */
export function fimDoCicloPago(s: CicloEmCurso, agora = new Date()): Date {
  const ancora = s.credit_until || s.current_period_start || s.created_at
  const fim = somarCiclo(s.current_period_end ? new Date(s.current_period_end) : agora, s.billing_cycle, 1, ancora)
  // Pagou depois de um ciclo inteiro de atraso: o plano vale a partir de hoje.
  return fim.getTime() <= agora.getTime() ? somarCiclo(agora, s.billing_cycle, 1, ancora) : fim
}
