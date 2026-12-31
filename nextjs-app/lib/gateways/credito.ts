import type { createAdminClient } from '@/lib/supabase-admin'
import { reavaliarCotaAnuncios } from './ad-quota-grace'
import { logWebhookFailure } from './webhook-failure-log'
import { desceDeNivel, nivelDoPlano } from '@/lib/pricing/diferenca-de-plano'
import { enviarSemBloquear, idiomaPorPais, montarEmailDiasExtras } from '@/lib/emails/subscription-emails'

// Dias já pagos que viram dias do plano novo (decisão do dono, 26/12/2026).
//
// O plano novo vale na hora, usa primeiro os dias que o cliente já pagou, e a
// primeira cobrança só acontece quando eles acabam. A conversão é por VALOR:
// 20 dias do PRO não podem virar 20 dias do Premium. Sem subir de nível é um para
// um, mesmo mudando de mensal para anual: a pessoa já tem o plano até aquela data.
//
// A cobrança é adiada na CRIAÇÃO da assinatura (trial_end na Stripe, start_at na
// Pagar.me). Adiar depois de cobrar não serve: a Pagar.me recusa mudar a data de
// um período já faturado (412, conferido na loja de teste).

type Supabase = ReturnType<typeof createAdminClient>
const DIA = 86400000
const DIAS_DO_CICLO = { monthly: 30, annual: 365 } as const
// Limite da Stripe para trial_end (2 anos), com folga.
const MAX_DIAS = 725

const ciclo = (c: unknown): 'monthly' | 'annual' => (c === 'annual' ? 'annual' : 'monthly')

export interface AssinaturaOrigem {
  id: string
  plan: string
  price: number | string | null
  paid_price?: number | string | null
  currency: string | null
  billing_cycle: string | null
  created_at?: string | null
  gateway_subscription_id: string | null
  current_period_end: string | null
  credit_days?: number | null
  credit_value?: number | string | null
  credit_until?: string | null
}

export interface Credito {
  origem: string
  planoOrigem: string
  /** Dias que o cliente recebe no plano novo. */
  dias: number
  valor: number
  /** Fim dos dias trazidos = data da primeira cobrança. */
  ate: Date
}

export interface PlanoAlvo {
  nome: string
  ciclo: 'monthly' | 'annual'
  moeda: string
  /** Preço vigente do ciclo, sem cupom: um cupom não pode multiplicar os dias. */
  preco: number
  /** Igual ou menor que o plano em uso: os dias já são dela, então um dia vale um dia. */
  semSubir?: boolean
  /** Continuar pago o plano que hoje é de graça (cupom de 100%): os dias grátis que faltam ficam. */
  continuaGratis?: boolean
}

/** A assinatura ainda está usando os dias trazidos de outra (nada foi cobrado nela)? */
export function emCredito(s: { current_period_end?: string | null; credit_until?: string | null } | null | undefined): boolean {
  return !!s?.credit_until && !!s.current_period_end &&
    new Date(s.current_period_end).getTime() <= new Date(s.credit_until).getTime()
}

/** Mês grátis do cupom de 100%, ainda valendo: a operadora não conhece essa assinatura e nada foi pago. */
export const gratisPorCupom = (s: { status?: string | null; plan: string; price?: number | string | null; gateway_subscription_id?: string | null } | null | undefined, planoNovo: string) =>
  !!s && s.status === 'active' && s.plan === planoNovo && !s.gateway_subscription_id && Number(s.price ?? 1) <= 0

