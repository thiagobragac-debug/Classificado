import type { createAdminClient } from '@/lib/supabase-admin'
import type { GatewayAdapter, GatewayName } from '@/lib/gateways'
import { montarAdapter } from './montar-adapter'
import { aplicarEventoPagamento } from './webhook-handler'
import { ativarPorCredito } from './credito'
import { devolverCupomDaCompra } from './cupom-devolucao'
import { logWebhookFailure } from './webhook-failure-log'
import { encerrarSemConfirmacao } from '@/lib/contas/compra-sem-confirmacao'

type Supabase = ReturnType<typeof createAdminClient>

export type Conferencia =
  | { estado: 'ativada' | 'ignorada' | 'falha' }
  // gatewaySubscriptionId null = a compra nunca chegou a existir no gateway.
  | { estado: 'nao_pago'; gatewaySubscriptionId: string | null }
  // Resposta do gateway perdida e ele não permite procurar a compra.
  | { estado: 'sem_busca' }
  | { estado: 'duvida'; motivo: string }

/**
 * Pergunta ao gateway se uma compra que nunca foi ativada chegou a ser paga e, se
 * foi, libera o plano pelo MESMO caminho do webhook. Usada pela rotina diária e
 * pelo checkout, para o cliente não pagar de novo o que já pagou.
 */
export interface CompraPendente { id: string; user_id: string; status: string; gateway_subscription_id: string | null; created_at: string }

export async function conferirCompra(
  supabase: Supabase, gateway: GatewayName, adapter: GatewayAdapter | null,
  sub: CompraPendente,
): Promise<Conferencia> {
  if (!adapter) return { estado: 'duvida', motivo: `Gateway '${gateway}' sem credenciais configuradas` }
  try {
    let noGateway = sub.gateway_subscription_id
    if (!noGateway) {
      // A resposta da criação se perdeu: a assinatura pode existir e ter sido cobrada.
      if (!adapter.localizarAssinatura) return { estado: 'sem_busca' }
      noGateway = await adapter.localizarAssinatura(sub.id, sub.created_at)
      if (!noGateway) return { estado: 'nao_pago', gatewaySubscriptionId: null }
      const { error } = await supabase.from('subscriptions')
        .update({ gateway_subscription_id: noGateway }).eq('id', sub.id).is('gateway_subscription_id', null)
      if (error) throw new Error(`falha ao gravar a assinatura encontrada: ${error.message}`)
    }
    const r = await adapter.consultarPagamento(noGateway)
    if (r.situacao === 'desconhecido') return { estado: 'duvida', motivo: r.motivo }
    if (r.situacao === 'pago' || r.situacao === 'agendada') {
      // Conta bloqueada ou excluída não recebe plano, e a pessoa não entra para cancelar.
      const { data: conta, error } = await supabase.from('user_secrets').select('is_blocked').eq('id', sub.user_id).maybeSingle()
      if (error) throw new Error(`falha ao ler a conta: ${error.message}`)
      if (conta?.is_blocked) {
        await encerrarSemConfirmacao(supabase, adapter, { ...sub, gateway, gateway_subscription_id: noGateway })
        return { estado: 'ignorada' }
      }
    }
    if (r.situacao === 'pago') {
      const resposta = await aplicarEventoPagamento({
        supabase, gateway, adapter,
        event: { type: 'subscription.activated', eventId: '', paymentId: r.paymentId, gatewaySubscriptionId: noGateway, raw: null },
      })
      const corpo = await resposta.json().catch(() => ({}))
      if (!resposta.ok) return { estado: 'falha' }
      if (corpo.ignored) return { estado: 'ignorada' }
    } else if (!(r.situacao === 'agendada' && await ativarPorCredito(supabase, sub.id))) {
      return { estado: 'nao_pago', gatewaySubscriptionId: noGateway }
    }
    console.warn(`[Conferencia] ${sub.id}: compra confirmada no gateway sem webhook -- plano ativado.`)
    await logWebhookFailure(supabase, gateway, 'subscription.activated', 'activated_by_reconciliation', { subscriptionId: sub.id })
    return { estado: 'ativada' }
  } catch (err) {
    return { estado: 'duvida', motivo: err instanceof Error ? err.message : String(err) }
  }
}

const MIN = 60000
const DIA = 86400000

/**
 * Antes de uma compra nova: há outra, recente, cujo aviso de pagamento se perdeu?
 *  'ativada'    -> era paga; o plano foi liberado e nada mais deve ser cobrado;
 *  'aguardar'   -> não deu para saber; cobrar agora poderia ser cobrar duas vezes;
 *  null         -> pode seguir. A não paga foi encerrada no gateway, para não ser
 *                  cobrada depois, quando o cliente já tiver outra.
 */
export async function resolverComprasAnteriores(
  supabase: Supabase, settings: Record<string, string>, userId: string, checkoutId: string,
): Promise<{ resultado: 'ativada'; plano: string } | { resultado: 'aguardar' } | null> {
  const agora = Date.now()
  const { data, error } = await supabase
    .from('subscriptions')
    .select('id, user_id, plan, status, gateway, gateway_subscription_id, created_at')
    .eq('user_id', userId)
    .neq('id', checkoutId)
    .in('status', ['pending', 'expired'])
    .is('current_period_end', null)
    .gt('created_at', new Date(agora - 7 * DIA).toISOString())
    .order('created_at', { ascending: false })
    .limit(5)
  if (error) throw new Error(`falha ao procurar compras anteriores: ${error.message}`)

  let aguardar = false
  for (const sub of data || []) {
    const gateway = sub.gateway as GatewayName
    const adapter = montarAdapter(settings, gateway)
    const idade = agora - new Date(sub.created_at).getTime()
    // Outra compra em curso neste instante (clique duplo): o lock do checkout a barra.
    if (!sub.gateway_subscription_id && sub.status === 'pending' && idade < 2 * MIN) continue
    const r = await conferirCompra(supabase, gateway, adapter, sub as CompraPendente)
    if (r.estado === 'ativada') return { resultado: 'ativada', plano: sub.plan }
    if (r.estado === 'duvida' || r.estado === 'falha') {
      console.warn(`[Conferencia] ${sub.id}: compra anterior sem resposta certa${r.estado === 'duvida' ? ` (${r.motivo})` : ''}.`)
      // Passado um dia, a dúvida não prende mais o cliente: a rotina diária segue conferindo.
      if (idade < DIA) aguardar = true
      continue
    }
    // Recente demais: a cobrança ainda pode estar sendo processada.
    if (r.estado !== 'nao_pago' || idade < 15 * MIN) continue
    if (!r.gatewaySubscriptionId && sub.status === 'expired') continue // já encerrada, nada a cancelar
    const { data: minha, error: e } = await supabase.from('subscriptions')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', sub.id).eq('status', sub.status).is('current_period_end', null).select('id')
    if (e || !minha?.length) continue
    try {
      if (r.gatewaySubscriptionId) await adapter!.cancelSubscription(r.gatewaySubscriptionId)
      await devolverCupomDaCompra(supabase, sub.id)
    } catch (err) {
      console.error(`[Conferencia] ${sub.id}: compra não paga continua aberta no gateway:`, err instanceof Error ? err.message : err)
    }
  }
  return aguardar ? { resultado: 'aguardar' } : null
}
