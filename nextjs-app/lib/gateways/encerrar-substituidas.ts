import { getSettings, type createAdminClient } from '@/lib/supabase-admin'
import { idNaOperadora, precisaProcurar } from './id-na-operadora'
import { montarAdapter } from './montar-adapter'
import { logWebhookFailure } from './webhook-failure-log'

type Supabase = ReturnType<typeof createAdminClient>
type Nova = { id: string; user_id: string; created_at: string; gateway: string }

/**
 * Uma assinatura foi paga e vale: as anteriores do mesmo cliente não podem continuar
 * cobrando. Inclui a vencida aqui dentro que ainda pode estar viva no gateway. Nunca
 * lança: o que falhar fica em webhook_failures e a rotina diária tenta de novo.
 * Devolve quantas seguem podendo cobrar.
 */
export async function encerrarSubstituidas({ supabase, sub, tipo }: { supabase: Supabase; sub: Nova; tipo?: string }): Promise<number> {
  let falhas = 0
  try {
    const { data, error } = await supabase
      .from('subscriptions')
      .select('id, status, gateway, gateway_subscription_id, price, created_at, cancel_at_period_end, current_period_end')
      .eq('user_id', sub.user_id)
      .neq('id', sub.id)
      .in('status', ['active', 'past_due', 'expired'])
      .lt('created_at', sub.created_at)
      .limit(50)
    if (error) throw error
    // Vencida: só a que chegou a valer e que o gateway não deu por encerrada.
    const antigas = (data || []).filter(a => a.status !== 'expired' || ((a.gateway_subscription_id || precisaProcurar(a)) && a.current_period_end && a.cancel_at_period_end !== true))
    if (!antigas.length) return 0
    const settings = await getSettings(supabase)
    for (const antiga of antigas) {
      try {
        if (antiga.gateway_subscription_id || precisaProcurar(antiga)) {
          const a = montarAdapter(settings, antiga.gateway)
          if (!a) throw new Error(`Gateway '${antiga.gateway}' sem credenciais configuradas`)
          const id = await idNaOperadora(a, antiga)
          if (id) await a.cancelSubscription(id)
        }
        const { error: e } = await supabase.from('subscriptions').update({
          status: 'cancelled', cancel_at_period_end: false, promo_first_cycle_pending: false, promo_full_price: null,
          updated_at: new Date().toISOString(),
        }).eq('id', antiga.id).eq('status', antiga.status)
        if (e) throw e
      } catch (err) {
        falhas++
        console.error(`[Substituidas:${sub.gateway}] Assinatura ${antiga.id}, substituída por ${sub.id}, pode continuar cobrando:`, (err as Error | undefined)?.message || err)
        await logWebhookFailure(supabase, sub.gateway, tipo, 'replaced_subscription_cancel_failed', { subscriptionId: antiga.id })
      }
    }
  } catch (err) {
    falhas++
    console.error(`[Substituidas:${sub.gateway}] Falha ao procurar assinaturas substituídas por ${sub.id}:`, (err as Error | undefined)?.message || err)
    await logWebhookFailure(supabase, sub.gateway, tipo, 'replaced_subscription_cancel_failed', { subscriptionId: sub.id })
  }
  return falhas
}

/**
 * Rotina diária: a troca de plano cancela a assinatura antiga na hora, mas se o
 * gateway estiver fora do ar nesse instante o cliente seguia pagando as duas.
 */
export async function encerrarDuplicadas(supabase: Supabase): Promise<{ clientes: number; falhas: number }> {
  const saida = { clientes: 0, falhas: 0 }
  const { data: ativas, error } = await supabase
    .from('subscriptions')
    .select('id, user_id, created_at, gateway')
    .eq('status', 'active')
    .gt('current_period_end', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(`falha ao ler assinaturas ativas: ${error.message}`)
  const vistos = new Set<string>()
  const atuais = (ativas || []).filter(s => !vistos.has(s.user_id) && vistos.add(s.user_id)) as Nova[]
  for (let i = 0; i < atuais.length; i += 100) {
    const grupo = atuais.slice(i, i + 100)
    const { data: outras, error: e } = await supabase
      .from('subscriptions')
      .select('user_id, created_at')
      .in('user_id', grupo.map(s => s.user_id))
      .in('status', ['active', 'past_due', 'expired'])
      .not('current_period_end', 'is', null)
    if (e) throw new Error(`falha ao ler assinaturas anteriores: ${e.message}`)
    for (const s of grupo) {
      if (!outras?.some(o => o.user_id === s.user_id && o.created_at < s.created_at)) continue
      saida.clientes++
      saida.falhas += await encerrarSubstituidas({ supabase, sub: s, tipo: 'rotina_diaria' })
    }
  }
  return saida
}
