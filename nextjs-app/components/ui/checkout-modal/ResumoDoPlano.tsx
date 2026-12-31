import { formatCurrencyAmount } from '@/lib/currency'
import type { Lang } from '@/lib/constants'
import type { Resumo } from './resumo'
import type { ConfigDoGateway } from './tipos'
import type { TRANSLATIONS } from '../checkout-textos'

type Textos = (typeof TRANSLATIONS)['pt' | 'es']

/** Plano, preço e os avisos do que será cobrado, antes de pagar. */
export default function ResumoDoPlano({ resumo, gatewayConfig, planName, billingCycle, comDesconto, initializing, isNativePlanSwitch, step, lang, t }: {
  resumo: Resumo
  gatewayConfig: ConfigDoGateway | null
  planName: string
  billingCycle: 'monthly' | 'annual'
  comDesconto: boolean
  initializing: boolean
  isNativePlanSwitch: boolean
  step: number
  lang: Lang
  t: Textos
}) {
  const { basePrice, finalPrice, promoDisclosure, credito, creditoTexto, descidaTexto, diferenca, promoNaDiferenca, avisoHoje, renovaNota, cupomNoLugarDaPromo, currencySymbol } = resumo
  return (
    <>
    {/* Plan summary */}
    <div style={{
      background: '#f1f5f9', padding: '1rem 1.5rem', borderRadius: '12px',
      marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
    }}>
      <div style={{ fontWeight: 600, color: '#0f172a', fontSize: '1.1rem' }}>
        {t.planPrefix} {planName} {billingCycle === 'annual' && <span style={{ fontSize: '0.8em', color: '#047857' }}>{t.annualSuffix}</span>}
      </div>
      <div style={{ textAlign: 'right' }}>
        {comDesconto ? (
          <>
            <div style={{ textDecoration: 'line-through', color: '#94a3b8', fontSize: '0.9rem' }}>
              {currencySymbol} {formatCurrencyAmount(basePrice, lang)} {billingCycle === 'annual' ? t.perYear : t.perMonth}
            </div>
            <div style={{ fontWeight: 800, color: '#047857', fontSize: '1.3rem' }}>
              {currencySymbol} {formatCurrencyAmount(finalPrice, lang)} {billingCycle === 'annual' ? t.perYear : t.perMonth}
            </div>
          </>
        ) : (
          <div style={{ fontWeight: 800, color: '#047857', fontSize: '1.3rem' }}>
            {currencySymbol} {formatCurrencyAmount(finalPrice, lang)} {billingCycle === 'annual' ? t.perYear : t.perMonth}
          </div>
        )}
      </div>
    </div>

    {/* F10: a promoção vale só no 1º ciclo -- dizer isso, com valor e data, ANTES de pagar */}
    {promoDisclosure && (
      <div
        role="note"
        style={{
          background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f',
          padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem',
          fontSize: '0.88rem', lineHeight: 1.45,
        }}
      >
        {promoDisclosure}
      </div>
    )}

    {!initializing && cupomNoLugarDaPromo && (
      <p role="note" style={{ margin: '0 0 1rem', color: '#78350f', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '0.88rem', lineHeight: 1.45 }}>{cupomNoLugarDaPromo}</p>
    )}

    {!initializing && renovaNota && (
      <p style={{ margin: '0 0 1.5rem', color: '#475569', fontSize: '0.88rem', lineHeight: 1.45 }}>{renovaNota}</p>
    )}

    {!initializing && gatewayConfig?.promoUsadaNoDocumento && (
      <div role="status" style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
        {t.promoUsadaNoDocumento}
      </div>
    )}

    {!initializing && credito && !descidaTexto && (
      <div role="note" style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
        <strong style={{ display: 'block', marginBottom: '2px' }}>{t.creditTitle}</strong>
        {creditoTexto}
        {step === 2 && <> {t.creditCardHint}</>}
      </div>
    )}

    {!initializing && (gatewayConfig?.planoMenor || descidaTexto) && (
      <div role="note" style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
        {descidaTexto || t.planoMenor}
      </div>
    )}

    {!initializing && isNativePlanSwitch && diferenca != null && (
      <div role="note" style={{ background: '#ecfdf5', border: '1px solid #6ee7b7', color: '#065f46', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
        {(diferenca > 0 ? (promoNaDiferenca ? t.subidaPromo : t.subida) : t.subidaSemCobranca)
          .replace('{hoje}', `${currencySymbol} ${formatCurrencyAmount(diferenca, lang)}`)
          .replace('{valor}', `${currencySymbol} ${formatCurrencyAmount(finalPrice, lang)}`)
          .replace('{ciclo}', billingCycle === 'annual' ? t.cicloAno : t.cicloMes)}
      </div>
    )}

    {!initializing && avisoHoje && (
      <div role="note" style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#78350f', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.5rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
        {avisoHoje}
      </div>
    )}
    </>
  )
}
