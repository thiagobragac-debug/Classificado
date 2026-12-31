'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useDebounce } from 'use-debounce'
import { getSupabase } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { erroDoBanco } from '../_lib/erro-banco'
import { contemParaOr } from '../_lib/listagem'
import { usePagina, paginaAcabou } from '../_lib/usePagina'
import Paginacao from '../_components/Paginacao'
import LinhaVazia from '../_components/LinhaVazia'

const POR_PAGINA = 15

type Avaliacao = { id: string; seller_id: string | null; reviewer_id: string | null; rating: number | null; comment: string | null; created_at: string }
type Pessoa = { id: string; name: string | null; display_name: string | null; slug: string | null }

export default function AdminAvaliacoes() {
  const { confirm } = useConfirm()
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([])
  const [pessoas, setPessoas] = useState<Record<string, Pessoa>>({})
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [apagando, setApagando] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [busca] = useDebounce(search.trim(), 300)
  const [nota, setNota] = useState('')
  const [pagina, setPagina] = usePagina([busca, nota].join('|'))

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [pagina, busca, nota])

  async function carregar() {
    setLoading(true)
    const supabase = getSupabase()
    let q = supabase.from('seller_reviews').select('id, seller_id, reviewer_id, rating, comment, created_at', { count: 'exact' })
    if (nota) q = q.eq('rating', Number(nota))
    if (busca) {
      // Autor e vendedor ficam em outra tabela, sem ligação direta: acha as pessoas antes.
      const termo = contemParaOr(busca)
      const { data } = await supabase.from('profiles').select('id').or(`name.ilike.${termo},display_name.ilike.${termo}`).limit(200)
      const ids = (data || []).map((p: { id: string }) => p.id).join(',')
      q = q.or([`comment.ilike.${termo}`, ...(ids ? [`seller_id.in.(${ids})`, `reviewer_id.in.(${ids})`] : [])].join(','))
    }
    const inicio = (pagina - 1) * POR_PAGINA
    const { data, count, error } = await q.order('created_at', { ascending: false }).order('id').range(inicio, inicio + POR_PAGINA - 1)
    if (paginaAcabou(pagina, data, error)) return setPagina(pagina - 1)
    if (error) {
      showToast('Erro ao carregar avaliações: ' + erroDoBanco(error), 'error')
    } else {
      const linhas = (data || []) as Avaliacao[]
      const ids = [...new Set(linhas.flatMap(a => [a.seller_id, a.reviewer_id]).filter(Boolean))]
      const { data: perfis } = ids.length ? await supabase.from('profiles').select('id, name, display_name, slug').in('id', ids) : { data: [] }
      setPessoas(Object.fromEntries(((perfis || []) as Pessoa[]).map(p => [p.id, p])))
      setAvaliacoes(linhas)
      setTotal(count ?? 0)
    }
    setLoading(false)
  }

  const nomeDe = (id: string | null) => (id && (pessoas[id]?.display_name || pessoas[id]?.name)) || 'Desconhecido'

  const apagar = async (a: Avaliacao) => {
    if (apagando) return
    if (!(await confirm(`A avaliação de ${nomeDe(a.reviewer_id)} sobre ${nomeDe(a.seller_id)} some do site e a nota do vendedor é recalculada. Não dá para desfazer.`, 'Apagar esta avaliação?'))) return
    setApagando(a.id)
    const { data, error } = await getSupabase().from('seller_reviews').delete().eq('id', a.id).select('id')
    setApagando(null)
    if (error) return showToast('Erro ao apagar: ' + erroDoBanco(error), 'error')
    if (data?.length) showToast('Avaliação apagada.', 'success')
    else showToast('Nada foi apagado: a avaliação já não existe ou sua conta não tem permissão.', 'error')
    void carregar()
  }

  return (
    <>
      <div className="adm-page-header">
        <h1 className="adm-page-title">Avaliações de vendedores</h1>
        <p className="adm-page-sub">Veja o que os compradores escreveram e apague o que for ofensivo ou falso.</p>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por autor, vendedor ou comentário" type="search" className="adm-search-input" placeholder="Buscar por autor, vendedor ou comentário..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filtrar por nota" className="adm-select" value={nota} onChange={e => setNota(e.target.value)}>
            <option value="">Todas as notas</option>
            {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n === 1 ? '1 estrela' : `${n} estrelas`}</option>)}
          </select>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Autor</th>
                <th>Vendedor</th>
                <th>Nota</th>
                <th>Comentário</th>
                <th>Data</th>
                <th style={{ textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : avaliacoes.length === 0 ? (
                <LinhaVazia colunas={6} texto="Nenhuma avaliação recebida." filtrado={!!(search || nota)} onLimpar={() => { setSearch(''); setNota('') }} />
              ) : avaliacoes.map(a => {
                const slug = a.seller_id ? pessoas[a.seller_id]?.slug : null
                return (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 600 }}>{nomeDe(a.reviewer_id)}</td>
                    <td>{slug ? <Link href={`/vendedor/${slug}`} target="_blank" style={{ color: 'var(--adm-text)' }} title="Abrir o perfil em nova aba">{nomeDe(a.seller_id)}</Link> : nomeDe(a.seller_id)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{a.rating ?? '-'} de 5</td>
                    <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: '200px', maxWidth: '420px' }}>{a.comment || <span style={{ color: 'var(--adm-text-muted)' }}>Sem comentário</span>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleDateString('pt-BR')}</td>
                    <td style={{ textAlign: 'center' }}>
                      <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} disabled={apagando === a.id} onClick={() => apagar(a)}>Apagar</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Paginacao pagina={pagina} porPagina={POR_PAGINA} total={total} onMudar={setPagina} nome="avaliações" />
      </div>
    </>
  )
}
