'use client'

import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import React, { useState } from 'react'

const MOTIVOS_PRONTOS = [
  'As fotos não mostram o item anunciado ou estão ilegíveis. Envie fotos reais do item.',
  'A descrição está incompleta. Informe os dados principais do item.',
  'O preço parece incorreto. Confira o valor e a unidade.',
  'O anúncio contém contato, link ou conteúdo não permitido no portal.',
]
const MAXIMO = 500

export default function RecusaModal({ quantidade = 1, titulo, explicacao, motivos = MOTIVOS_PRONTOS, enviando, onRecusar, onFechar }: {
  quantidade?: number
  titulo?: string
  explicacao?: string
  motivos?: string[]
  enviando: boolean
  onRecusar: (motivo: string) => void
  onFechar: () => void
}) {
  const [motivo, setMotivo] = useState('')
  const texto = motivo.trim()
  const janela = useJanela(true, () => { if (!enviando) onFechar() })

  return (
    <div
      className="adm-overlay open"
      style={{ zIndex: 1100 }}
      onClick={e => { if (e.target === e.currentTarget && !enviando) onFechar() }}
    >
      <div ref={janela} className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="recusa-titulo" style={{ maxWidth: '560px' }}>
        <h3 id="recusa-titulo" className="adm-modal-title">{titulo ? titulo : quantidade === 1 ? 'Recusar anúncio' : `Recusar ${quantidade} anúncios`}</h3>
        <p style={{ margin: '0 0 16px', fontSize: '.875rem', color: 'var(--adm-text-muted)' }}>
          {explicacao ? explicacao : quantidade === 1
            ? 'O anúncio sai do ar e o vendedor recebe este motivo por e-mail e no painel.'
            : 'Os anúncios saem do ar e cada vendedor recebe este mesmo motivo por e-mail e no painel.'}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '16px' }}>
          {motivos.map(m => (
            <button key={m} type="button" className="adm-btn adm-btn--sm adm-btn--outline" style={{ justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', height: 'auto' }} onClick={() => setMotivo(m)}>
              {m}
            </button>
          ))}
        </div>
        <div className="adm-field">
          <label htmlFor="recusa-motivo">Motivo *</label>
          <textarea id="recusa-motivo" autoFocus className="adm-textarea" maxLength={MAXIMO} value={motivo} onChange={e => setMotivo(e.target.value)} />
          <div style={{ fontSize: '.75rem', color: 'var(--adm-text-muted)', textAlign: 'right' }}>{motivo.length}/{MAXIMO}</div>
        </div>
        <div className="adm-modal-footer">
          <button type="button" className="adm-btn adm-btn--outline" disabled={enviando} onClick={onFechar}>Cancelar</button>
          <button type="button" className="adm-btn adm-btn--danger" disabled={!texto || enviando} onClick={() => onRecusar(texto)}>
            {enviando ? 'Recusando...' : 'Recusar'}
          </button>
        </div>
      </div>
    </div>
  )
}
