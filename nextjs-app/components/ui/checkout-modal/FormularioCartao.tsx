'use client'

import type React from 'react'
import type { TRANSLATIONS } from '../checkout-textos'

type Textos = (typeof TRANSLATIONS)['pt' | 'es']

export default function FormularioCartao({
  cardHolderName, setCardHolderName, cardNumber, setCardNumber, cardExpMonth, setCardExpMonth, cardExpYear, setCardExpYear, cardCvv, setCardCvv, tokenizing, loading, prefixo, credito, onSubmit, t,
}: {
  cardHolderName: string
  setCardHolderName: (v: string) => void
  cardNumber: string
  setCardNumber: (v: string) => void
  cardExpMonth: string
  setCardExpMonth: (v: string) => void
  cardExpYear: string
  setCardExpYear: (v: string) => void
  cardCvv: string
  setCardCvv: (v: string) => void
  tokenizing: boolean
  loading: boolean
  prefixo: string
  credito: boolean
  onSubmit: (e: React.FormEvent) => void
  t: Textos
}) {
  return (
    <form onSubmit={onSubmit} style={{ marginBottom: '1.5rem' }}>
      <div style={{ marginBottom: '1rem' }}>
        <label htmlFor={`${prefixo}card-holder`} style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t.cardHolderName}</label>
        <input
          id={`${prefixo}card-holder`} type="text" required autoComplete="cc-name"
          value={cardHolderName} onChange={e => setCardHolderName(e.target.value)}
          style={{ width: '100%', padding: '14px 16px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box' }}
        />
      </div>
      <div style={{ marginBottom: '1rem' }}>
        <label htmlFor={`${prefixo}card-number`} style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t.cardNumber}</label>
        <input
          id={`${prefixo}card-number`} type="text" required inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000"
          value={cardNumber} onChange={e => setCardNumber(e.target.value)}
          style={{ width: '100%', padding: '14px 16px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box' }}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(4.5rem, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
        <div>
          <label htmlFor={`${prefixo}card-exp-month`} style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t.cardExpMonth}</label>
          <input
            id={`${prefixo}card-exp-month`} type="text" required inputMode="numeric" maxLength={2} placeholder="MM" autoComplete="cc-exp-month"
            value={cardExpMonth} onChange={e => setCardExpMonth(e.target.value)}
            style={{ width: '100%', padding: '14px 12px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label htmlFor={`${prefixo}card-exp-year`} style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t.cardExpYear}</label>
          <input
            id={`${prefixo}card-exp-year`} type="text" required inputMode="numeric" maxLength={4} placeholder="AAAA" autoComplete="cc-exp-year"
            value={cardExpYear} onChange={e => setCardExpYear(e.target.value)}
            style={{ width: '100%', padding: '14px 12px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label htmlFor={`${prefixo}card-cvv`} style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>{t.cardCvv}</label>
          <input
            id={`${prefixo}card-cvv`} type="text" required inputMode="numeric" maxLength={4} placeholder="000" autoComplete="cc-csc"
            value={cardCvv} onChange={e => setCardCvv(e.target.value)}
            style={{ width: '100%', padding: '14px 12px', border: '1px solid rgba(0,0,0,0.1)', borderRadius: '10px', background: '#f8fafc', boxSizing: 'border-box' }}
          />
        </div>
      </div>

      <button type="submit" disabled={tokenizing || loading} style={{
        width: '100%', padding: '1rem',
        background: (tokenizing || loading) ? '#cbd5e1' : '#047857', color: '#ffffff',
        border: 'none', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 600,
        cursor: (tokenizing || loading) ? 'not-allowed' : 'pointer', transition: 'background 200ms'
      }}>
        {tokenizing ? t.tokenizingCard : loading ? t.processing : credito ? t.creditConfirm : t.payWithCard}
      </button>
    </form>
  )
}
