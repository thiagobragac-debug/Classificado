import React, { useEffect, useState, useMemo } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { loginWithEmail, loginWithGoogleIdToken, loginWithGoogle } from '@/lib/supabase'
import { signInWithGooglePrompt, GoogleSignInCancelled, GoogleIdentityUnavailable } from '@/lib/seguranca/google-identity'
import { resendVerificationEmail } from '@/lib/supabase-panel'
import { useLang } from '@/lib/idioma/lang-context'
import { destinoDepoisDoLogin, getSafeRedirect } from '@/lib/seguranca/safe-redirect'
import { TurnstileWidget } from '@/components/TurnstileWidget'
import { reenviarFormulario, useVerificacao } from '@/components/useVerificacao'
import { Mail, Lock, Eye, EyeOff, Loader2 } from 'lucide-react'

interface LoginFormProps {
  onSetAlert: (msg: string, type: 'success' | 'error') => void
  onNavigateToForgot: (email: string) => void
  initialEmail?: string
  aoDigitarEmail?: (email: string) => void
}

// Mensagens de erro genéricas e aria-labels exclusivos deste formulário —
// padrão local de TRANSLATIONS (os labels de campo já usam o dicionário
// global I18N via t()).
const TRANSLATIONS = {
  pt: {
    loginError: 'Erro ao fazer login.',
    semConexao: 'Sem conexão com a internet. Verifique o sinal e tente de novo.',
    notConfirmed: 'Confirme seu e-mail antes de entrar: abra o link que enviamos. Não achou? Veja no spam ou peça outro abaixo.',
    resend: 'Reenviar e-mail de confirmação',
    resent: 'E-mail reenviado. Verifique sua caixa de entrada e o spam.',
    resendError: 'Não foi possível reenviar agora. Aguarde um minuto e tente de novo.',
    googleError: 'Erro ao conectar com Google.',
    hidePassword: 'Ocultar senha',
    showPassword: 'Mostrar senha',
    googleTermsPre: 'Ao entrar com o Google, você aceita os',
    terms: 'Termos de Uso',
    termsAnd: 'e a',
    privacy: 'Política de Privacidade',
  },
  es: {
    loginError: 'Error al iniciar sesión.',
    semConexao: 'Sin conexión a internet. Verifica la señal e intenta de nuevo.',
    notConfirmed: 'Confirma tu correo antes de ingresar: abre el enlace que te enviamos. ¿No lo encuentras? Revisa el correo no deseado o pide otro abajo.',
    resend: 'Reenviar correo de confirmación',
    resent: 'Correo reenviado. Revisa tu bandeja de entrada y el correo no deseado.',
    resendError: 'No fue posible reenviar ahora. Espera un minuto e intenta de nuevo.',
    googleError: 'Error al conectar con Google.',
    hidePassword: 'Ocultar contraseña',
    showPassword: 'Mostrar contraseña',
    googleTermsPre: 'Al ingresar con Google, aceptas los',
    terms: 'Términos de Uso',
    termsAnd: 'y la',
    privacy: 'Política de Privacidad',
  },
} as const


