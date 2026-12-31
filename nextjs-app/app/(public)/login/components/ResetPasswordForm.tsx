import React, { useState, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { getSupabase } from '@/lib/supabase'
import { sessaoDoJwt } from '@/lib/seguranca/jwt-payload'
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import { useLang } from '@/lib/idioma/lang-context'

interface ResetPasswordFormProps {
  origem?: 'convite' | 'cadastro'
  /** Só no cadastro: continua conectado e vai para cá depois de criar a senha. */
  destino?: string
  onSetAlert: (msg: string, type: 'success' | 'error') => void
  onSuccess: () => void
  onBack: () => void
}

// Mensagens/aria-labels exclusivos deste formulário — padrão local de
// TRANSLATIONS (os labels de campo já usam o dicionário global I18N via
// t()), mesmo padrão de RegisterForm.tsx.
const TRANSLATIONS = {
  pt: {
    hidePassword: 'Ocultar senha',
    showPassword: 'Mostrar senha',
    inviteTitle: 'Bem-vindo ao Tauze Class',
    inviteDesc: 'Crie sua senha para usar a conta. Depois é só entrar com o seu e-mail.',
    signupTitle: 'E-mail confirmado',
    signupDesc: 'Agora crie sua senha. Você vai usar seu e-mail e esta senha para entrar.',
    signupBtn: 'Criar senha e entrar',
    codeLabel: 'Código do aplicativo autenticador',
    codeNeeded: 'Sua conta usa verificação em duas etapas. Digite o código do aplicativo autenticador para trocar a senha.',
    codeWrong: 'Código incorreto ou vencido. Digite o código que aparece agora no aplicativo.',
  },
  es: {
    hidePassword: 'Ocultar contraseña',
    showPassword: 'Mostrar contraseña',
    inviteTitle: 'Te damos la bienvenida a Tauze Class',
    inviteDesc: 'Crea tu contraseña para usar la cuenta. Después ingresa con tu correo.',
    signupTitle: 'Correo confirmado',
    signupDesc: 'Ahora crea tu contraseña. Usarás tu correo y esta contraseña para ingresar.',
    signupBtn: 'Crear contraseña e ingresar',
    codeLabel: 'Código de la aplicación autenticadora',
    codeNeeded: 'Tu cuenta usa verificación en dos pasos. Escribe el código de la aplicación autenticadora para cambiar la contraseña.',
    codeWrong: 'Código incorrecto o vencido. Escribe el código que aparece ahora en la aplicación.',
  },
} as const

export function ResetPasswordForm({ origem, destino, onSetAlert, onSuccess, onBack }: ResetPasswordFormProps) {
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // Conta com autenticador: o Supabase recusa a troca de senha até a sessão
  // passar pelo código (insufficient_aal).
  const [fatores, setFatores] = useState<string[]>([])
  const [codigo, setCodigo] = useState('')

  const resetSchema = useMemo(() => z.object({
    // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
    // mesma correção de RegisterForm.tsx — exige pelo menos 1 letra e 1 número.
    password: z.string().min(8, t('err_pass_min')).regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, t('err_pass_weak')),
    confirmPassword: z.string().min(8, t('err_pass_min')),
  }).refine(data => data.password === data.confirmPassword, {
    message: t('err_pass_mismatch'),
    path: ['confirmPassword'],
  }), [t])

  type ResetData = z.infer<typeof resetSchema>

  const { register, handleSubmit, formState: { errors } } = useForm<ResetData>({
    resolver: zodResolver(resetSchema),
  })

  const onSubmit = async (data: ResetData) => {
    onSetAlert('', 'success')
    setLoading(true)
    try {
      const { auth } = getSupabase()
      if (fatores.length > 0) {
        let confirmado = false
        for (const factorId of fatores) {
          const { error: codigoErr } = await auth.mfa.challengeAndVerify({ factorId, code: codigo })
          if (!codigoErr) { confirmado = true; break }
        }
        if (!confirmado) {
          setCodigo('')
          onSetAlert(tr.codeWrong, 'error')
          return
        }
        // Sessão já elevada: se a senha for recusada abaixo, não pede outro código.
        setFatores([])
      }
      const { error } = await auth.updateUser({ password: data.password })
      if (error?.code === 'insufficient_aal') {
        const { data: lista } = await auth.mfa.listFactors()
        if (lista?.totp.length) {
          setFatores(lista.totp.map((f: { id: string }) => f.id))
          onSetAlert(tr.codeNeeded, 'error')
          return
        }
      }
      if (error) throw error

      // BUG CORRIGIDO (validação adversarial final, achado crítico): apaga a
      // marcação de pending_password_recovery (ver AuthContainer.tsx e
      // proxy.ts) assim que a senha é trocada com sucesso — sem isso, a
      // linha só some quando a tabela for limpa manualmente, embora o
      // signOut() logo abaixo já invalide a sessão de qualquer forma.
      let liberada = false
      try {
        const { data: { session } } = await getSupabase().auth.getSession()
        const sessionId = sessaoDoJwt(session?.access_token)
        if (sessionId) {
          const { error: marcaErr } = await getSupabase().from('pending_password_recovery').delete().eq('session_id', sessionId)
          liberada = !marcaErr
        }
      } catch (cleanupErr) {
        console.error('[ResetPassword] Falha ao limpar marcação de recuperação (não bloqueia o fluxo):', cleanupErr)
      }

      // Com a marca ainda lá, o proxy barraria o painel: nesse caso segue para o login.
      if (destino && liberada) {
        window.location.assign(destino)
        return
      }

      // BUG CORRIGIDO (feature aprovada pelo usuário): a sessão de
      // recuperação usada pra trocar a senha é temporária e escopada só
      // pra essa ação — desloga explicitamente e manda de volta pro login
      // normal, tanto por segurança (um link de recuperação encaminhado/
      // compartilhado não deixa a conta logada) quanto pra confirmar que a
      // senha nova realmente funciona.
      await getSupabase().auth.signOut()
      onSetAlert(t('auth_reset_success'), 'success')
      onSuccess()
    } catch (err) {
      // BUG CORRIGIDO (validação adversarial final): antes qualquer erro
      // (inclusive "nova senha igual à antiga", que não tem nada a ver com
      // link expirado) mostrava a mesma mensagem genérica de link expirado,
      // e não havia nenhum jeito de voltar pro login — só recarregando a
      // página manualmente, com a sessão de recuperação ainda válida e sem
      // uso nesse meio tempo.
      console.error('[ResetPassword] Erro ao redefinir senha:', (err as Error).message)
      const msg = semConexao(err) ? TEXTO_SEM_CONEXAO[lang]
        : (err as Error)?.message?.toLowerCase?.().includes('different from the old password')
        ? t('auth_reset_error_same_password')
        : t('auth_reset_error')
      onSetAlert(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <div style={{ marginBottom: '1.5rem', textAlign: 'center' }}>
        <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem', color: 'var(--clr-text)' }}>{origem === 'convite' ? tr.inviteTitle : origem === 'cadastro' ? tr.signupTitle : t('auth_reset_title')}</h3>
        <p style={{ fontSize: '0.9rem', color: 'var(--clr-text-muted)' }}>
          {origem === 'convite' ? tr.inviteDesc : origem === 'cadastro' ? tr.signupDesc : t('auth_reset_desc')}
        </p>
      </div>

      <div className="form-group" style={{ marginBottom: '1rem' }}>
        <label htmlFor="reset-password" className="form-label">{t('auth_new_pass')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
          <input
            id="reset-password"
            type={showPassword ? 'text' : 'password'}
            className={`form-input ${errors.password ? 'is-invalid' : ''}`}
            placeholder={t('auth_new_pass_ph')}
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? 'reset-password-error' : undefined}
            {...register('password')}
          />
          <button
            type="button"
            aria-label={showPassword ? tr.hidePassword : tr.showPassword}
            className="toggle-password"
            onClick={() => setShowPassword(!showPassword)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {showPassword ? (
                <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></>
              ) : (
                <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></>
              )}
            </svg>
          </button>
        </div>
        {errors.password && <span id="reset-password-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.password.message}</span>}
      </div>

      <div className="form-group" style={{ marginBottom: '1.5rem' }}>
        <label htmlFor="reset-confirm-password" className="form-label">{t('auth_confirm_pass')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
          <input
            id="reset-confirm-password"
            type={showPassword ? 'text' : 'password'}
            className={`form-input ${errors.confirmPassword ? 'is-invalid' : ''}`}
            placeholder={t('auth_confirm_pass_ph')}
            aria-invalid={!!errors.confirmPassword}
            aria-describedby={errors.confirmPassword ? 'reset-confirm-password-error' : undefined}
            {...register('confirmPassword')}
          />
        </div>
        {errors.confirmPassword && <span id="reset-confirm-password-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.confirmPassword.message}</span>}
      </div>

      {fatores.length > 0 && (
        <div className="form-group" style={{ marginBottom: '1.5rem' }}>
          <label htmlFor="reset-mfa" className="form-label">{tr.codeLabel}</label>
          <input id="reset-mfa" className="form-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))} />
        </div>
      )}

      <button type="submit" className="btn btn--accent btn--lg" style={{ width: '100%', justifyContent: 'center', marginBottom: '1rem' }} disabled={loading}>
        {loading ? t('auth_reset_ing') : origem === 'cadastro' ? tr.signupBtn : t('auth_reset_btn')}
      </button>

      {/* BUG CORRIGIDO (validação adversarial final): sem isso, um erro
          diferente de "link expirado" deixava o usuário travado nesta tela
          sem nenhum jeito de voltar ao login a não ser recarregar a
          página manualmente. */}
      <div style={{ textAlign: 'center' }}>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 'none', color: 'var(--clr-text-muted)', cursor: 'pointer', fontSize: '0.9rem', textDecoration: 'underline' }}
        >
          {t('auth_back_login')}
        </button>
      </div>
    </form>
  )
}
