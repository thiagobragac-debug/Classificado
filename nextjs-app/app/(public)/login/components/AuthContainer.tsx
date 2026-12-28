'use client'

import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { LoginForm } from './LoginForm'
import { RegisterForm } from './RegisterForm'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { ResetPasswordForm } from './ResetPasswordForm'
import { useLang } from '@/lib/idioma/lang-context'
import { getSupabase } from '@/lib/supabase'
import { sessaoDoJwt } from '@/lib/seguranca/jwt-payload'
import { m, LazyMotion, domAnimation, AnimatePresence } from 'framer-motion'

type AuthMode = 'login' | 'register' | 'forgot_password' | 'reset_password'

// Mensagens exclusivas deste componente (sem equivalente no dicionário
// global I18N) — padrão local de TRANSLATIONS, igual components/ads/AdsSidebar.tsx.
const TRANSLATIONS = {
  pt: {
    accountBlocked: 'Sua conta foi suspensa temporariamente. Entre em contato com o suporte para mais informações.',
    recoverySessionBlocked: 'Este link é só para redefinir sua senha. Faça login normalmente para acessar sua conta.',
    inviteLinkFailed: 'Este convite já foi usado ou venceu. Digite abaixo o e-mail que recebeu o convite para criar sua senha.',
    recoveryLinkFailed: 'Este link não funciona aqui: ele foi pedido em outro aparelho, já foi usado ou venceu. Digite seu e-mail abaixo para receber um novo e abra-o neste mesmo aparelho.',
  },
  es: {
    accountBlocked: 'Tu cuenta fue suspendida temporalmente. Contacta al soporte para más información.',
    recoverySessionBlocked: 'Este enlace es solo para restablecer tu contraseña. Inicia sesión normalmente para acceder a tu cuenta.',
    inviteLinkFailed: 'Esta invitación ya fue usada o venció. Escribe abajo el correo que recibió la invitación para crear tu contraseña.',
    recoveryLinkFailed: 'Este enlace no funciona aquí: fue pedido en otro dispositivo, ya fue usado o venció. Escribe tu correo abajo para recibir uno nuevo y ábrelo en este mismo dispositivo.',
  },
} as const

// O convite do admin chega com a sessão no # do endereço. A biblioteca, configurada
// para o fluxo com código, recusa esse formato: a sessão é aberta aqui.
function sessaoDoConvite(): { access_token: string; refresh_token: string } | null {
  const h = new URLSearchParams(window.location.hash.slice(1))
  const access_token = h.get('access_token'), refresh_token = h.get('refresh_token')
  return h.get('type') === 'invite' && access_token && refresh_token ? { access_token, refresh_token } : null
}

// O evento PASSWORD_RECOVERY pode sair antes de esta tela estar ouvindo (o cliente nasce
// no cabeçalho): sem a conferência abaixo, a pessoa ficava no login, sem aviso, e com a
// sessão de recuperação sem a marca que a impede de entrar no painel. Vale uma vez por
// carregamento de página, para nunca marcar um login normal feito depois.
let linkConferido = false

function chegouPorLinkDeRecuperacao(): boolean {
  const [nav] = performance.getEntriesByType('navigation')
  if (!nav?.name) return false
  const url = new URL(nav.name)
  return url.searchParams.get('mode') === 'reset' && url.searchParams.has('code')
}

