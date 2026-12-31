import React from 'react'

/** Linha única de uma tabela sem resultado. Com filtro ligado, oferece limpar. */
export default function LinhaVazia({ colunas, texto, filtrado = false, onLimpar }: {
  colunas: number
  /** O que dizer quando não há filtro (ex.: "Nenhum cupom criado."). */
  texto?: string
  filtrado?: boolean
  onLimpar?: () => void
}) {
  return (
    <tr>
      <td colSpan={colunas} style={{ textAlign: 'center', padding: '24px' }}>
        {filtrado ? 'Nenhum resultado com estes filtros.' : texto || 'Nenhum resultado.'}
        {filtrado && onLimpar && (
          <div style={{ marginTop: '12px' }}>
            <button type="button" className="adm-btn adm-btn--sm adm-btn--outline" onClick={onLimpar}>Limpar filtros</button>
          </div>
        )}
      </td>
    </tr>
  )
}