export function LoginForm({ onSetAlert, onNavigateToForgot, initialEmail = '', aoDigitarEmail }: LoginFormProps) {
  const searchParams = useSearchParams()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]

  const [loading, setLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [naoConfirmado, setNaoConfirmado] = useState('')
  const verificacao = useVerificacao(lang, onSetAlert)

  const loginSchema = useMemo(() => z.object({
    email: z.string().email(t('err_email')),
    password: z.string().min(1, t('err_pass_req'))
  }), [t])

  type LoginData = z.infer<typeof loginSchema>

  const { register, handleSubmit, formState: { errors }, watch } = useForm<LoginData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: initialEmail }
  })

  const emailValue = watch('email')
  useEffect(() => { aoDigitarEmail?.(emailValue ?? '') }, [emailValue, aoDigitarEmail])

  const onSubmit = async (data: LoginData, e?: React.BaseSyntheticEvent) => {
    const form = e?.target as HTMLFormElement | undefined
    if (!verificacao.pronta(() => reenviarFormulario(form))) return
    onSetAlert('', 'success')
    setLoading(true)
    try {
      await loginWithEmail(data.email, data.password, verificacao.token())
      const safeRedirect = getSafeRedirect(destinoDepoisDoLogin(searchParams) ?? null)

      // Hard redirect para garantir o envio correto dos cookies para o servidor
      window.location.href = safeRedirect
    } catch (err) {
      // BUG CORRIGIDO (teste completo do site, 2026-08-24): mensagem de
      // erro do Supabase vinha crua em inglês ("Invalid login credentials"),
      // enquanto o resto do formulário é todo traduzido PT/ES.
      //
      // BUG CORRIGIDO (validação do zero, rodada 6): só a mensagem exata
      // "Invalid login credentials" caía no fallback traduzido — qualquer
      // OUTRO erro do Supabase Auth (limite de taxa, rede, provedor
      // desabilitado) mostrava err.message cru em inglês pro usuário PT/ES.
      // O detalhe original ainda vai pro console pra depuração.
      console.error('[Login] Erro de autenticação:', (err as Error).message)
      const faltaConfirmar = (err as { code?: string }).code === 'email_not_confirmed' || (err as Error).message === 'Email not confirmed'
      setNaoConfirmado(faltaConfirmar ? data.email : '')
      const msg = faltaConfirmar
        ? tr.notConfirmed
        : (err as Error).message === 'Invalid login credentials'
          ? t('err_invalid_credentials')
          // Sem rede, o navegador falha antes de o servidor responder.
          : !navigator.onLine || /failed to fetch|networkerror|load failed/i.test((err as Error).message || '')
            ? tr.semConexao
            : tr.loginError
      onSetAlert(msg, 'error')
      setLoading(false)
      verificacao.renovar()
    }
  }

  // O captcha também vale para o reenvio; o token é de uso único.
  const reenviarConfirmacao = async () => {
    if (!verificacao.pronta(reenviarConfirmacao)) return
    try {
      await resendVerificationEmail(naoConfirmado, verificacao.token(), lang, destinoDepoisDoLogin(searchParams))
      onSetAlert(tr.resent, 'success')
      setNaoConfirmado('')
    } catch (err) {
      console.error('[Login] Erro ao reenviar confirmação:', (err as Error).message)
      onSetAlert(tr.resendError, 'error')
    } finally {
      verificacao.renovar()
    }
  }

  // BUG CORRIGIDO (feature aprovada pelo usuário, 2026-09-02): trocado do
  // fluxo de redirect (signInWithOAuth) pro Google Identity Services —
  // signInWithGooglePrompt() abre o seletor de conta DENTRO da própria
  // página (sem sair do domínio), devolve o ID token, e loginWithGoogleIdToken
  // troca isso por uma sessão de verdade via supabase.auth.signInWithIdToken.
  // Sem redirect nenhum, não existe mais a etapa de callback — o redirect
  // pós-login (mesma lógica de segurança de sempre, getSafeRedirect) acontece
  // aqui direto, igual ao login por e-mail/senha logo acima.
  //
  // BUG CORRIGIDO (achado ao vivo testando em produção, 2 rodadas): o
  // seletor de conta (FedCM) depende do usuário estar "logado no próprio
  // Chrome" (chrome://settings/people), não só logado no Gmail numa aba —
  // confirmado ao vivo que falha em aba anônima (Chrome desliga FedCM de
  // propósito) e em Chrome normal sem esse login feito. Cai automaticamente
  // pro fluxo antigo de redirect (loginWithGoogle) SÓ quando o seletor nem
  // consegue abrir (GoogleIdentityUnavailable) — nunca quando o usuário só
  // fechou o seletor sem escolher conta (GoogleSignInCancelled), caso em
  // que a intenção dele foi não logar agora mesmo, não "tenta de outro
  // jeito".
  const handleGoogle = async () => {
    setGoogleLoading(true)
    verificacao.cancelar()
    onSetAlert('', 'success')
    const redirect = searchParams.get('next') || searchParams.get('redirect') || searchParams.get('redirectTo')
    const safeRedirect = getSafeRedirect(redirect)
    try {
      const { idToken, nonce } = await signInWithGooglePrompt()
      await loginWithGoogleIdToken(idToken, nonce)
      window.location.href = safeRedirect
    } catch (err) {
      // Usuário fechou o seletor de conta sem escolher nada — não é erro,
      // só volta o botão ao normal em silêncio.
      if (err instanceof GoogleSignInCancelled) {
        setGoogleLoading(false)
        return
      }
      if (err instanceof GoogleIdentityUnavailable) {
        console.info('[Login Google] Seletor de conta indisponível neste navegador, caindo pro fluxo de redirect:', (err as Error).message)
        try {
          await loginWithGoogle(safeRedirect)
          return // signInWithOAuth já navega sozinho — não chega no finally
        } catch (fallbackErr) {
          console.error('[Login Google] Fallback de redirect também falhou:', (fallbackErr as Error).message)
          onSetAlert(tr.googleError, 'error')
          setGoogleLoading(false)
          return
        }
      }
      // BUG CORRIGIDO (i18n): err.message do Supabase vazava cru em inglês na UI.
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

      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="form-group">
          <label htmlFor="login-email" className="form-label">{t('auth_email')}</label>
          <div className="input-with-icon">
            <Mail size={18} aria-hidden="true" style={{ position: 'absolute', left: '1rem', color: 'var(--clr-muted)' }} />
            <input 
              id="login-email"
              autoComplete="email"
              type="email" 
              className={`form-input ${errors.email ? 'is-invalid' : ''}`} 
              placeholder={t('auth_email_ph')}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "login-email-error" : undefined}
              {...register('email')} 
            />
          </div>
          {errors.email && <span id="login-email-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.email.message}</span>}
        </div>

        <div className="form-group" style={{ marginBottom: '0.5rem' }}>
          <label htmlFor="login-password" className="form-label">{t('auth_pass')}</label>
          <div className="input-with-icon">
            <Lock size={18} aria-hidden="true" style={{ position: 'absolute', left: '1rem', color: 'var(--clr-muted)' }} />
            <input 
              id="login-password"
              autoComplete="current-password"
              type={showPassword ? "text" : "password"} 
              className={`form-input ${errors.password ? 'is-invalid' : ''}`} 
              placeholder={t('auth_pass_ph')}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "login-password-error" : undefined}
              {...register('password')} 
            />
            <button 
              type="button"
              aria-label={showPassword ? tr.hidePassword : tr.showPassword}
              aria-pressed={showPassword}
              className="toggle-password" 
              onClick={() => setShowPassword(!showPassword)}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', outline: 'none' }}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
          {errors.password && <span id="login-password-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.password.message}</span>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.75rem', fontSize: '0.9rem' }}>
          <button 
            type="button"
            onClick={() => onNavigateToForgot(emailValue || '')} 
            style={{ color: 'var(--clr-primary)', fontWeight: 600, background: 'none', border: 'none', padding: '12px 0', minHeight: 44, cursor: 'pointer' }}
          >
            {t('auth_forgot')}
          </button>
        </div>

        <TurnstileWidget key={verificacao.chave} {...verificacao.widget} />

        {naoConfirmado && (
          <button type="button" className="btn btn--outline" onClick={reenviarConfirmacao} disabled={verificacao.verificando} style={{ width: '100%', justifyContent: 'center', marginBottom: '0.75rem' }}>
            {tr.resend}
          </button>
        )}

        <button type="submit" className="btn btn--accent btn--lg" style={{ width: '100%', justifyContent: 'center', display: 'flex', alignItems: 'center', gap: '0.5rem' }} disabled={loading || verificacao.verificando} aria-disabled={loading || verificacao.verificando}>
          {loading || verificacao.verificando ? <><Loader2 size={20} className="animate-spin" /> {loading ? t('auth_login_ing') : t('auth_verificando')}</> : t('auth_login_btn')}
        </button>
      </form>
    </>
  )
}
