import { NextResponse } from 'next/server'
import type { createAdminClient } from '@/lib/supabase-admin'
import { devolverCuponsSemPagamento } from '@/lib/gateways/cupom-devolucao'
import type { ERRORS } from './textos'

/** Campos da linha de `coupons` usados aqui. */
export interface CupomRow {
  id: string
  valid_until?: string | null
  max_uses?: number | null
  usage_count: number
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  discount_value_usd?: number | null
}

/** Lê o cupom digitado e confere se esta pessoa pode usá-lo. Devolve o cupom, null (sem cupom) ou a recusa. */
export async function lerCupom({ supabase, user, couponCode, tx }: {
  supabase: ReturnType<typeof createAdminClient>
  user: { id: string }
  couponCode: unknown
  tx: (typeof ERRORS)['pt' | 'es']
}): Promise<CupomRow | null | NextResponse> {
  // Apply Coupon Logic (read-only lookup — o RPC que efetivamente
  // consome o uso do cupom só roda depois do lock de idempotência)
  let couponData: CupomRow | null = null
  if (couponCode) {
    await devolverCuponsSemPagamento(supabase, user.id)
    const { data } = await supabase
      .from('coupons')
      .select('*')
      .eq('code', String(couponCode).toUpperCase())
      .eq('is_active', true)
      .single()
    couponData = data

    const valido = !!couponData &&
      (!couponData.valid_until || new Date(couponData.valid_until) >= new Date()) &&
      (!couponData.max_uses || couponData.usage_count < couponData.max_uses)

    // BUG CORRIGIDO: quando o cupom deixava de ser válido bem entre o
    // usuário aplicá-lo (checagem client-side em CheckoutModal) e o envio
    // do pagamento — ex.: outra pessoa esgotou o último uso nesse
    // intervalo —, esta rota simplesmente ignorava o cupom em silêncio e
    // cobrava o preço cheio, sem avisar. O usuário via "cupom aplicado"
    // na tela e era cobrado o valor sem desconto, sem nenhum erro.
    if (!valido) {
      return NextResponse.json({ error: tx.couponInvalid }, { status: 400 })
    }

    // Um uso por conta. A garantia contra duas tentativas simultâneas está
    // em try_apply_coupon; aqui é só para responder com a mensagem certa.
    const { data: jaUsou, error: jaUsouErr } = await supabase.rpc('coupon_used_by_user', { p_coupon_id: couponData!.id, p_user_id: user.id })
    if (jaUsouErr) {
      console.error('[Checkout] Falha ao conferir uso do cupom:', jaUsouErr.message)
      return NextResponse.json({ error: tx.couponApplyError }, { status: 500 })
    }
    if (jaUsou) {
      return NextResponse.json({ error: tx.couponAlreadyUsed }, { status: 400 })
    }
  }
  return couponData
}