export function AuthContainer() {
  const searchParams = useSearchParams()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]

  const [mode, setMode] = useState<AuthMode>('login')
  const [alertInfo, setAlertInfo] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)
  const [forgotEmail, setForgotEmail] = useState('')
  // BUG CORRIGIDO (auditoria de usabilidade): ao concluir o cadastro ou
  // voltar de "esqueci senha", o e-mail já digitado se perdia e o usuário
  // tinha que redigitá-lo na tela de login. Guarda o último e-mail conhecido
  // para repassar como initialEmail à LoginForm nesses dois retornos.
  const [knownEmail, setKnownEmail] = useState('')
  const [convidado, setConvidado] = useState(false)

  useEffect(() => {
    if (searchParams.get('mode') === 'register') {
      setMode('register')
    }

    if (searchParams.get('mode') === 'convite' && !linkConferido) {
      linkConferido = true
      const convite = sessaoDoConvite()
      // Os códigos de acesso não ficam no endereço nem no histórico.
      window.history.replaceState(null, '', window.location.pathname)
      getSupabase().auth.initialize().then(async () => {
        const { data, error } = convite ? await getSupabase().auth.setSession(convite) : { data: { session: null }, error: null }
        if (error || !data.session) {
          setMode('forgot_password')
          setAlertInfo({ msg: tr.inviteLinkFailed, type: 'error' })
          return
        }
        await abrirRecuperacao(data.session)
        setConvidado(true)
      })
    }

    if (searchParams.get('error') === 'blocked') {
      setAlertInfo({ msg: tr.accountBlocked, type: 'error' })
      // Tentar limpar a sessão via cliente também, para segurança extra
      getSupabase().auth.signOut();
    }

    // BUG CORRIGIDO (validação adversarial final, achado crítico): proxy.ts
    // agora barra e derruba sessões de recuperação de senha que tentam
    // acessar /painel ou /admin, mandando de volta pra cá com este
    // parâmetro — sem essa mensagem, o usuário só via a tela de login
    // normal sem entender por que foi "deslogado" ao tentar acessar a conta
    // direto pelo link do e-mail.
    if (searchParams.get('error') === 'recovery_session') {
      setAlertInfo({ msg: tr.recoverySessionBlocked, type: 'error' })
    }

    // BUG CORRIGIDO (validação adversarial final): resetPassword() usa o
    // flowType padrão do cliente (pkce, ver lib/supabase.ts) — o
    // code_verifier gerado por resetPasswordForEmail() fica guardado só no
    // navegador que pediu a redefinição. Se o link do e-mail for aberto em
    // outro navegador/aparelho (o caso mais comum: pediu no notebook, abriu
    // o e-mail no celular) ou já tiver sido usado, a troca do código pela
    // sessão falha DENTRO do SDK, silenciosamente — nenhum evento
    // PASSWORD_RECOVERY dispara e a pessoa só via a tela de login normal
    // sem entender por quê. getSupabase().auth.initialize() reaproveita a
    // mesma promise dessa troca (já iniciada na construção do client) e
    // devolve o erro, se houver, sem repetir a chamada.
    //
    // Sem o code_verifier (outro aparelho) o SDK nem tenta a troca e NÃO
    // devolve erro: o sinal é o `code` continuar na URL, porque a troca
    // bem-sucedida o remove.
    if (searchParams.get('mode') === 'reset') {
      getSupabase().auth.initialize().then(async ({ error }: { error: unknown }) => {
        const codigoNaoUsado = new URL(window.location.href).searchParams.has('code')
        if (error || codigoNaoUsado) {
          setMode('forgot_password')
          setAlertInfo({ msg: tr.recoveryLinkFailed, type: 'error' })
          return
        }
        if (linkConferido || !chegouPorLinkDeRecuperacao()) return
        linkConferido = true
        const { data: { session } } = await getSupabase().auth.getSession()
        if (session) await abrirRecuperacao(session)
      })
    }
  }, [searchParams, tr])

  // BUG CORRIGIDO (feature aprovada pelo usuário): `?mode=reset` só
  // acionava uma mensagem de sucesso fixa admitindo que a UI pra trocar a
  // senha não existia ("implementação pendente na UI para token") — o link
  // do e-mail de recuperação levava a usuária de volta pro login normal,
  // sem nenhum jeito de realmente definir a senha nova. O evento
  // PASSWORD_RECOVERY do Supabase (disparado quando ele detecta e troca o
  // código de recuperação da URL por uma sessão temporária) é o sinal
  // confiável — a query string por si só não garante que o link era
  // válido/não expirou.
  async function abrirRecuperacao(session: any) {
    // BUG CORRIGIDO (validação adversarial final, achado crítico): o
    // Supabase não marca uma sessão de recuperação de forma distinguível
    // no JWT (testado ao vivo: amr vem como [{"method":"otp"}], igual
    // qualquer outro fluxo de OTP) — sem isso, essa sessão dá acesso
    // total à conta via /painel, sem nunca precisar trocar a senha.
    // Marca explicitamente esta sessão (pelo session_id do próprio JWT)
    // em pending_password_recovery; proxy.ts bloqueia /painel e /admin
    // enquanto essa marcação existir. ResetPasswordForm.tsx apaga a
    // linha ao trocar a senha com sucesso.
    //
    // BUG CORRIGIDO (auditoria de segurança, 2026-08-30): o insert era
    // fire-and-forget (`.then(() => {})`, sem checar `error`) — a ÚNICA
    // barreira deste controle inteiro. Qualquer falha (rede, corrida
    // entre o evento disparar e o client atualizar a sessão, RLS) fazia
    // a marcação nunca existir e liberava a sessão de recuperação como
    // se fosse um login normal, em silêncio. Agora é aguardado e
    // verificado antes de avançar para a tela de troca de senha — se
    // falhar, a sessão é encerrada por segurança em vez de prosseguir.
    try {
      const sessionId = sessaoDoJwt(session?.access_token)
      if (!sessionId || !session?.user?.id) {
        throw new Error('JWT de recuperação sem session_id ou user.id')
      }
      const { error } = await getSupabase()
        .from('pending_password_recovery')
        .insert({ session_id: sessionId, user_id: session.user.id })
      // 23505 = esta sessão JÁ está marcada. A biblioteca de auth pode
      // emitir PASSWORD_RECOVERY mais de uma vez pro mesmo link (na troca
      // do código e de novo na inicialização); o segundo insert batia na
      // chave primária, caía no catch abaixo e ENCERRAVA a sessão — o
      // usuário via 'não foi possível validar este link' com um link
      // perfeitamente válido. Já marcada é o estado que queremos.
      if (error && error.code !== '23505') throw error

      setMode('reset_password')
      setAlertInfo(null)
    } catch (e) {
      console.error('[AuthContainer] Falha ao marcar sessão de recuperação, encerrando por segurança:', e)
      await getSupabase().auth.signOut()
      setAlertInfo({ msg: tr.recoveryLinkFailed, type: 'error' })
      setMode('forgot_password')
    }
  }

  useEffect(() => {
    const { data: { subscription } } = getSupabase().auth.onAuthStateChange(async (event: string, session: any) => {
      if (event === 'PASSWORD_RECOVERY') await abrirRecuperacao(session)
    })
    return () => subscription.unsubscribe()
  }, [])

  const handleSetAlert = (msg: string, type: 'success' | 'error') => {
    if (!msg) {
      setAlertInfo(null)
    } else {
      setAlertInfo({ msg, type })
    }
  }

  const navigateToForgot = (email: string) => {
    setForgotEmail(email)
    setMode('forgot_password')
    setAlertInfo(null)
  }

  return (
    <div style={{ maxWidth: 400, width: '100%', margin: '0 auto' }}>
      {mode !== 'forgot_password' && mode !== 'reset_password' && (
        <div className="auth-toggle">
          <button className={`toggle-btn ${mode === 'login' ? 'active' : ''}`} onClick={() => { setMode('login'); setAlertInfo(null); }}>
            {t('nav_login')}
          </button>
          <button className={`toggle-btn ${mode === 'register' ? 'active' : ''}`} onClick={() => { setMode('register'); setAlertInfo(null); }}>
            {t('auth_register_btn')}
          </button>
        </div>
      )}

      {alertInfo && (
        <div 
          role="alert"
          aria-live="assertive"
          style={{ 
            padding: '1rem', 
            marginBottom: '1rem', 
            borderRadius: 8, 
            fontSize: '0.9rem', 
            background: alertInfo.type === 'error' ? '#fef2f2' : '#f0fdf4', 
            color: alertInfo.type === 'error' ? '#dc2626' : '#15803d', 
            border: alertInfo.type === 'error' ? '1px solid #fecaca' : '1px solid #bbf7d0' 
          }}
        >
          {alertInfo.msg}
        </div>
      )}

      <LazyMotion features={domAnimation}>
      <AnimatePresence mode="wait">
        {mode === 'login' && (
          <m.div key="login" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }} transition={{ duration: 0.2 }}>
            <LoginForm
              onSetAlert={handleSetAlert}
              onNavigateToForgot={navigateToForgot}
              initialEmail={knownEmail}
            />
          </m.div>
        )}

        {mode === 'register' && (
          <m.div key="register" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
            <RegisterForm
              onSetAlert={handleSetAlert}
              onSuccess={(email) => { if (email) setKnownEmail(email); setMode('login') }}
            />
          </m.div>
        )}

        {mode === 'forgot_password' && (
          <m.div key="forgot" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.2 }}>
            <ForgotPasswordForm
              onSetAlert={handleSetAlert}
              onBack={() => { setKnownEmail(forgotEmail); setMode('login'); setAlertInfo(null); }}
              initialEmail={forgotEmail}
            />
          </m.div>
        )}

        {mode === 'reset_password' && (
          <m.div key="reset" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.2 }}>
            <ResetPasswordForm
              convidado={convidado}
              onSetAlert={handleSetAlert}
              onSuccess={() => setMode('login')}
              onBack={async () => {
                // BUG CORRIGIDO (validação adversarial final): sair desta
                // tela sem completar a troca de senha deveria encerrar a
                // sessão de recuperação (mesma postura de segurança do
                // bloqueio em proxy.ts) — não deixar uma sessão de
                // recuperação sem uso pendurada só porque a pessoa desistiu
                // do formulário em vez de fechar a aba.
                //
                // BUG CORRIGIDO (auditoria de segurança, 2026-08-30): isto só
                // chamava signOut() — a sessão parava de valer, mas a linha
                // em pending_password_recovery nunca era apagada (só o
                // caminho de sucesso, em ResetPasswordForm.tsx, apagava).
                // Sem job de limpeza para essa tabela, a linha ficava órfã
                // indefinidamente. Apaga explicitamente antes de encerrar a
                // sessão, já que aqui ainda temos o session_id em mãos.
                try {
                  const { data: { session } } = await getSupabase().auth.getSession()
                  const sessionId = sessaoDoJwt(session?.access_token)
                  if (sessionId) {
                    await getSupabase().from('pending_password_recovery').delete().eq('session_id', sessionId)
                  }
                } catch (e) {
                  console.error('[AuthContainer] Falha ao limpar sessão de recuperação pendente:', e)
                }
                await getSupabase().auth.signOut()
                setMode('login')
                setAlertInfo(null)
              }}
            />
          </m.div>
        )}
      </AnimatePresence>
      </LazyMotion>
    </div>
  )
}
