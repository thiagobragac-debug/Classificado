'use client'

import React, { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { erroDoBanco } from '../_lib/erro-banco'
import { usePagina, paginaAcabou } from '../_lib/usePagina'
import { ACOES, CADASTROS, alvosDoRegistro, detalhesDoRegistro, nomeDaAcao, type Registro } from '../_lib/registro-acoes'
import Paginacao from '../_components/Paginacao'
import LinhaVazia from '../_components/LinhaVazia'

const POR_PAGINA = 20

/** Dia escolhido no filtro, no horário do computador. `soma` = 1 dá o começo do dia seguinte. */
const comecoDoDia = (dia: string, soma = 0) => {
  const [ano, mes, d] = dia.split('-').map(Number)
  return new Date(ano, mes - 1, d + soma).toISOString()
}

export default function AdminRegistro() {
  const [registros, setRegistros] = useState<Registro[]>([])
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)

  const [acao, setAcao] = useState('')
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [pagina, setPagina] = usePagina([acao, de, ate].join('|'))

  useEffect(() => {
    let vivo = true
    async function carregar() {
      setLoading(true)
      const supabase = getSupabase()
      let q = supabase.from('admin_audit_log').select('id, admin_id, action, target_type, target_id, details, created_at', { count: 'exact' })
      if (acao in ACOES) q = q.eq('action', acao)
      else if (acao) q = q.like('action', `${acao}.%`)
      if (de) q = q.gte('created_at', comecoDoDia(de))
      if (ate) q = q.lt('created_at', comecoDoDia(ate, 1))
      const inicio = (pagina - 1) * POR_PAGINA
      const { data, count, error } = await q.order('created_at', { ascending: false }).order('id').range(inicio, inicio + POR_PAGINA - 1)
      if (!vivo) return
      if (paginaAcabou(pagina, data, error)) return setPagina(pagina - 1)
      if (error) {
        showToast('Erro ao carregar o registro: ' + erroDoBanco(error), 'error')
      } else {
        const linhas = (data || []) as Registro[]
        setRegistros(linhas)
        setTotal(count ?? 0)
        const achados = await buscarNomes(linhas)
        if (!vivo) return
        setNomes(achados)
      }
      setLoading(false)
    }
    void carregar()
    return () => { vivo = false }
  }, [pagina, acao, de, ate, setPagina])

  return (
    <>
      <div className="adm-page-header">
        <h1 className="adm-page-title">Registro de ações</h1>
        <p className="adm-page-sub">Quem da equipe fez o quê, e quando. Só para consulta: nada aqui pode ser alterado.</p>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <select aria-label="Filtrar por ação" className="adm-select" value={acao} onChange={e => setAcao(e.target.value)}>
            <option value="">Todas as ações</option>
            <optgroup label="Mudanças nos cadastros">
              {Object.entries(CADASTROS).map(([tabela, [, plural]]) => <option key={tabela} value={tabela}>{plural}</option>)}
            </optgroup>
            <optgroup label="Outras ações">
              {Object.entries(ACOES).map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
            </optgroup>
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '.875rem', color: 'var(--adm-text-secondary)' }}>
            De <input type="date" className="adm-input" style={{ width: 'auto' }} value={de} max={ate || undefined} onChange={e => setDe(e.target.value)} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '.875rem', color: 'var(--adm-text-secondary)' }}>
            Até <input type="date" className="adm-input" style={{ width: 'auto' }} value={ate} min={de || undefined} onChange={e => setAte(e.target.value)} />
          </label>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>O que fez</th>
                <th>Detalhes</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : registros.length === 0 ? (
                <LinhaVazia colunas={4} texto="Nenhuma ação registrada ainda." filtrado={!!(acao || de || ate)} onLimpar={() => { setAcao(''); setDe(''); setAte('') }} />
              ) : registros.map(r => {
                const detalhes = detalhesDoRegistro(r)
                const alvos = (alvosDoRegistro(r)?.ids ?? []).map(id => nomes[id]).filter(Boolean)
                return (
                  <tr key={r.id} style={{ verticalAlign: 'top' }}>
                    <td style={{ whiteSpace: 'nowrap' }}>{new Date(r.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>{r.admin_id ? nomes[r.admin_id] || 'Administrador' : 'Conta excluída'}</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: '180px' }}>
                      <div style={{ fontWeight: 600 }}>{nomeDaAcao(r.action)}</div>
                      {alvos.length > 0 && (
                        <div style={{ fontSize: '.8rem', color: 'var(--adm-text-muted)' }}>{alvos.slice(0, 3).join(', ')}{alvos.length > 3 ? ` e mais ${alvos.length - 3}` : ''}</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: '220px' }}>
                      {detalhes.length === 0 ? <span style={{ color: 'var(--adm-text-muted)' }}>-</span> : (
                        <details>
                          <summary style={{ cursor: 'pointer', color: 'var(--adm-accent)' }}>{detalhes.length === 1 ? 'Ver 1 campo' : `Ver ${detalhes.length} campos`}</summary>
                          <dl style={{ margin: '8px 0 0', fontSize: '.85rem' }}>
                            {detalhes.map((d, i) => (
                              <div key={i} style={{ marginBottom: '6px' }}>
                                <dt style={{ fontWeight: 600, fontSize: '.75rem', color: 'var(--adm-text-muted)' }}>{d.campo}</dt>
                                <dd style={{ margin: 0 }}>{d.valor}</dd>
                              </div>
                            ))}
                          </dl>
                        </details>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={total} onMudar={setPagina} nome="ações" />
      </div>
    </>
  )
}

/** Nomes de quem fez e do que foi mexido. Falha aqui só deixa a linha sem o nome. */
async function buscarNomes(registros: Registro[]): Promise<Record<string, string>> {
  const ids = { profiles: new Set<string>(), ads: new Set<string>(), auction_events: new Set<string>() }
  for (const r of registros) {
    if (r.admin_id) ids.profiles.add(r.admin_id)
    const alvo = alvosDoRegistro(r)
    alvo?.ids.slice(0, 50).forEach(id => ids[alvo.tabela].add(id))
  }
  const supabase = getSupabase()
  const ler = async (tabela: keyof typeof ids, colunas: string) => {
    if (ids[tabela].size === 0) return []
    const { data, error } = await supabase.from(tabela).select(colunas).in('id', [...ids[tabela]].slice(0, 300))
    if (error) console.warn(`[Registro] nomes de ${tabela}:`, error.message)
    return (data || []) as unknown as Record<string, string | null>[]
  }
  const [pessoas, anuncios, leiloes] = await Promise.all([ler('profiles', 'id, name, display_name'), ler('ads', 'id, title_pt'), ler('auction_events', 'id, title')])
  return Object.fromEntries([...pessoas, ...anuncios, ...leiloes].map(l => [l.id, l.name || l.display_name || l.title_pt || l.title || '']))
}
