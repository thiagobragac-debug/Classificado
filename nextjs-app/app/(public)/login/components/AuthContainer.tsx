'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { LoginForm } from './LoginForm'
import { RegisterForm, type RascunhoCadastro } from './RegisterForm'
import { ForgotPasswordForm } from './ForgotPasswordForm'
import { ResetPasswordForm } from './ResetPasswordForm'
import { useLang } from '@/lib/idioma/lang-context'
import { getSupabase } from '@/lib/supabase'
import type { Session } from '@supabase/supabase-js'
import { destinoDepoisDoLogin, getSafeRedirect } from '@/lib/seguranca/safe-redirect'
import { useVoltarFecha } from '@/lib/telas/voltar-fecha'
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
    recoveryLinkFailed: 'Este link já foi usado ou venceu. Digite seu e-mail abaixo para receber um novo.',
    confirmLinkFailed: 'Este link de confirmação já foi usado ou venceu. Se você já criou sua senha, volte e entre. Se não, digite seu e-mail abaixo para receber outro link.',
    confirming: 'Confirmando seu e-mail...',
  },
  es: {
    accountBlocked: 'Tu cuenta fue suspendida temporalmente. Contacta al soporte para más información.',
    recoverySessionBlocked: 'Este enlace es solo para restablecer tu contraseña. Inicia sesión normalmente para acceder a tu cuenta.',
    inviteLinkFailed: 'Esta invitación ya fue usada o venció. Escribe abajo el correo que recibió la invitación para crear tu contraseña.',
    recoveryLinkFailed: 'Este enlace ya fue usado o venció. Escribe tu correo abajo para recibir uno nuevo.',
    confirmLinkFailed: 'Este enlace de confirmación ya fue usado o venció. Si ya creaste tu contraseña, vuelve e ingresa. Si no, escribe tu correo abajo para recibir otro enlace.',
    confirming: 'Confirmando tu correo...',
  },
} as const