/** Quanto vale, em dinheiro, o tempo que falta de uma assinatura. */
function valorRestante(s: AssinaturaOrigem, agora: number): number {
  const dias = (new Date(s.current_period_end!).getTime() - agora) / DIA
  if (dias <= 0) return 0
  if (emCredito(s)) {
    // Sobre o período REAL do crédito, não sobre `credit_days` (inteiro, arredondado
    // para baixo): com ele, os dias que sobravam do arredondamento faziam o valor não
    // cair, e trocar de plano todo dia dava plano pago sem fim (29/12/2026).
    const real = s.created_at ? (new Date(s.credit_until!).getTime() - new Date(s.created_at).getTime()) / DIA : 0
    const total = Math.max(1, Number(s.credit_days || 1), real)
    return Number(s.credit_value || 0) * Math.min(1, dias / total)
  }
  if (!s.gateway_subscription_id) return 0 // cupom de 100%: nada foi pago
  return (Number(s.paid_price ?? s.price ?? 0) * dias) / DIAS_DO_CICLO[ciclo(s.billing_cycle)]
}

export function calcularCredito(s: AssinaturaOrigem, alvo: PlanoAlvo, agora = Date.now()): Credito | null {
  if (!s.current_period_end || !(alvo.preco > 0)) return null
  if ((s.currency || 'BRL') !== alvo.moeda) return null // sem câmbio: não há conversão justa
  const valor = valorRestante(s, agora)
  const mesmoPlano = s.plan === alvo.nome
  // Dias grátis já trazidos para uma assinatura paga (crédito sem valor) seguem valendo no mesmo plano.
  const diasGratis = alvo.continuaGratis || (emCredito(s) && Number(s.credit_value || 0) === 0)
  if (!(valor > 0) && !(mesmoPlano && diasGratis)) return null
  const dias = mesmoPlano || alvo.semSubir
    ? (new Date(s.current_period_end).getTime() - agora) / DIA
    : (valor * DIAS_DO_CICLO[alvo.ciclo]) / alvo.preco
  if (dias < 1) return null
  // A Pagar.me só guarda o DIA do início. Os dias vão até o fim desse dia (UTC, 20:59
  // em Brasília: a mesma data nos dois), para o plano não cair enquanto a cobrança
  // do dia ainda não saiu.
  const ate = new Date(Math.floor((agora + Math.min(dias, MAX_DIAS) * DIA) / DIA) * DIA + DIA - 1000)
  return {
    origem: s.id, planoOrigem: s.plan, ate,
    dias: Math.floor((ate.getTime() - agora) / DIA),
    valor: Math.round(valor * 100) / 100,
  }
}

/**
 * Dias que o cliente pode levar para o plano novo: os da assinatura atual ou, sem
 * ela, os de uma que ele cancelou e ainda não venceu. Lança em erro de banco: quem
 * chama não pode cobrar sem saber se havia dias a usar.
 */
export async function buscarCredito(supabase: Supabase, userId: string, alvo: PlanoAlvo, assinaturaAtualId?: string | null): Promise<Credito | null> {
  let q = supabase
    .from('subscriptions')
    .select('id, plan, price, paid_price, currency, billing_cycle, gateway_subscription_id, current_period_end, created_at, credit_days, credit_value, credit_until')
    .eq('user_id', userId)
    .gt('current_period_end', new Date().toISOString())
  // Cancelada com cancel_at_period_end=false foi substituída ou estornada: não sobra nada nela.
  q = assinaturaAtualId ? q.eq('id', assinaturaAtualId) : q.eq('status', 'cancelled').eq('cancel_at_period_end', true)
  const { data, error } = await q
  if (error) throw new Error(`falha ao buscar dias já pagos: ${error.message}`)

  const creditos = ((data || []) as AssinaturaOrigem[])
    .map(s => calcularCredito(s, alvo))
    .filter((c): c is Credito => !!c)
    .sort((a, b) => b.valor - a.valor)
  if (creditos.length === 0) return null

  const { data: usos, error: usosErr } = await supabase
    .from('subscriptions')
    .select('credit_from')
    .in('credit_from', creditos.map(c => c.origem))
    .not('current_period_end', 'is', null)
  if (usosErr) throw new Error(`falha ao conferir dias já usados: ${usosErr.message}`)
  const usados = new Set((usos || []).map((u: { credit_from: string | null }) => u.credit_from))
  return creditos.find(c => !usados.has(c.origem)) || null
}

