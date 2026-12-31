'use client'

import React, { useEffect, useState, Suspense } from 'react'
import { PaginaDeAviso } from '@/components/ui/PaginaDeAviso'
import { useLang } from '@/lib/idioma/lang-context'
import { getMyBilling } from '@/lib/supabase'

const TRANSLATIONS = {
  pt: {
    title: 'Assinatura',
    checking: 'Consultando sua assinatura...',
    activeTitle: 'Assinatura ativa!',
    activeMessage: 'Seu plano já está valendo.',
    pendingTitle: 'Confirmando seu pagamento',
    noneTitle: 'Nenhum pagamento encontrado',
    noneMessage: 'Não encontramos uma assinatura nesta conta. Se você acabou de pagar, entre com a mesma conta usada na compra.',
    errorTitle: 'Não conseguimos consultar agora',
    errorMessage: 'Pode ser a sua conexão. Tentamos de novo sozinhos a cada 10 segundos. Se você já pagou, não pague outra vez.',
    seePlans: 'Ver planos',
    message: 'Estamos confirmando sua assinatura — isso leva só alguns instantes. Se os novos limites não aparecerem no seu painel em pouco tempo, contate o suporte.',
    planPrefix: 'Plano',
    confirming: 'confirmando',
    createFirstListing: 'Criar meu primeiro Anúncio',
    goToDashboard: 'Ir para o Painel',
    loading: 'Carregando...',
  },
  es: {
    title: 'Suscripción',
    checking: 'Consultando tu suscripción...',
    activeTitle: '¡Suscripción activa!',
    activeMessage: 'Tu plan ya está vigente.',
    pendingTitle: 'Confirmando tu pago',
    noneTitle: 'No encontramos ningún pago',
    noneMessage: 'No hay una suscripción en esta cuenta. Si acabas de pagar, ingresa con la misma cuenta que usaste en la compra.',
    errorTitle: 'No pudimos consultar ahora',
    errorMessage: 'Puede ser tu conexión. Lo intentamos de nuevo cada 10 segundos. Si ya pagaste, no pagues otra vez.',
    seePlans: 'Ver planes',
    message: 'Estamos confirmando tu suscripción — esto toma solo unos instantes. Si los nuevos límites no aparecen en tu panel en poco tiempo, contacta al soporte.',
    planPrefix: 'Plan',
    confirming: 'confirmando',
    createFirstListing: 'Crear mi primer Anuncio',
    goToDashboard: 'Ir al Panel',
    loading: 'Cargando...',
  },
} as const

function SucessoContent() {
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]

  // A página não sabe se houve pagamento: consulta a assinatura de quem está
  // logado em vez de afirmar "Pagamento recebido" a qualquer visitante.
  const [assinatura, setAssinatura] = useState<{ status: string; plan: string } | null | undefined>(undefined)
  const [falhou, setFalhou] = useState(false)
  useEffect(() => {
    let vivo = true
    const consultar = () => getMyBilling()
      .then(l => { if (vivo) { setFalhou(false); setAssinatura(l.find(s => s.status === 'active') ?? l.find(s => s.status === 'pending') ?? null) } })
      // Falha de rede não é "nenhum pagamento": mantém o que já se sabia.
      .catch(() => { if (vivo) setFalhou(true) })
    consultar()
    const timer = setInterval(consultar, 10_000)
    return () => { vivo = false; clearInterval(timer) }
  }, [])
  const ativa = assinatura?.status === 'active'
  const titulo = assinatura === undefined ? (falhou ? tr.errorTitle : tr.title) : ativa ? tr.activeTitle : assinatura ? tr.pendingTitle : tr.noneTitle
  const mensagem = assinatura === undefined ? (falhou ? tr.errorMessage : tr.checking) : ativa ? tr.activeMessage : assinatura ? tr.message : tr.noneMessage

  return (
    <PaginaDeAviso
      titulo={titulo}
      mensagem={mensagem}
      certo={ativa}
      etiqueta={assinatura ? `${tr.planPrefix} ${assinatura.plan}${ativa ? '' : ` — ${tr.confirming}`}` : undefined}
      principal={assinatura === null ? { href: '/planos', texto: tr.seePlans } : { href: '/anunciar', texto: tr.createFirstListing }}
      secundaria={{ href: '/painel', texto: tr.goToDashboard }}
    />
  )
}

export default function SucessoPage() {
  const { lang } = useLang()
  return (
    <Suspense fallback={<div>{TRANSLATIONS[lang].loading}</div>}>
      <SucessoContent />
    </Suspense>
  )
}
