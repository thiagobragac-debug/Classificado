import React, { Suspense } from 'react'
import { createClient } from '@supabase/supabase-js'
import { preload } from 'react-dom'
import { unstable_cache } from 'next/cache'
import type { Metadata } from 'next'
import { SUPABASE_URL, SUPABASE_ANON } from '@/lib/supabase'
import { LoginBanner } from './components/LoginBanner'
import { AuthContainer } from './components/AuthContainer'
import { LangToggle } from './components/LangToggle'
import { getLocale } from '@/lib/idioma/locale-server'

// BUG CORRIGIDO (auditoria completa de i18n): metadata era um objeto estático
// sempre em português — visitantes com tc_lang=es viam title/description em
// PT. Mesmo padrão de app/(public)/planos/page.tsx.
const METADATA_I18N = {
  pt: {
    title: 'Login',
    description: 'Acesse sua conta para anunciar no agronegócio do Brasil e Mercosul.',
  },
  es: {
    title: 'Iniciar Sesión',
    description: 'Accede a tu cuenta para publicar en el agronegocio de Brasil y Mercosur.',
  },
} as const

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale()
  // Página transacional/de conta — não precisa ser indexada; sobrescreve o
  // robots:{index:true} herdado do layout raiz só nesta rota.
  return { ...METADATA_I18N[lang], robots: { index: false, follow: false } }
}

// Cache the platform logo query so it doesn't hit the DB on every render.
// Vale 5 minutos, e uma falha de leitura não é guardada: antes a tela ficava sem o logo por um dia.
const getCachedPlatformLogo = unstable_cache(
  async () => {
      const supabase = createClient(SUPABASE_URL, SUPABASE_ANON)
      const { data, error } = await supabase.from('platform_settings').select('value').eq('key', 'tc_logo_url').maybeSingle()
      if (error) throw new Error(error.message)
      // BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): blocklist
      // `startsWith('javascript')` bypassável (maiúsculas, espaço/tab
      // inicial) — mesma allowlist de protocolo já usada em
      // components/Header.tsx::sanitizeLogoUrl.
      if (data?.value) {
        try {
          const parsed = new URL(data.value)
          if (['http:', 'https:', 'data:'].includes(parsed.protocol)) {
            if (parsed.protocol !== 'data:' || data.value.startsWith('data:image/')) {
              return data.value
            }
          }
        } catch {
          // URL relativa/inválida — não aceita o valor bruto
        }
      }
    return null
  },
  ['platform-logo'],
  { revalidate: 300 }
)

// Mesmo endereço que a biblioteca @marsidev/react-turnstile monta; se mudar lá, o navegador só baixa de novo.
const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onloadTurnstileCallback&render=explicit'

export default async function LoginPage() {
  // Adianta a verificação de segurança: sem isto ela só começa a baixar depois da página pronta.
  if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) preload(TURNSTILE_SCRIPT, { as: 'script' })
  const logoUrl = await getCachedPlatformLogo().catch(err => { console.error('[login] logo:', err); return null })

  return (
    <div className="login-split v2">
      <LangToggle />
      <LoginBanner logoUrl={logoUrl} />
      
      <div className="login-form-area">
        <Suspense fallback={
          <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem', width: '100%', maxWidth: '400px', margin: '0 auto' }}>
            <div style={{ height: '40px', background: 'rgba(0,0,0,0.05)', borderRadius: '99px', marginBottom: '1.5rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '48px', background: 'rgba(0,0,0,0.05)', borderRadius: '12px', marginBottom: '1.5rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '16px', background: 'rgba(0,0,0,0.05)', borderRadius: '4px', width: '30%', marginBottom: '0.5rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '48px', background: 'rgba(0,0,0,0.05)', borderRadius: '12px', marginBottom: '1rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '16px', background: 'rgba(0,0,0,0.05)', borderRadius: '4px', width: '30%', marginBottom: '0.5rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '48px', background: 'rgba(0,0,0,0.05)', borderRadius: '12px', marginBottom: '2rem' }} className="skeleton-pulse"></div>
            <div style={{ height: '48px', background: 'rgba(0,0,0,0.05)', borderRadius: '12px' }} className="skeleton-pulse"></div>
          </div>
        }>
          <AuthContainer />
        </Suspense>
      </div>
    </div>
  )
}
