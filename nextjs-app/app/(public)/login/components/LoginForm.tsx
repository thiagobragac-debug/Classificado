import React, { useEffect, useState, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { loginWithEmail } from '@/lib/supabase'
import { resendVerificationEmail } from '@/lib/supabase-panel'
import { useLang } from '@/lib/idioma/lang-context'
import { destinoDepoisDoLogin, getSafeRedirect } from '@/lib/seguranca/safe-redirect'
import { TurnstileWidget } from '@/components/TurnstileWidget'
import { reenviarFormulario, useVerificacao } from '@/components/useVerificacao'
import { BotaoGoogle } from './BotaoGoogle'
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
    bloqueada: 'Esta conta está suspensa. Para pedir uma revisão, escreva para seguranca@tauzeclass.com.br.',
    muitas: 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
    semConexao: 'Sem conexão com a internet. Verifique o sinal e tente de novo.',
    notConfirmed: 'Confirme seu e-mail antes de entrar: abra o link que enviamos. Não achou? Veja no spam ou peça outro abaixo.',
    resend: 'Reenviar e-mail de confirmação',
    resent: 'E-mail reenviado. Verifique sua caixa de entrada e o spam.',
    resendError: 'Não foi possível reenviar agora. Aguarde um minuto e tente de novo.',
    hidePassword: 'Ocultar senha',
    showPassword: 'Mostrar senha',
  },
  es: {
    loginError: 'Error al iniciar sesión.',
    bloqueada: 'Esta cuenta está suspendida. Para pedir una revisión, escribe a seguranca@tauzeclass.com.br.',
    muitas: 'Demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.',
    semConexao: 'Sin conexión a internet. Verifica la señal e intenta de nuevo.',
    notConfirmed: 'Confirma tu correo antes de ingresar: abre el enlace que te enviamos. ¿No lo encuentras? Revisa el correo no deseado o pide otro abajo.',
    resend: 'Reenviar correo de confirmación',
    resent: 'Correo reenviado. Revisa tu bandeja de entrada y el correo no deseado.',
    resendError: 'No fue posible reenviar ahora. Espera un minuto e intenta de nuevo.',
    hidePassword: 'Ocultar contraseña',
    showPassword: 'Mostrar contraseña',
  },
} as const


export function LoginForm({ onSetAlert, onNavigateToForgot, initialEmail = '', aoDigitarEmail }: LoginFormProps) {
  const searchParams = useSearchParams()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]

  const [loading, setLoading] = useState(false)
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
      // Mensagem de erro do Supabase vinha crua em inglês ("Invalid login credentials"), enquanto o
      // resto do formulário é todo traduzido PT/ES.
      //
      // Só a mensagem exata "Invalid login credentials" caía no fallback traduzido — qualquer OUTRO
      // erro do Supabase Auth (limite de taxa, rede, provedor desabilitado) mostrava err.message cru
      // em inglês pro usuário PT/ES. O detalhe original ainda vai pro console pra depuração.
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
            : (err as { code?: string }).code === 'user_banned'
              ? tr.bloqueada
              : (err as { status?: number }).status === 429
                ? tr.muitas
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

  return (
    <>
      <BotaoGoogle onSetAlert={onSetAlert} aoComecar={verificacao.cancelar} />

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
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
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