/** Solta os dias presos a uma tentativa que expirou sem nunca valer. */
export async function liberarCreditoDeTentativa(supabase: Supabase, origem: string) {
  const { error } = await supabase
    .from('subscriptions')
    .update({ credit_from: null })
    .eq('credit_from', origem)
    .eq('status', 'expired')
    .is('current_period_end', null)
  if (error) throw new Error(`falha ao liberar dias: ${error.message}`)
}

/**
 * Libera o plano de uma assinatura cuja primeira cobrança foi adiada. Usado pelo
 * checkout e pela rotina diária (se o checkout caiu no meio). Devolve false se a
 * linha não podia ser ativada (já ativa, ou sem dias).
 */
export async function ativarPorCredito(supabase: Supabase, subId: string): Promise<boolean> {
  const { data: sub, error: lerErr } = await supabase.from('subscriptions').select('*').eq('id', subId).maybeSingle()
  if (lerErr) throw new Error(lerErr.message)
  if (!sub?.credit_from || !sub.credit_until || new Date(sub.credit_until).getTime() <= Date.now()) return false

  // Quem desce fica no plano atual até a primeira cobrança do menor, que faz a troca
  // (aplicar-evento.ts). Aqui só a validade é estendida até lá.
  const { data: acesso, error: acessoErr } = await supabase.from('user_secrets').select('plan').eq('id', sub.user_id).maybeSingle()
  if (acessoErr) throw new Error(acessoErr.message)
  const desce = desceDeNivel(sub.plan, acesso?.plan)

  const { data: ativada, error } = await supabase
    .from('subscriptions')
    .update({ status: 'active', current_period_end: sub.credit_until, updated_at: new Date().toISOString() })
    .eq('id', subId).in('status', ['pending', 'expired']).is('current_period_end', null)
    .select('id')
  if (error) throw new Error(error.message)
  if (!ativada?.length) return false

  const { data: plano } = await supabase.from('plans').select('id').eq('name', sub.plan).maybeSingle()
  const gravar = async () => {
    const [a, b] = [
      await supabase.from('profiles').update({ subscription_status: 'active', plan_expires_at: sub.credit_until }).eq('id', sub.user_id),
      desce ? { error: null } : await supabase.from('user_secrets').update({ plan: nivelDoPlano(sub.plan), plan_id: plano?.id || null }).eq('id', sub.user_id),
    ]
    return a.error || b.error
  }
  const falha = (await gravar()) && (await gravar())
  if (falha) {
    console.error(`[Credito] Plano NÃO liberado para a sub ${subId}:`, falha.message)
    await logWebhookFailure(supabase, sub.gateway, undefined, 'entitlement_update_failed', { subscriptionId: subId })
  }
  if (!desce) await reavaliarCotaAnuncios(supabase, sub.user_id, plano?.id)

  try {
    const [{ data: conta }, { data: perfil }] = await Promise.all([
      supabase.auth.admin.getUserById(sub.user_id),
      supabase.from('profiles').select('country').eq('id', sub.user_id).maybeSingle(),
    ])
    if (conta?.user?.email) {
      await enviarSemBloquear(conta.user.email, montarEmailDiasExtras({
        plano: sub.plan, ciclo: ciclo(sub.billing_cycle), dias: Number(sub.credit_days), valor: Number(sub.price),
        moeda: sub.currency || 'BRL', dataCobranca: new Date(sub.credit_until), idioma: idiomaPorPais(perfil?.country), planoMenor: desce,
      }, 'confirmacao'), `dias extras da assinatura ${subId}`)
    }
  } catch (err) {
    console.warn(`[Credito] E-mail não enviado para a sub ${subId}: ${(err as Error | undefined)?.message || err}`)
  }
  return true
}
