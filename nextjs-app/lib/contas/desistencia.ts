// Desistência em 7 dias (CDC, art. 49): quem contratou pela internet recebe tudo de volta.
// Usado pela tela e pela rota, para o botão nunca prometer o que o servidor recusa.
import { somarCiclo } from '@/lib/datas/somar-meses'

const DIA = 86_400_000
const BRASILIA = 3 * 3_600_000
export const DIAS_DESISTENCIA = 7

export interface AssinaturaDesistencia {
  id?: string
  credit_from?: string | null
  status: string
  gateway: string | null
  gateway_subscription_id: string | null
  created_at: string
  current_period_end: string | null
  cancel_at_period_end?: boolean | null
  credit_until?: string | null
  billing_cycle?: string | null
  /** Quando a Stripe confirmou a última troca de plano paga (segundos). */
  plan_changed_event_created_at?: number | string | null
}

/** Último instante do prazo: não conta o dia da compra e vale até o fim do 7º dia, em Brasília. */
export function fimDoPrazoDeDesistencia(contratadaEm: string): Date {
  const diaDaCompra = Math.floor((new Date(contratadaEm).getTime() - BRASILIA) / DIA)
  return new Date((diaDaCompra + DIAS_DESISTENCIA + 1) * DIA + BRASILIA - 1)
}

/**
 * Início do ano contratado por quem trocou o mensal pelo anual na mesma assinatura (só a Stripe
 * faz isso): é uma compra nova, com 7 dias próprios. A troca reinicia o período, então o ano
 * começa no dia dela; uma subida de plano logo em seguida não tira o prazo.
 */
function trocaParaAnual(s: AssinaturaDesistencia): string | null {
  if (s.gateway !== 'stripe' || s.billing_cycle !== 'annual' || !s.plan_changed_event_created_at || !s.current_period_end) return null
  const inicio = somarCiclo(new Date(s.current_period_end), 'annual', -1)
  const dias = (Number(s.plan_changed_event_created_at) * 1000 - inicio.getTime()) / DIA
  return dias > -1 && dias < DIAS_DESISTENCIA + 1 && inicio.getTime() > new Date(s.created_at).getTime() + 60_000 ? inicio.toISOString() : null
}

/** De quando conta o prazo. `desde` = devolver só o que foi pago na troca; os meses anteriores já foram usados. */
export function contratacao(s: AssinaturaDesistencia, agora = new Date()): { em: string; desde?: string } {
  const troca = trocaParaAnual(s)
  if (!troca) return { em: s.created_at }
  return agora <= fimDoPrazoDeDesistencia(s.created_at) ? { em: troca } : { em: troca, desde: troca }
}

/** Quem já cancelou a renovação ainda pode desistir. Plano pago com dias do anterior não teve cobrança. */
export function podeDesistir(s: AssinaturaDesistencia, agora = new Date()): boolean {
  if (!devolvivel(s) || !vale(s, agora)) return false
  if (s.credit_until && new Date(s.credit_until) > agora) return false
  return agora <= fimDoPrazoDeDesistencia(contratacao(s, agora).em)
}

const devolvivel = (s: AssinaturaDesistencia) => !!s.gateway_subscription_id && ['stripe', 'pagarme'].includes(s.gateway || '')
const vale = (s: AssinaturaDesistencia, agora: Date) => !!s.current_period_end && new Date(s.current_period_end) > agora
  && (s.status === 'active' || (s.status === 'cancelled' && s.cancel_at_period_end === true))

/**
 * A assinatura cujo pagamento deve voltar quando se desiste de `s`. Normalmente é ela mesma. Se
 * `s` está sendo paga com os dias de outra (quem subiu de plano), é a que foi cobrada de fato:
 * trocar de plano não pode tirar os 7 dias de quem acabou de pagar.
 */
export function assinaturaADevolver<T extends AssinaturaDesistencia>(s: T, todas: T[], agora = new Date()): T | null {
  if (podeDesistir(s, agora)) return s
  if (!vale(s, agora) || !s.credit_until || new Date(s.credit_until) <= agora) return null
  let o: T | undefined = s
  for (let i = 0; i < 20; i++) {
    const origem: string | null | undefined = o.credit_from
    o = origem ? todas.find(x => x.id === origem) : undefined
    if (!o) return null
    const semCobranca = !!o.credit_until && !!o.current_period_end && new Date(o.current_period_end) <= new Date(o.credit_until)
    if (!semCobranca) return devolvivel(o) && agora <= fimDoPrazoDeDesistencia(contratacao(o, agora).em) ? o : null
  }
  return null
}
