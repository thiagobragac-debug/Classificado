import { NextResponse } from 'next/server'
import type { createAdminClient } from '@/lib/supabase-admin'
import { reavaliarCotaAnuncios } from '@/lib/gateways/ad-quota-grace'
import type { Credito } from '@/lib/gateways/credito'
import { somarCiclo } from '@/lib/datas/somar-meses'
import { comNovaTentativa } from '@/lib/gateways/com-nova-tentativa'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import type { ERRORS } from './textos'

// Cupom de 100%.
// Este é o ÚNICO caminho sem nenhuma chamada de gateway — não há
// pagamento a reconciliar, então sincronizar o entitlement na hora é
// correto (não é o mesmo risco do bug de proração corrigido acima).
export async function ativarSemCobranca({ supabase, user, plan, cycle, credito, phantomSub, appliedCoupon, tx, finalizarCancelamentoAntigo }: {
  supabase: ReturnType<typeof createAdminClient>
  user: { id: string }
  plan: { id: string; name: string }
  cycle: 'monthly' | 'annual'
  credito: Credito | null
  phantomSub: { id: string }
  appliedCoupon: { id: string } | null
  tx: (typeof ERRORS)['pt' | 'es']
  finalizarCancelamentoAntigo: () => Promise<void>
}): Promise<NextResponse> {
  if (appliedCoupon) {
    const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
    if (rpcErr || success === false) {
       await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
       return NextResponse.json({ error: tx.couponApplyError }, { status: 400 })
    }
  }

  const end = somarCiclo(new Date(), cycle)
  // Aqui não há cobrança a adiar: os dias já pagos entram depois do ciclo grátis.
  if (credito) end.setTime(end.getTime() + credito.dias * 86400000)

  // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): as
  // 3 escritas abaixo (subscriptions/profiles/user_secrets) não checavam
  // erro nenhum antes de finalizarCancelamentoAntigo() rodar — nesse
  // caminho (bypass de 100% off) não existe gateway nenhum confirmando a
  // nova assinatura, a ÚNICA "prova" de que ela existe é o UPDATE de
  // subscriptions abaixo ter realmente afetado a linha. Se ele falhar
  // (erro do Postgres, linha apagada concorrentemente) em silêncio — o
  // postgrest-js nunca lança exceção por isso, só devolve {error} — a
  // função de cancelamento rodava do mesmo jeito e cancelava a
  // assinatura antiga de verdade, reproduzindo a exata falha ("cliente
  // sem plano nenhum") que a correção original desta rodada queria
  // eliminar, só que via erro de escrita local em vez de falha do
  // gateway.
  const { data: novaAtivadaResult, error: novaAtivadaErr } = await supabase.from('subscriptions').update({
    status: 'active',
    current_period_end: end.toISOString(),
    ...(credito ? { credit_until: end.toISOString() } : {}),
  }).eq('id', phantomSub.id).select('id')

  if (novaAtivadaErr || !novaAtivadaResult || novaAtivadaResult.length === 0) {
    console.error('[Checkout] Falha ao confirmar a nova assinatura (bypass 100% off) — assinatura antiga NÃO será cancelada:', novaAtivadaErr?.message || 'nenhuma linha afetada')
    if (appliedCoupon) {
      await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
    }
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }

  let planEnum = 'free'
  if (plan.name.toLowerCase().includes('premium')) planEnum = 'premium'
  else if (plan.name.toLowerCase().includes('pro')) planEnum = 'pro'

  // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial):
  // user_secrets.plan — não profiles.plan_id — é a fonte real de
  // entitlement lida em produção (StepPhotos.tsx, ProfileTab.tsx,
  // PricingClientUI.tsx). A guarda acima só cobria subscriptions.update;
  // se ESTA escrita falhasse em silêncio (postgrest-js nunca lança
  // exceção por erro de escrita), finalizarCancelamentoAntigo() rodava
  // do mesmo jeito — cancelando a assinatura antiga de verdade enquanto
  // o entitlement real do cliente ficava preso no plano antigo.
  const { data: secretsResult, error: secretsErr } = await comNovaTentativa(() => supabase.from('user_secrets').update({
    plan: planEnum,
    plan_id: plan.id
  }).eq('id', user.id).select('id'))

  if (secretsErr || !secretsResult || secretsResult.length === 0) {
    console.error('[Checkout] Falha ao sincronizar user_secrets (bypass 100% off) — assinatura antiga NÃO será cancelada:', secretsErr?.message || 'nenhuma linha afetada')
    // O cupom só volta se a assinatura, que já ficou ativa, for desfeita: senão ele valeria duas vezes.
    const { data: desfeita } = await comNovaTentativa(() => supabase.from('subscriptions').delete().eq('id', phantomSub.id).select('id'))
    if (!desfeita?.length) await logWebhookFailure(supabase, 'local', 'checkout', 'entitlement_update_failed', { subscriptionId: phantomSub.id, userId: user.id })
    else if (appliedCoupon) {
      await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
    }
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }

  await supabase.from('profiles').update({
    subscription_status: 'active',
    plan_expires_at: end.toISOString()
  }).eq('id', user.id)

  // Plano liberado na hora (bypass de 100%): reavalia a cota de anúncios --
  // quem volta a assinar não pode herdar o prazo de graça de um
  // rebaixamento anterior (ver lib/gateways/ad-quota-grace.ts).
  await reavaliarCotaAnuncios(supabase, user.id, plan.id)

  await finalizarCancelamentoAntigo()

  return NextResponse.json({
    success: true,
    checkoutUrl: null,
    gateway: 'local',
    sessionId: null,
  })
}
