import type { Barra } from '../_components/GraficoDeBarras'

export interface DiaDeAcesso { dia: string; visitas: number; pessoas: number }

// 'AAAA-MM-DD' lido como dia do calendário, sem virar a véspera por causa do fuso.
const data = (dia: string) => { const [a, m, d] = dia.split('-').map(Number); return new Date(a, m - 1, d) }
const curto = (dia: string) => data(dia).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })

/** Até 30 dias, uma barra por dia. Acima disso, uma por semana (a última termina hoje): 180 barras não cabem no celular. */
export function barrasPorDia(dias: DiaDeAcesso[]): Barra[] {
  if (dias.length <= 30) return dias.map(d => ({
    nome: data(d.dia).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }),
    curto: curto(d.dia), valor: d.visitas, detalhe: `${d.pessoas} ${d.pessoas === 1 ? 'pessoa' : 'pessoas'}`,
  }))
  const semanas: Barra[] = []
  for (let fim = dias.length; fim > 0; fim -= 7) {
    const s = dias.slice(Math.max(0, fim - 7), fim)
    semanas.unshift({ nome: `${curto(s[0].dia)} a ${curto(s.at(-1)!.dia)}`, curto: curto(s[0].dia), valor: s.reduce((t, d) => t + d.visitas, 0) })
  }
  return semanas
}

export const barrasPorHora = (horas: number[]): Barra[] => horas.map((valor, h) => ({ nome: `das ${h}h às ${h + 1}h`, curto: `${h}h`, valor }))
