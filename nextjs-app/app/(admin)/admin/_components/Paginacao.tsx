import React from 'react'
import { intervaloPagina } from '../_lib/listagem'

/** Rodapé das listas do painel: "Mostrando de X até Y" e os botões de página. */
export default function Paginacao({ pagina, porPagina, total, onMudar, nome = 'itens' }: {
  pagina: number
  porPagina: number
  total: number
  onMudar: (pagina: number) => void
  nome?: string
}) {
  const paginas = Math.ceil(total / porPagina)
  const { de, ate } = intervaloPagina(pagina, porPagina, total)
  const forte = { color: 'var(--adm-text)' }

  return (
    <div style={{ padding: '16px 24px', borderTop: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', background: 'var(--adm-surface)', borderRadius: '0 0 var(--adm-r-xl) var(--adm-r-xl)' }}>
      <div style={{ fontSize: '14px', color: 'var(--adm-text-secondary)' }}>
        Mostrando de <strong style={forte}>{de}</strong> até <strong style={forte}>{ate}</strong> de <strong style={forte}>{total}</strong> {nome}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        <button type="button" className="adm-btn adm-btn--outline adm-btn--sm" disabled={pagina <= 1} onClick={() => onMudar(pagina - 1)}>Anterior</button>
        {Array.from({ length: paginas }, (_, i) => i + 1).map(n => {
          const distancia = Math.abs(pagina - n)
          if (paginas > 7 && n !== 1 && n !== paginas && distancia > 1) {
            return distancia === 2 ? <span key={n} style={{ padding: '0 8px', color: 'var(--adm-text-secondary)' }}>...</span> : null
          }
          return (
            <button
              key={n}
              type="button"
              aria-current={pagina === n ? 'page' : undefined}
              className={`adm-btn adm-btn--sm ${pagina === n ? 'adm-btn--primary' : 'adm-btn--outline'}`}
              style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              onClick={() => onMudar(n)}
            >
              {n}
            </button>
          )
        })}
        <button type="button" className="adm-btn adm-btn--outline adm-btn--sm" disabled={pagina >= paginas} onClick={() => onMudar(pagina + 1)}>Próxima</button>
      </div>
    </div>
  )
}
