'use client'

import { useCallback, useEffect, useState } from 'react'
import { showToast } from '@/lib/toast'

type Pedido = { userId: string; nome: string | null; email: string | null; desistencias: number; pedidoEm: string; recusada: boolean }

/** Quem desistiu duas vezes em 12 meses e quer assinar de novo. Some quando não há ninguém. */
export default function PedidosDeLiberacao() {
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [salvando, setSalvando] = useState('')

  const carregar = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/subscriptions/release')
      if (!res.ok) throw new Error()
      setPedidos((await res.json()).pedidos)
    } catch {
      showToast('Não foi possível carregar os pedidos de liberação.', 'error')
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- busca inicial
  useEffect(() => { carregar() }, [carregar])

  const decidir = async (userId: string, decisao: 'liberada' | 'recusada') => {
    setSalvando(userId)
    try {
      const res = await fetch('/api/admin/subscriptions/release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, decisao }) })
      if (!res.ok) throw new Error()
      showToast(decisao === 'liberada' ? 'Liberado. A pessoa já pode assinar.' : 'Pedido recusado.', 'success')
      await carregar()
    } catch {
      showToast('Não foi possível salvar. Tente de novo.', 'error')
    } finally {
      setSalvando('')
    }
  }

  if (pedidos.length === 0) return null
  return (
    <section className="adm-card" aria-labelledby="liberacoes" style={{ marginBottom: '20px', padding: '16px 24px' }}>
      <h2 id="liberacoes" style={{ fontSize: '1rem', margin: 0 }}>Esperando a sua aprovação para assinar</h2>
      <p style={{ margin: '4px 0 12px', fontSize: '0.85rem', color: 'var(--adm-text-muted)' }}>Desistiram duas ou mais vezes em 12 meses. A liberação vale até a próxima desistência.</p>
      {pedidos.map(p => (
        <div key={p.userId} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--adm-border)' }}>
          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <strong>{p.nome || 'Sem nome'}</strong>
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{p.email || '-'} · {p.desistencias} desistências · pediu em {new Date(p.pedidoEm).toLocaleDateString('pt-BR')}{p.recusada && ' · recusado'}</div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="adm-btn adm-btn--sm adm-btn--primary" disabled={!!salvando} onClick={() => decidir(p.userId, 'liberada')}>Liberar</button>
            {!p.recusada && <button className="adm-btn adm-btn--sm adm-btn--outline" disabled={!!salvando} onClick={() => decidir(p.userId, 'recusada')}>Recusar</button>}
          </div>
        </div>
      ))}
    </section>
  )
}
