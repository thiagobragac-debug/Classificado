import React from 'react'

const ICONES = {
  ver: <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>,
  aprovar: <polyline points="20 6 9 17 4 12"/>,
  pausar: <><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></>,
  destacar: <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3"/>,
  selo: <><path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5z"/><polyline points="8.5 12 11 14.5 15.5 9.5"/></>,
  bloquear: <><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></>,
  desbloquear: <><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/></>,
  excluir: <><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V3h6v3"/></>,
  rejeitar: <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>,
}

/** Botão de ação das tabelas: ícone e nome embaixo, sempre no mesmo lugar da fileira. */
export default function Acao({ icone, rotulo, dica, cor, cheio, lugar, desligado, onClick }: {
  icone: keyof typeof ICONES; rotulo: string; dica: string; cor?: string; cheio?: boolean; desligado?: boolean; lugar: 1 | 2 | 3 | 4; onClick: () => void
}) {
  return (
    <button type="button" className={`adm-acao adm-acao--${lugar}`} title={dica} disabled={desligado} style={{ color: cor }} onClick={onClick}>
      <svg viewBox="0 0 24 24" fill={cheio ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONES[icone]}</svg>
      {rotulo}
    </button>
  )
}
