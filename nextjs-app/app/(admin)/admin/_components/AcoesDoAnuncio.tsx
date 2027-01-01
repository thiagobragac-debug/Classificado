'use client'
import React from 'react'

const ICONES = {
  ver: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>,
  aprovar: <polyline points="20 6 9 17 4 12"/>,
  pausar: <><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></>,
  destacar: <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3"/>,
  rejeitar: <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>,
}

function Acao({ icone, rotulo, dica, cor, cheio, lugar, onClick }: {
  icone: keyof typeof ICONES; rotulo: string; dica: string; cor?: string; cheio?: boolean; lugar: 1 | 2 | 3 | 4; onClick: () => void
}) {
  return (
    <button type="button" className={`adm-acao adm-acao--${lugar}`} title={dica} style={{ color: cor }} onClick={onClick}>
      <svg viewBox="0 0 24 24" fill={cheio ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONES[icone]}</svg>
      {rotulo}
    </button>
  )
}

/** Ações de um anúncio em uma fileira só. Cada ação tem lugar fixo, para não trocar de posição de uma linha para outra. */
export function AcoesDoAnuncio({ status, destacado, onVer, onAprovar, onPausar, onDestacar, onRejeitar }: {
  status: string; destacado: boolean
  onVer: () => void; onAprovar: () => void; onPausar: () => void; onDestacar: () => void; onRejeitar: () => void
}) {
  return (
    <div className="adm-acoes">
      <Acao lugar={1} icone="ver" rotulo="Ver" dica="Ver detalhes do anúncio" onClick={onVer} />
      {!['active', 'draft', 'deleted'].includes(status) && <Acao lugar={2} icone="aprovar" rotulo="Aprovar" dica="Aprovar e publicar" cor="var(--adm-green)" onClick={onAprovar} />}
      {status === 'active' && <Acao lugar={2} icone="pausar" rotulo="Pausar" dica="Pausar: o vendedor só volta ao ar com nova aprovação" onClick={onPausar} />}
      {status === 'active' && <Acao lugar={3} icone="destacar" cheio={destacado} rotulo={destacado ? 'Destacado' : 'Destacar'} cor={destacado ? 'var(--adm-amber)' : undefined}
        dica={destacado ? 'Está em destaque. Toque para remover' : 'Destacar (respeita o limite do plano do vendedor)'} onClick={onDestacar} />}
      {!['rejected', 'deleted', 'draft'].includes(status) && <Acao lugar={4} icone="rejeitar" rotulo="Rejeitar" dica="Recusar com motivo" cor="var(--adm-red)" onClick={onRejeitar} />}
    </div>
  )
}
