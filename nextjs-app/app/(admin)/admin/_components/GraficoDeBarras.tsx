'use client'
import React, { useState } from 'react'

export interface Barra { nome: string; curto: string; valor: number; detalhe?: string }

/** Menor número "redondo" e par que cabe o maior valor: a linha do meio também sai inteira. */
export function tetoDoEixo(maior: number) {
  if (maior <= 2) return 2
  const base = 10 ** Math.floor(Math.log10(maior))
  return [1, 2, 4, 6, 8, 10].map(n => n * base).find(n => n >= maior && n % 2 === 0) ?? 10 * base
}

/** Barras de uma medida só, sem biblioteca. O número aparece ao passar o mouse ou tocar; a tabela traz tudo. */
export default function GraficoDeBarras({ titulo, colunaNome, unidade, barras }: {
  titulo: string; colunaNome: string; unidade: [string, string]; barras: Barra[]
}) {
  const [ativa, setAtiva] = useState<number | null>(null)
  const teto = tetoDoEixo(Math.max(0, ...barras.map(b => b.valor)))
  // Poucos rótulos embaixo, sempre com a última barra à vista.
  const passo = Math.ceil(barras.length / 6)
  const b = ativa === null ? null : barras[ativa]
  const quanto = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? unidade[0] : unidade[1]}`

  return (
    <figure className="adm-grafico">
      <figcaption>{titulo}</figcaption>
      <div className="adm-grafico-area" aria-hidden="true" onMouseLeave={() => setAtiva(null)}>
        {[teto, teto / 2, 0].map(n => (
          <div key={n} className="adm-grafico-linha" style={{ bottom: `${(n / teto) * 100}%` }}><span>{n.toLocaleString('pt-BR')}</span></div>
        ))}
        <div className="adm-grafico-barras">
          {barras.map((x, i) => (
            <div key={x.nome} className="adm-grafico-coluna" data-ativa={ativa === i || undefined} onMouseEnter={() => setAtiva(i)} onClick={() => setAtiva(i)}>
              <div style={{ height: `${(x.valor / teto) * 100}%`, minHeight: x.valor ? 3 : 0 }} />
              {(barras.length - 1 - i) % passo === 0 && <span>{x.curto}</span>}
            </div>
          ))}
        </div>
        {b && ativa !== null && (
          <div className="adm-grafico-dica" style={ativa < barras.length / 2 ? { left: `${(ativa / barras.length) * 100}%` } : { right: `${((barras.length - 1 - ativa) / barras.length) * 100}%` }}>
            <strong>{quanto(b.valor)}</strong>
            <div>{b.nome}{b.detalhe ? ` · ${b.detalhe}` : ''}</div>
          </div>
        )}
      </div>
      <details>
        <summary>Ver em tabela</summary>
        <div tabIndex={0} role="region" aria-label={`${titulo}: tabela`} style={{ maxHeight: 220, overflowY: 'auto' }}>
          <table>
            <thead><tr><th>{colunaNome}</th><th>{unidade[1][0].toUpperCase() + unidade[1].slice(1)}</th></tr></thead>
            <tbody>{barras.map(x => <tr key={x.nome}><td>{x.nome}{x.detalhe ? ` (${x.detalhe})` : ''}</td><td>{x.valor.toLocaleString('pt-BR')}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
