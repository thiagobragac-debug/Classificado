'use client'

import { formatCurrencyAmount } from '@/lib/currency'
import type { Lang } from '@/lib/constants'
import type { CupomAplicado } from './tipos'
import type { TRANSLATIONS } from '../checkout-textos'

type Textos = (typeof TRANSLATIONS)['pt' | 'es']

export default function CampoCupom({
  couponCode, setCouponCode, couponError, loadingCoupon, coupon, setCoupon, handleApplyCoupon, couponInapplicable, promoVenceu, displayCurrency, couponFixedUsdAmount, currencySymbol, recorrente, lang, t,
}: {
  couponCode: string
  setCouponCode: (v: string) => void
  couponError: string
  loadingCoupon: boolean
  coupon: CupomAplicado | null
  setCoupon: (c: CupomAplicado | null) => void
  handleApplyCoupon: () => void
  couponInapplicable: boolean
  promoVenceu: boolean
  displayCurrency: string
  couponFixedUsdAmount: number | null
  currencySymbol: string
  recorrente: boolean
  lang: Lang
  t: Textos
}) {
  return (
    <div style={{ marginBottom: '1.5rem', padding: '1rem', border: '1px dashed #cbd5e1', borderRadius: '10px' }}>
      {!coupon ? (
        <>
          <label htmlFor="coupon" style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
            {t.couponQuestion}
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              id="coupon" type="text" value={couponCode}
              onChange={e => setCouponCode(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (!loadingCoupon && couponCode) handleApplyCoupon()
                }
              }}
              placeholder={t.couponPlaceholder}
              style={{ flex: 1, minWidth: 0, padding: '10px 14px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '8px' }}
            />
            <button type="button" onClick={handleApplyCoupon} disabled={loadingCoupon || !couponCode}
              style={{ padding: '0 16px', background: '#334155', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 600 }}>
              {loadingCoupon ? t.couponApplying : t.couponApply}
            </button>
          </div>
          {couponError && <p role="alert" style={{ color: '#b91c1c', fontSize: '0.8rem', marginTop: '6px' }}>{couponError}</p>}
        </>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '0.85rem', color: '#047857', fontWeight: 700 }}>{promoVenceu ? `${t.couponAppliedPrefix.replace('✅ ', '')} ${coupon.code}` : `${t.couponAppliedPrefix} ${coupon.code} ${t.couponAppliedSuffix}`}</div>
            {/* BUG CORRIGIDO (RESOLVER PROBLEMA CUPOM): antes sempre
                mostrava o valor cadastrado em R$ mesmo quando a
                cobrança é USD e o cupom fixo não tem equivalente em
                dólar — "cupom aplicado" com um desconto que não era
                de fato descontado do preço final. */}
            {couponInapplicable ? (
              <div style={{ fontSize: '0.8rem', color: '#b45309' }}>{t.couponNotApplicableCurrency}</div>
            ) : promoVenceu ? (
              <div style={{ fontSize: '0.8rem', color: '#475569' }}>{t.couponPromoMelhor}</div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                {t.couponDiscount} {coupon.discount_type === 'percentage' ? `${coupon.discount_value}%` : `${currencySymbol} ${formatCurrencyAmount(displayCurrency === 'BRL' ? coupon.discount_value : (couponFixedUsdAmount ?? coupon.discount_value), lang)}`}
              </div>
            )}
            {!couponInapplicable && recorrente && (
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{t.couponRecurring}</div>
            )}
          </div>
          <button type="button" onClick={() => { setCoupon(null); setCouponCode('') }}
            style={{ color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, textDecoration: 'underline' }}>
            {t.couponRemove}
          </button>
        </div>
      )}
    </div>
  )
}
