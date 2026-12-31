'use client'

import React from 'react'
import { PaginaDeAviso } from '@/components/ui/PaginaDeAviso'
import { useLang } from '@/lib/idioma/lang-context'

// A página não sabe se houve cobrança: não afirma nada e manda conferir.
const TRANSLATIONS = {
  pt: {
    title: 'Pagamento não concluído',
    message: 'A compra foi interrompida ou o pagamento não foi aprovado. Antes de tentar de novo, confira no seu painel, em Assinatura e Faturas, se existe alguma cobrança.',
    check: 'Ver minha assinatura',
    seePlans: 'Ver planos',
  },
  es: {
    title: 'Pago no completado',
    message: 'La compra se interrumpió o el pago no fue aprobado. Antes de intentar de nuevo, revisa en tu panel, en Suscripción y Facturas, si existe algún cobro.',
    check: 'Ver mi suscripción',
    seePlans: 'Ver planes',
  },
} as const

export default function CanceladoPage() {
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]
  return (
    <PaginaDeAviso
      titulo={tr.title}
      mensagem={tr.message}
      principal={{ href: '/painel#billing', texto: tr.check }}
      secundaria={{ href: '/planos', texto: tr.seePlans }}
    />
  )
}
