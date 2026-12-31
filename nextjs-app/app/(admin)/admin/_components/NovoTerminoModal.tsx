'use client'

import React, { useState } from 'react'
import { useUmaVez } from '@/lib/hooks/useUmaVez'
import { useJanela } from '../_lib/useJanela'
import { encerraSozinhoEm, paraCampoDeData } from '../_lib/reabrir-leilao'

/** Confirmação de voltar ao ar um leilão cujo término já passou: só segue com um novo término no futuro. */
export default function NovoTerminoModal({ leilao, aoVivo, onConfirmar, onFechar }: {
  leilao: { title: string; date: string; ends_at: string | null }
  /** true = os lances abrem na hora; false = a rotina o coloca ao vivo em minutos. */
  aoVivo: boolean
  onConfirmar: (termino: string) => Promise<unknown>
  onFechar: () => void
}) {
  const [termino, setTermino] = useState('')
  const [erro, setErro] = useState('')
  const [confirmar, salvando] = useUmaVez(async () => {
    const data = new Date(termino)
    if (!termino || isNaN(data.getTime()) || data <= new Date()) return setErro('Escolha uma data e hora que ainda não passaram.')
    await onConfirmar(data.toISOString())
  })
  const janela = useJanela(true, () => { if (!salvando) onFechar() })

  return (
    <div className="adm-overlay open" style={{ zIndex: 1100 }} onClick={e => { if (e.target === e.currentTarget && !salvando) onFechar() }}>
      <div ref={janela} className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="novo-termino-titulo" style={{ maxWidth: '520px' }}>
        <h3 id="novo-termino-titulo" className="adm-modal-title">Voltar &quot;{leilao.title}&quot; ao ar?</h3>
        <p style={{ margin: '0 0 16px', fontSize: '.875rem', color: 'var(--adm-text-muted)' }}>
          O prazo deste leilão terminou em {encerraSozinhoEm(leilao).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          {leilao.ends_at ? '' : ' (48 horas depois do início)'}. Informe até quando ele fica aberto agora.
          Ele volta ao vivo {aoVivo ? 'na hora' : 'em até 5 minutos'}, e os lances já registrados são mantidos.
        </p>
        <div className="adm-field">
          <label htmlFor="novo-termino">Novo término *</label>
          <input
            id="novo-termino" type="datetime-local" autoFocus className="adm-input" min={paraCampoDeData(new Date())}
            value={termino} onChange={e => { setTermino(e.target.value); setErro('') }}
            aria-invalid={!!erro} aria-describedby={erro ? 'novo-termino-erro' : undefined}
          />
          {erro && <div id="novo-termino-erro" role="alert" style={{ fontSize: '.8rem', color: 'var(--adm-red)', marginTop: '6px' }}>{erro}</div>}
        </div>
        <div className="adm-modal-footer">
          <button type="button" className="adm-btn adm-btn--outline" disabled={salvando} onClick={onFechar}>Cancelar</button>
          <button type="button" className="adm-btn adm-btn--primary" disabled={salvando} onClick={confirmar}>{salvando ? 'Salvando...' : 'Voltar ao ar'}</button>
        </div>
      </div>
    </div>
  )
}
