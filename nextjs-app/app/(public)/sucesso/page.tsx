'use client'

import React, { useEffect, useState, Suspense } from 'react'
import Link from 'next/link'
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
    <div style={{
      minHeight: '100vh', background: '#0A0F0D', display: 'flex',
      alignItems: 'center', justifyContent: 'center', padding: '2rem',
      position: 'relative', overflow: 'hidden'
    }}>
      <div style={{
        maxWidth: '520px', width: '100%', background: 'rgba(15,23,18,0.9)',
        backdropFilter: 'blur(24px)', border: '1px solid rgba(22,163,74,0.2)',
        borderRadius: '24px', padding: '3rem 2.5rem', textAlign: 'center',
        boxShadow: '0 40px 80px rgba(0,0,0,0.5), 0 0 0 1px rgba(22,163,74,0.1)',
        position: 'relative', zIndex: 1
      }}>
        {ativa && <div style={{
          width: '90px', height: '90px', borderRadius: '50%',
          background: 'linear-gradient(135deg,#16A34A,#15803D)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 2rem',
          boxShadow: '0 0 0 16px rgba(22,163,74,0.08), 0 0 0 32px rgba(22,163,74,0.04)'
        }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        </div>}

        {/* BUG CORRIGIDO (validação de 2026-08-26): esta tela é 100%
            client-side, sem nenhuma checagem de sessão/servidor — quem
            acessasse a URL direto (bookmark, back/forward, link
            compartilhado) via "Pagamento Aprovado! Plano ativado" mesmo
            sem ter pago nada. Quem realmente ativa o plano é o webhook
            (assíncrono); a mensagem agora não afirma um estado que esta
            página não tem como confirmar. */}
        <h1 style={{ fontSize: '2rem', fontWeight: 900, color: '#fff', marginBottom: '0.75rem' }}>{titulo}</h1>
        <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '1rem', lineHeight: 1.6, marginBottom: '2rem' }}>
          {mensagem}
        </p>

        {assinatura && <div style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
          background: 'rgba(22,163,74,0.15)', border: '1px solid rgba(22,163,74,0.3)',
          color: '#4ADE80', padding: '0.5rem 1.25rem', borderRadius: '2rem',
          fontWeight: 700, fontSize: '0.95rem', marginBottom: '2rem'
        }}>
          {tr.planPrefix} {assinatura.plan}{ativa ? '' : ` — ${tr.confirming}`}
        </div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Link href={assinatura === null ? '/planos' : '/anunciar'} style={{
            padding: '0.85rem 1.5rem', background: 'linear-gradient(135deg,#16A34A,#15803D)',
            border: 'none', borderRadius: '12px', color: '#fff', fontSize: '1rem',
            fontWeight: 700, textDecoration: 'none', display: 'block'
          }}>
            {assinatura === null ? tr.seePlans : tr.createFirstListing}
          </Link>
          <Link href="/painel" style={{
            padding: '0.85rem 1.5rem', background: 'rgba(255,255,255,0.05)',
            border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px',
            color: '#fff', fontSize: '1rem', fontWeight: 600,
            textDecoration: 'none', display: 'block'
          }}>
            {tr.goToDashboard}
          </Link>
        </div>
      </div>
    </div>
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
