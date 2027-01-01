import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { loginWithGoogle } from '@/lib/supabase'
import { useLang } from '@/lib/idioma/lang-context'
import { destinoDepoisDoLogin, getSafeRedirect } from '@/lib/seguranca/safe-redirect'

const TRANSLATIONS = {
  pt: {
    googleError: 'Erro ao conectar com Google.',
    googleTermsPre: 'Ao continuar com o Google, você aceita os',
    terms: 'Termos de Uso',
    termsAnd: 'e a',
    privacy: 'Política de Privacidade',
  },
  es: {
    googleError: 'Error al conectar con Google.',
    googleTermsPre: 'Al continuar con Google, aceptas los',
    terms: 'Términos de Uso',
    termsAnd: 'y la',
    privacy: 'Política de Privacidad',
  },
} as const

interface BotaoGoogleProps {
  onSetAlert: (msg: string, type: 'success' | 'error') => void
  /** Desiste do envio por e-mail que ainda esperava a verificação de segurança. */
  aoComecar?: () => void
}

/** Usado em Entrar e em Criar Conta: a conta nova nasce no primeiro acesso com o Google. */
export function BotaoGoogle({ onSetAlert, aoComecar }: BotaoGoogleProps) {
  const searchParams = useSearchParams()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]
  const [googleLoading, setGoogleLoading] = useState(false)

  // Quem volta do Google com o botão "voltar" recebe a página guardada, com o botão ainda girando.
  useEffect(() => {
    const aoVoltar = (e: PageTransitionEvent) => { if (e.persisted) setGoogleLoading(false) }
    window.addEventListener('pageshow', aoVoltar)
    return () => window.removeEventListener('pageshow', aoVoltar)
  }, [])

  // Vai direto à tela do Google, na mesma aba. Antes tentava o seletor do navegador: quem não tinha
  // conta ligada ao Chrome esperava de 5 a 10 s, e no iPhone sobrava uma aba em branco.
  const handleGoogle = async () => {
    setGoogleLoading(true)
    aoComecar?.()
    onSetAlert('', 'success')
    try {
      await loginWithGoogle(getSafeRedirect(destinoDepoisDoLogin(searchParams) ?? null))
    } catch (err) {
      // err.message do Supabase vazava cru em inglês na UI.
      console.error('[Login Google] Erro:', (err as Error).message)
      onSetAlert(tr.googleError, 'error')
      setGoogleLoading(false)
    }
  }

  return (
    <>
      <div className="social-login">
        <button type="button" className="btn-social" onClick={handleGoogle} disabled={googleLoading} aria-disabled={googleLoading}>
          {googleLoading ? (
            <Loader2 size={20} className="animate-spin" aria-hidden="true" />
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
          )}
          <span>{t('auth_google')}</span>
        </button>
      </div>

      <p style={{ fontSize: '0.78rem', color: 'var(--clr-text-muted)', textAlign: 'center', margin: '0.85rem 0 0' }}>
        {tr.googleTermsPre} <Link href="/institucional?page=termos" style={{ textDecoration: 'underline' }}>{tr.terms}</Link> {tr.termsAnd} <Link href="/institucional?page=privacidade" style={{ textDecoration: 'underline' }}>{tr.privacy}</Link>.
      </p>

      <div className="divider">{t('auth_or_email')}</div>
    </>
  )
}
