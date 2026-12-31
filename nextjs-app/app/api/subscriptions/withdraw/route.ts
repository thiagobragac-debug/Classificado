import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import type { GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { travarCobranca } from '@/lib/gateways/trava-de-cobranca'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { assinaturaADevolver, contratacao } from '@/lib/contas/desistencia'
import { desistenciasRecentes } from '@/lib/contas/desistencias-repetidas'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'

const TEXTOS = {
  pt: {
    naoAutorizado: 'Sessão expirada. Faça login novamente.',
    muitas: 'Muitas tentativas. Aguarde um momento.',
    interno: 'Não foi possível concluir agora. Tente de novo em alguns minutos ou escreva para contato@tauzeclass.com.br.',
    emAndamento: 'Já há uma operação em andamento no seu plano. Aguarde um minuto, confira o seu painel e tente de novo.',
    foraDoPrazo: 'Esta assinatura não está no prazo de 7 dias para desistência. Se tiver dúvida, escreva para contato@tauzeclass.com.br.',
    semPagamento: 'Ainda não há pagamento confirmado para devolver. Tente de novo em alguns minutos.',
    ok: 'Desistência confirmada. O valor pago será devolvido no mesmo cartão e o plano foi encerrado.',
  },
  es: {
    naoAutorizado: 'Sesión expirada. Inicia sesión nuevamente.',
    muitas: 'Demasiados intentos. Espera un momento.',
    interno: 'No fue posible completarlo ahora. Inténtalo de nuevo en unos minutos o escribe a contato@tauzeclass.com.br.',
    emAndamento: 'Ya hay una operación en curso en tu plan. Espera un minuto, revisa tu panel e inténtalo de nuevo.',
    foraDoPrazo: 'Esta suscripción no está en el plazo de 7 días para desistir. Si tienes dudas, escribe a contato@tauzeclass.com.br.',
    semPagamento: 'Todavía no hay un pago confirmado para devolver. Inténtalo de nuevo en unos minutos.',
    ok: 'Desistimiento confirmado. Lo que pagaste se devolverá a la misma tarjeta y el plan finalizó.',
  },
} as const

/** POST /api/subscriptions/withdraw: devolve o pagamento e encerra o plano (CDC, art. 49). */
export async function POST(req: Request) {
  const tx = TEXTOS[await getRequestLang()]
  let soltarTrava: (() => Promise<void>) | null = null
  try {
    const supabase = createAdminClient()
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
    const { data: { user }, error: erroLogin } = token ? await supabase.auth.getUser(token) : { data: { user: null }, error: null }
    if (erroLogin || !user) return NextResponse.json({ error: tx.naoAutorizado }, { status: 401 })
    if (!(await dentroDoLimiteFallback({ bucket: `subscriptions_withdraw_${user.id}`, limit: 5, logPrefix: 'subscriptions-withdraw' }))) {
      return NextResponse.json({ error: tx.muitas }, { status: 429 })
    }

    soltarTrava = await travarCobranca(supabase, user.id)
    if (!soltarTrava) return NextResponse.json({ error: tx.emAndamento }, { status: 409 })

    const { data: subs, error } = await supabase
      .from('subscriptions')
      .select('id, status, gateway, gateway_subscription_id, created_at, current_period_end, cancel_at_period_end, credit_until, credit_from, billing_cycle, plan_changed_event_created_at, updated_at')
      .eq('user_id', user.id)
      .in('status', ['active', 'cancelled'])
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw new Error(`falha ao ler as assinaturas: ${error.message}`)
    const todas = subs || []
    const sub = todas.map(s => assinaturaADevolver(s, todas)).find(s => !!s)
    if (!sub) return NextResponse.json({ error: tx.foraDoPrazo }, { status: 409 })

    const gateway = sub.gateway as GatewayName
    const adapter = montarAdapter(await getSettings(supabase), gateway)
    if (!adapter?.devolverPagamento) throw new Error(`gateway ${gateway} sem devolução configurada`)

    let devolucao
    try {
      devolucao = await adapter.devolverPagamento(sub.gateway_subscription_id, contratacao(sub).desde)
    } catch (err) {
      console.error(`[Desistência] devolução da sub ${sub.id} não confirmada:`, (err as Error | undefined)?.message || err)
      await logWebhookFailure(supabase, gateway, 'payment.refunded', 'withdraw_refund_failed', { subscriptionId: sub.id })
      return NextResponse.json({ error: tx.interno }, { status: 502 })
    }
    if (devolucao === 'nada_pago') return NextResponse.json({ error: tx.semPagamento }, { status: 409 })

    // O mesmo caminho do aviso de estorno do gateway: encerra a assinatura, para a
    // cobrança e tira o plano. Se falhar aqui, o aviso do gateway refaz.
    const r = await aplicarEventoPagamento({
      supabase, gateway, adapter,
      event: { type: 'payment.refunded', eventId: `desistencia_${sub.id}`, gatewaySubscriptionId: sub.gateway_subscription_id, desistencia: true, raw: null },
    })
    if (!r.ok) {
      console.error(`[Desistência] sub ${sub.id} devolvida, mas o encerramento falhou (HTTP ${r.status}).`)
      await logWebhookFailure(supabase, gateway, 'payment.refunded', 'withdraw_close_failed', { subscriptionId: sub.id })
    }
    // Nada é negado a quem repete: fica o registro, e o admin recebe por e-mail (pendencias_admin).
    const anteriores = desistenciasRecentes(todas.filter(s => s.id !== sub.id)).length
    if (anteriores > 0) await logWebhookFailure(supabase, gateway, 'payment.refunded', 'withdraw_repeated', { userId: user.id, anteriores })
    return NextResponse.json({ success: true, message: tx.ok })
  } catch (err) {
    console.error('[Desistência] Erro:', (err as Error | undefined)?.message || err)
    return NextResponse.json({ error: tx.interno }, { status: 500 })
  } finally {
    await soltarTrava?.()
  }
}
