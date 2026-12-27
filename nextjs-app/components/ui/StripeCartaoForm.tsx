'use client'

import React, { useState } from 'react'
import { PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js'

const TEXTOS = {
  pt: { erro: 'Erro ao validar cartão no Stripe.', inesperado: 'Erro inesperado no Stripe.', processando: 'Processando Stripe...', pagar: 'Pagar com Stripe →' },
  es: { erro: 'Error al validar la tarjeta en Stripe.', inesperado: 'Error inesperado en Stripe.', processando: 'Procesando Stripe...', pagar: 'Pagar con Stripe →' },
} as const

/** Campos de cartão da Stripe (compra e troca de cartão). Precisa estar dentro de <Elements>. */
export function StripeCartaoForm({ onSuccess, onError, onOcupado, lang, rotulo }: {
  rotulo?: string
  onSuccess: (pmId: string) => void | Promise<void>
  onError: (msg: string) => void
  /** Avisa quem abriu a janela para não deixá-la fechar no meio da validação. */
  onOcupado?: (ocupado: boolean) => void
  lang: 'pt' | 'es'
}) {
  const stripe = useStripe()
  const elements = useElements()
  const [loading, setLoading] = useState(false)
  const t = TEXTOS[lang]
  const ocupar = (v: boolean) => { setLoading(v); onOcupado?.(v) }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!stripe || !elements) return
    ocupar(true)
    onError('')
    // confirmSetup (e não createPaymentMethod) para cumprir a autenticação 3D Secure.
    const { error, setupIntent } = await stripe.confirmSetup({
      elements,
      confirmParams: { return_url: window.location.origin + '/painel' },
      redirect: 'if_required',
    })
    if (error) onError(error.message || t.erro)
    // Aguarda o servidor: sem isso o botão ficava em "Processando..." para sempre quando ele recusava.
    else if (setupIntent?.status === 'succeeded') await onSuccess(setupIntent.payment_method as string)
    else onError(t.inesperado)
    ocupar(false)
  }

  return (
    <form onSubmit={handleSubmit} style={{ background: '#f8fafc', padding: '1.5rem', borderRadius: '10px', border: '1px solid rgba(0,0,0,0.1)' }}>
      <PaymentElement />
      <button type="submit" disabled={!stripe || loading} style={{
        marginTop: '1.5rem', width: '100%', padding: '1rem', background: loading ? '#cbd5e1' : '#10b981', color: '#ffffff',
        border: 'none', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer'
      }}>
        {loading ? t.processando : (rotulo || t.pagar)}
      </button>
    </form>
  )
}