// O link do e-mail vale uma vez só; sem isto, o efeito repetido gastaria o código e a
// segunda tentativa diria que o link venceu. Outro link recarrega a página.
let linkConferido = false
const CHAVE_TROCA_IDIOMA = 'tc_cadastro_idioma'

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
  // Alternar entre Entrar e Criar Conta apagava o que já estava digitado. Só na memória da página.
  const [rascunho, setRascunho] = useState<RascunhoCadastro>({})
  // Trocar o idioma recarrega a página: o que foi digitado atravessa só essa recarga e é apagado em seguida.
  useEffect(() => {
    const guardado = sessionStorage.getItem(CHAVE_TROCA_IDIOMA)
    if (!guardado) return
    sessionStorage.removeItem(CHAVE_TROCA_IDIOMA)
    try {
      setRascunho(JSON.parse(guardado))
      setMode('register')
    } catch { /* conteúdo estranho: começa do zero */ }
  }, [])
  useEffect(() => {
    if (mode !== 'register') return
    const aoClicar = (e: MouseEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as Element | null)?.closest?.('a[data-lang]')) sessionStorage.setItem(CHAVE_TROCA_IDIOMA, JSON.stringify(rascunho))
    }
    document.addEventListener('click', aoClicar, true)
    return () => document.removeEventListener('click', aoClicar, true)
  }, [mode, rascunho])
  // Em tela pequena o aviso ficava acima da área visível.
  const avisoRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (alertInfo) avisoRef.current?.scrollIntoView({ block: 'center' }) }, [alertInfo])
  const [origem, setOrigem] = useState<'convite' | 'cadastro' | undefined>()
  // Quem acabou de se cadastrar já entra depois de criar a senha, e volta para onde estava.
  const [destinoDoCadastro, setDestinoDoCadastro] = useState<string | undefined>()

  useEffect(() => {
    if (searchParams.get('mode') === 'register') {
      setMode('register')
    }

    // Links de recuperação e de convite, montados em lib/emails/acesso-emails.ts.
    const modoDoLink = searchParams.get('mode')
    if (modoDoLink === 'confirmar' && !linkConferido) {
      linkConferido = true
      const token_hash = new URLSearchParams(window.location.hash.slice(1)).get('token_hash')
      const destino = getSafeRedirect(destinoDepoisDoLogin(searchParams) ?? null)
      window.history.replaceState(null, '', window.location.pathname)
      const confirmar = async () => {
        setAlertInfo({ msg: tr.confirming, type: 'success' })
        const { data, error } = token_hash
          ? await getSupabase().auth.verifyOtp({ token_hash, type: 'email' })
          : { data: { session: null }, error: null }
        if (error || !data.session) {
          setMode('forgot_password')
          return setAlertInfo({ msg: tr.confirmLinkFailed, type: 'error' })
        }
        // Quem fez o cadastro pode não ser o dono do e-mail: a senha é criada aqui.
        setOrigem('cadastro')
        setDestinoDoCadastro(destino)
        await abrirRecuperacao(data.session)
      }
      void confirmar()
    }
    if ((modoDoLink === 'convite' || modoDoLink === 'reset') && !linkConferido) {
      linkConferido = true
      const ehConvite = modoDoLink === 'convite'
      const token_hash = new URLSearchParams(window.location.hash.slice(1)).get('token_hash')
      // O código de acesso não fica no endereço nem no histórico.
      window.history.replaceState(null, '', window.location.pathname)
      const abrirLink = async () => {
        const { data, error } = token_hash
          ? await getSupabase().auth.verifyOtp({ token_hash, type: ehConvite ? 'invite' : 'recovery' })
          : { data: { session: null }, error: null }
        if (error || !data.session) {
          setMode('forgot_password')
          setAlertInfo({ msg: ehConvite ? tr.inviteLinkFailed : tr.recoveryLinkFailed, type: 'error' })
          return
        }
        await abrirRecuperacao(data.session)
        setOrigem(ehConvite ? 'convite' : undefined)
      }
      void abrirLink()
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito: não repetir quando só a função ou o texto muda
  }, [searchParams, tr])

  // Quem já entrou não precisa ver o formulário. getUser confere no servidor: uma sessão que só
  // existe neste aparelho mandaria ao painel, que devolveria para cá.
  useEffect(() => {
    const modo = searchParams.get('mode')
    if (searchParams.get('error') || (modo && modo !== 'register')) return
    let desmontou = false
    void (async () => {
      const auth = getSupabase().auth
      if (!(await auth.getSession()).data.session) return
      const { data } = await auth.getUser()
      if (!data.user || desmontou || linkConferido) return
      window.location.replace(getSafeRedirect(destinoDepoisDoLogin(searchParams) ?? null))
    })().catch(() => {})
    return () => { desmontou = true }
  }, [searchParams])

  // BUG CORRIGIDO (feature aprovada pelo usuário): `?mode=reset` só
  // acionava uma mensagem de sucesso fixa admitindo que a UI pra trocar a
  // senha não existia ("implementação pendente na UI para token") — o link
  // do e-mail de recuperação levava a usuária de volta pro login normal,
  // sem nenhum jeito de realmente definir a senha nova. O evento
  // PASSWORD_RECOVERY do Supabase (disparado quando ele detecta e troca o
  // código de recuperação da URL por uma sessão temporária) é o sinal
  // confiável — a query string por si só não garante que o link era
  // válido/não expirou.
  async function abrirRecuperacao(session: Session | null) {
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
    const { data: { subscription } } = getSupabase().auth.onAuthStateChange(async (event: string, session: Session | null) => {
      if (event === 'PASSWORD_RECOVERY') await abrirRecuperacao(session)
    })
    return () => subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito: não repetir quando só a função ou o texto muda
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

  // O "voltar" do celular em Recuperar Senha volta a Entrar, em vez de sair da página.
  const voltarDeEsqueci = () => { setKnownEmail(forgotEmail || knownEmail); setMode('login'); setAlertInfo(null) }
  useVoltarFecha(mode === 'forgot_password', voltarDeEsqueci)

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
          ref={avisoRef}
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
              aoDigitarEmail={setKnownEmail}
              initialEmail={knownEmail}
            />
          </m.div>
        )}

        {mode === 'register' && (
          <m.div key="register" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
            <RegisterForm
              onSetAlert={handleSetAlert}
              rascunho={rascunho}
              aoDigitar={setRascunho}
              onSuccess={(email) => { if (email) setKnownEmail(email); setRascunho({}); setMode('login') }}
            />
          </m.div>
        )}

        {mode === 'forgot_password' && (
          <m.div key="forgot" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.2 }}>
            <ForgotPasswordForm
              onSetAlert={handleSetAlert}
              onBack={voltarDeEsqueci}
              initialEmail={forgotEmail}
            />
          </m.div>
        )}

        {mode === 'reset_password' && (
          <m.div key="reset" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.2 }}>
            <ResetPasswordForm
              origem={origem}
              destino={destinoDoCadastro}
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
