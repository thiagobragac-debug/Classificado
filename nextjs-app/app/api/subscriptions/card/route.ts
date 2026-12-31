import { NextResponse } from 'next/server'
import { fimDoCicloPago, somarCiclo } from '@/lib/datas/somar-meses'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import type { BillingAddress, GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { encerrarLocalmente } from '@/lib/gateways/resgate-renovacao'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { assinaturaParaTrocarCartao } from '@/lib/contas/assinatura-vencida'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'

const TEXTOS = {
  pt: {
    unauthorized: 'Sessão expirada. Entre de novo para continuar.',
    tooMany: 'Muitas tentativas. Aguarde um momento.',
    invalid: 'Confira os dados do cartão e tente novamente.',
    noSub: 'Você não tem uma assinatura com cartão para trocar.',
    ended: 'Esta assinatura já foi encerrada pela operadora. Assine de novo para voltar ao plano.',
    unsupported: 'A troca de cartão não está disponível agora. Fale com o suporte.',
    changed: 'O valor em atraso mudou. Confira o novo valor e confirme de novo.',
    declined: 'O cartão não foi aceito. Confira os dados ou use outro cartão. O cartão anterior continua cadastrado.',
    chargeDeclined: 'O cartão novo foi cadastrado, mas a cobrança em atraso foi recusada. Tente outro cartão.',
    failed: 'Não conseguimos trocar o cartão agora. Tente novamente em alguns minutos.',
    chargeUnknown: 'O cartão novo foi cadastrado, mas ainda não temos a confirmação da cobrança em atraso. Aguarde alguns minutos e confira aqui antes de tentar de novo.',
    ok: 'Cartão trocado. As próximas cobranças serão feitas nele.',
    okPaid: 'Cartão trocado e pagamento confirmado. Sua assinatura está em dia.',
    okPending: 'Cartão trocado. A cobrança em atraso está sendo processada.',
  },
  es: {
    unauthorized: 'Sesión expirada. Inicia sesión de nuevo para continuar.',
    tooMany: 'Demasiados intentos. Espera un momento.',
    invalid: 'Revisa los datos de la tarjeta e inténtalo de nuevo.',
    noSub: 'No tienes una suscripción con tarjeta para cambiar.',
    ended: 'El procesador de pagos ya cerró esta suscripción. Suscríbete de nuevo para volver al plan.',
    unsupported: 'El cambio de tarjeta no está disponible ahora. Contacta al soporte.',
    changed: 'El valor atrasado cambió. Revisa el nuevo valor y confirma otra vez.',
    declined: 'La tarjeta no fue aceptada. Revisa los datos o usa otra tarjeta. La tarjeta anterior sigue registrada.',
    chargeDeclined: 'La tarjeta nueva quedó registrada, pero el cobro atrasado fue rechazado. Prueba con otra tarjeta.',
    failed: 'No pudimos cambiar la tarjeta ahora. Inténtalo de nuevo en unos minutos.',
    chargeUnknown: 'La tarjeta nueva quedó registrada, pero aún no tenemos la confirmación del cobro atrasado. Espera unos minutos y revisa aquí antes de intentar de nuevo.',
    ok: 'Tarjeta cambiada. Los próximos cobros se harán en ella.',
    okPaid: 'Tarjeta cambiada y pago confirmado. Tu suscripción está al día.',
    okPending: 'Tarjeta cambiada. El cobro atrasado se está procesando.',
  },
} as const

/**
 * POST /api/subscriptions/card — troca o cartão da assinatura sem cancelá-la.
 *  { acao: 'iniciar' }                      -> chave pública do gateway e o valor em atraso, se houver
 *  { acao: 'trocar', token, valorAtraso }   -> troca; havendo atraso, cobra no cartão novo
 * valorAtraso é o que a tela mostrou: nada é cobrado sem o cliente ter visto o valor.
 */
export async function POST(req: Request) {
  const tx = TEXTOS[await getRequestLang()]
  const erro = (mensagem: string, status: number, code?: string) => NextResponse.json({ error: mensagem, ...(code ? { code } : {}) }, { status })
  try {
    const supabase = createAdminClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser((req.headers.get('Authorization') || '').replace('Bearer ', ''))
    if (authError || !user) return erro(tx.unauthorized, 401)
    // Teto baixo: testar cartões roubados em série é o abuso clássico desta tela.
    if (!(await dentroDoLimiteFallback({ bucket: `subscriptions_card_${user.id}`, limit: 10, windowSeconds: 600, logPrefix: 'subscriptions-card' }))) return erro(tx.tooMany, 429)

    const body = await lerJsonLimitado(req)
    const { data: linhas, error } = await supabase
      .from('subscriptions')
      .select('id, user_id, gateway, gateway_subscription_id, status, cancel_at_period_end, billing_cycle, current_period_start, current_period_end, credit_until, created_at')
      .eq('user_id', user.id)
      .in('status', ['active', 'past_due', 'expired', 'pending'])
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) throw new Error(error.message)
    const sub = assinaturaParaTrocarCartao(linhas || [])
    if (!sub?.gateway_subscription_id) return erro(tx.noSub, 404)

    const gateway = sub.gateway as GatewayName
    const settings = await getSettings(supabase)
    const adapter = montarAdapter(settings, gateway)
    if (!adapter?.trocarCartao || !adapter.consultarCobranca || !adapter.cobrarAtraso) return erro(tx.unsupported, 503)

    const cobranca = await adapter.consultarCobranca(sub.gateway_subscription_id)
    if (cobranca.encerrada) {
      await encerrarLocalmente(supabase, sub.id)
      return erro(tx.ended, 409, 'assinatura_encerrada')
    }
    // Em dia aqui e recusada lá (aviso ainda a caminho) também conta: a tela mostra o valor.
    const atraso = cobranca.atraso

    if (body?.acao === 'iniciar') {
      const publicKey = settings[gateway === 'stripe' ? 'stripe_pub_key' : 'pagarme_pub_key'] || ''
      if (!publicKey) return erro(tx.unsupported, 503)
      let clientSecret = ''
      if (gateway === 'stripe') {
        const r = await fetch('https://api.stripe.com/v1/setup_intents', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${settings['stripe_secret_key']}`, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'usage=off_session',
        })
        if (!r.ok) throw new Error(`Stripe setup_intents: ${await r.text()}`)
        clientSecret = (await r.json()).client_secret
      }
      return NextResponse.json({ gateway, publicKey, clientSecret, atraso: atraso && {
          valor: atraso.valor, moeda: atraso.moeda,
          // Vencida recomeça hoje; em atraso, o pagamento é do ciclo que já começou (aplicar-evento.ts).
          // Vencida: na Pagar.me o ciclo recomeça hoje; na Stripe continua do fim anterior.
          valeAte: (sub.status === 'expired' && gateway !== 'stripe' ? somarCiclo(new Date(), sub.billing_cycle) : fimDoCicloPago(sub)).toISOString(),
        } })
    }

    const token = body?.token
    if (body?.acao !== 'trocar' || typeof token !== 'string' || !/^[\w-]{5,200}$/.test(token)) return erro(tx.invalid, 400)
    if (atraso && Number(body.valorAtraso) !== atraso.valor) return erro(tx.changed, 409, 'atraso_mudou')

    let cartao: string
    try {
      cartao = await adapter.trocarCartao(sub.gateway_subscription_id, token, gateway === 'pagarme' ? await enderecoDoCadastro(supabase, user.id) : undefined)
    } catch (err) {
      console.error(`[Troca de cartão] sub ${sub.id}:`, err instanceof Error ? err.message : err)
      return (err as { declined?: boolean })?.declined === true ? erro(tx.declined, 402) : erro(tx.failed, 502)
    }
    if (!atraso) return NextResponse.json({ success: true, message: tx.ok })

    try {
      const r = await adapter.cobrarAtraso(atraso, cartao)
      if (r.resultado === 'recusada') return erro(tx.chargeDeclined, 402)
      if (r.resultado !== 'paga') return NextResponse.json({ success: true, message: tx.okPending })
      // Mesmo caminho (e mesma trava por pagamento) do aviso da operadora, que chega depois.
      const resposta = await aplicarEventoPagamento({
        supabase, gateway, adapter,
        event: { type: gateway === 'stripe' ? 'subscription.renewed' : 'subscription.activated', eventId: '', paymentId: r.paymentId, gatewaySubscriptionId: sub.gateway_subscription_id, raw: null },
      })
      return NextResponse.json({ success: true, message: resposta.ok ? tx.okPaid : tx.okPending })
    } catch (err) {
      console.error(`[Troca de cartão] sub ${sub.id}: cartão trocado, cobrança em atraso sem resposta certa:`, err instanceof Error ? err.message : err)
      return erro(tx.chargeUnknown, 502, 'cobranca_incerta')
    }
  } catch (err) {
    console.error('[Troca de cartão] Erro:', err)
    return erro(tx.failed, 500)
  }
}

async function enderecoDoCadastro(supabase: ReturnType<typeof createAdminClient>, userId: string): Promise<BillingAddress | undefined> {
  const [{ data: p }, { data: s }] = await Promise.all([
    supabase.from('profiles').select('city, state').eq('id', userId).maybeSingle(),
    supabase.from('user_secrets').select('zip_code, street, number, neighborhood').eq('id', userId).maybeSingle(),
  ])
  if (!p?.city || !p.state || !s?.zip_code || !s.street) return undefined
  return { cep: s.zip_code, street: s.street, number: s.number || 'S/N', neighborhood: s.neighborhood || '-', city: p.city, state: p.state }
}
