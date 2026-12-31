'use client'

import React, { useEffect, useState } from 'react'

/** Descrição do anúncio, limpa de códigos. sanitize-html é pesada: só é baixada quando isto aparece. */
export default function TextoDoAnuncio({ texto }: { texto: string | null }) {
  const [limpo, setLimpo] = useState('')
  useEffect(() => {
    let vivo = true
    import('@/lib/seguranca/sanitize').then(m => { if (vivo) setLimpo(m.sanitizeHtml(texto || '')) })
    return () => { vivo = false }
  }, [texto])

  return limpo
    ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} dangerouslySetInnerHTML={{ __html: limpo }} />
    : <span style={{ color: 'var(--adm-text-muted)' }}>{texto ? 'Carregando...' : 'Sem descrição'}</span>
}
