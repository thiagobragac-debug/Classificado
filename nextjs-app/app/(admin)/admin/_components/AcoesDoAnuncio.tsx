'use client'
import React from 'react'

import Acao from './Acao'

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
