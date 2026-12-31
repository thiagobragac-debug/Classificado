// Subir de plano: cobra agora só a diferença, proporcional aos dias que faltam no ciclo.
// Função pura: a tela e o servidor usam a mesma conta.
const DIAS_DO_CICLO = { monthly: 30, annual: 365 } as const
/** Abaixo disto não vale uma cobrança no cartão. */
export const MINIMO_DA_DIFERENCA = 1

/** Parte do ciclo que ainda falta, de 0 a 1. */
export function fracaoRestante(fimDoCiclo: string | null | undefined, ciclo: 'monthly' | 'annual', agora = Date.now()): number {
  if (!fimDoCiclo) return 0
  return Math.max(0, Math.min(1, (new Date(fimDoCiclo).getTime() - agora) / 86400000 / DIAS_DO_CICLO[ciclo]))
}

/**
 * O ciclo venceu e a assinatura segue ativa: a operadora já cobrou (ou está cobrando) a renovação pelo
 * preço atual, e o aviso ainda não chegou. Trocar de plano agora faria a pessoa pagar um e receber outro.
 */
export const renovacaoEmCurso = (s: { status?: string | null; gateway_subscription_id?: string | null; current_period_end?: string | null } | null | undefined, agora = Date.now()): boolean =>
  s?.status === 'active' && !!s.gateway_subscription_id && !!s.current_period_end && new Date(s.current_period_end).getTime() <= agora

/** precoNovo e pago são do ciclo inteiro; `pago` é o que saiu do cartão neste ciclo. */
export function diferencaDePlano(precoNovo: number, pago: number, fracao: number): number {
  const v = Math.round((precoNovo - pago) * fracao * 100) / 100
  return v >= MINIMO_DA_DIFERENCA ? v : 0
}

const NIVEL: Record<string, number> = { free: 0, pro: 1, premium: 2 }
export const nivelDoPlano = (nome: string | null | undefined): 'free' | 'pro' | 'premium' => {
  const n = String(nome || '').trim().toLowerCase()
  if (n.includes('premium')) return 'premium'
  // Só plano pago chega aqui por nome. Um nome novo ("Ouro") virava "free": a pessoa pagava, não
  // recebia, e o plano dela nunca vencia.
  return !n || n === 'free' || /\bgr[aá]tis\b/.test(n) || n.includes('gratuito') ? 'free' : 'pro'
}
/** O plano `novo` libera menos do que o que a pessoa já tem? */
export const desceDeNivel = (novo: string, atual: string | null | undefined) => NIVEL[nivelDoPlano(novo)] < NIVEL[nivelDoPlano(atual)]
/** O plano `novo` libera mais do que o que a pessoa já tem? */
export const sobeDeNivel = (novo: string, atual: string | null | undefined) => NIVEL[nivelDoPlano(novo)] > NIVEL[nivelDoPlano(atual)]
/**
 * Desistiu da descida marcada: a assinatura já aponta para o plano menor, mas o maior segue em uso e pago
 * até o fim do ciclo. Voltar só devolve o preço das próximas cobranças; nada é cobrado agora.
 */
export const voltaAoPlanoEmUso = (novo: string, daAssinatura: string, emUso: string | null | undefined) =>
  sobeDeNivel(novo, daAssinatura) && !sobeDeNivel(novo, emUso)
