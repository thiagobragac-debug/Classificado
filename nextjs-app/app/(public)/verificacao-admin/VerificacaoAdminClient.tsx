'use client'

import { useEffect, useState } from 'react'
import type { AuthMFAListFactorsResponse } from '@supabase/supabase-js'
import { getSupabase } from '@/lib/supabase'

type Etapa =
  | { tipo: 'carregando' }
  | { tipo: 'erro' }
  | { tipo: 'inicio' }
  | { tipo: 'cadastro'; fatorId: string; qr: string; segredo: string }
  | { tipo: 'codigo'; fatores: string[] }

export default function VerificacaoAdminClient({ destino }: { destino: string }) {
  const [etapa, setEtapa] = useState<Etapa>({ tipo: 'carregando' })
  const [codigo, setCodigo] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    let ativo = true
    getSupabase().auth.mfa.listFactors().then(({ data, error }: AuthMFAListFactorsResponse) => {
      if (!ativo) return
      if (error || !data) return setEtapa({ tipo: 'erro' })
      // data.totp traz só os já confirmados.
      setEtapa(data.totp.length > 0 ? { tipo: 'codigo', fatores: data.totp.map((f) => f.id) } : { tipo: 'inicio' })
    })
    return () => { ativo = false }
  }, [])

  const cadastrar = async () => {
    setOcupado(true)
    setErro('')
    const { mfa } = getSupabase().auth
    try {
      // Cadastro começado e abandonado antes: descarta, senão o nome repetido é recusado.
      const { data: fatores } = await mfa.listFactors()
      for (const f of fatores?.all ?? []) {
        if (f.factor_type === 'totp' && f.status === 'unverified') await mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: 'Painel Tauze Class', issuer: 'Tauze Class' })
      if (error || !data) throw error
      setEtapa({ tipo: 'cadastro', fatorId: data.id, qr: data.totp.qr_code, segredo: data.totp.secret })
    } catch (e) {
      console.error('[MFA admin] Falha ao iniciar o cadastro:', e)
      setErro('Não foi possível iniciar o cadastro. Tente novamente.')
    } finally {
      setOcupado(false)
    }
  }

  const confirmar = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (etapa.tipo !== 'cadastro' && etapa.tipo !== 'codigo') return
    setOcupado(true)
    setErro('')
    const { mfa } = getSupabase().auth
    for (const factorId of etapa.tipo === 'cadastro' ? [etapa.fatorId] : etapa.fatores) {
      const { error } = await mfa.challengeAndVerify({ factorId, code: codigo })
      if (!error) {
        // Navegação completa: o servidor precisa receber o cookie da sessão nova.
        window.location.assign(destino)
        return
      }
    }
    setErro('Código incorreto ou vencido. Digite o código que aparece agora no aplicativo.')
    setCodigo('')
    setOcupado(false)
  }

  return (
    <div className="container" style={{ maxWidth: 440, padding: 'calc(var(--header-h) + 3rem) 1rem 3rem' }}>
      <h1 style={{ fontSize: '1.5rem', marginBottom: '0.75rem' }}>Verificação em duas etapas</h1>

      {etapa.tipo === 'carregando' && <p>Carregando...</p>}
      {etapa.tipo === 'erro' && <p role="alert">Não foi possível carregar a verificação. Recarregue a página.</p>}

      {etapa.tipo === 'inicio' && (
        <>
          <p style={{ marginBottom: '1.25rem' }}>
            O painel de administração exige um código do celular além da senha. Instale um aplicativo autenticador, como o Google Authenticator, e continue.
          </p>
          <button type="button" className="btn btn--accent btn--lg" onClick={cadastrar} disabled={ocupado}>
            {ocupado ? 'Aguarde...' : 'Configurar autenticador'}
          </button>
        </>
      )}

      {etapa.tipo === 'cadastro' && (
        <>
          <p>Leia o QR code com o aplicativo. Para ter uma reserva, leia também em um segundo celular antes de continuar.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URI gerada pelo Supabase, nada a otimizar */}
          <img src={etapa.qr} alt="QR code para o aplicativo autenticador" width={200} height={200} style={{ display: 'block', margin: '1rem auto', background: '#fff' }} />
          <p style={{ fontSize: '0.9rem', marginBottom: '1.25rem' }}>
            Sem câmera? Digite esta chave no aplicativo: <code data-testid="mfa-segredo" style={{ wordBreak: 'break-all' }}>{etapa.segredo}</code>
          </p>
        </>
      )}

      {etapa.tipo === 'codigo' && <p style={{ marginBottom: '1.25rem' }}>Digite o código que aparece no seu aplicativo autenticador.</p>}

      {(etapa.tipo === 'cadastro' || etapa.tipo === 'codigo') && (
        <form onSubmit={confirmar}>
          <label htmlFor="mfa-codigo" className="form-label">Código de 6 números</label>
          <input
            id="mfa-codigo"
            className="form-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
            style={{ margin: '0.5rem 0 1rem' }}
          />
          <button type="submit" className="btn btn--accent btn--lg" disabled={ocupado || codigo.length !== 6}>
            {ocupado ? 'Verificando...' : 'Confirmar'}
          </button>
        </form>
      )}

      {erro && <p role="alert" style={{ color: '#dc2626', marginTop: '1rem' }}>{erro}</p>}
    </div>
  )
}
