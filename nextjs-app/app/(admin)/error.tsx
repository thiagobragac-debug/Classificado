'use client'

import { useEffect } from 'react'
import { logError } from '@/lib/monitoring'

// Sem isto, uma falha em qualquer tela do admin deixava a página em branco.
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { logError(error, { route: 'app/(admin)' }) }, [error])
  return (
    <div role="alert" style={{ maxWidth: 480, margin: '15vh auto', padding: '0 20px', textAlign: 'center' }}>
      <h1 style={{ fontSize: '1.4rem', marginBottom: 12 }}>Esta tela não carregou</h1>
      <p style={{ marginBottom: 20 }}>Tente de novo. Se continuar, abra Monitoramento para ver o erro registrado.</p>
      <button type="button" className="adm-btn adm-btn--primary" onClick={reset}>Tentar de novo</button>{' '}
      <a className="adm-btn adm-btn--outline" href="/admin">Voltar ao início</a>
    </div>
  )
}
