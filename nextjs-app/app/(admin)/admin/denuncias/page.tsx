'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useDebounce } from 'use-debounce'
import { getSupabase } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { logAdminAction } from '@/lib/seguranca/admin-audit'
import { buscarTudo, emLotes, intervaloPagina } from '../_lib/listagem'

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

type Denuncia = {
  id: string
  ad_id: string
  status: string
  severity: string
  reason: string
  created_at: string
  ads: { title_pt: string | null; slug: string } | null
  profiles: { name: string | null } | null
}

export default function AdminDenuncias() {
  const { confirm } = useConfirm()
  const [reports, setReports] = useState<Denuncia[]>([])
  const [loading, setLoading] = useState(true)

  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 15
  // BUG CORRIGIDO: a tela carregava até 1.500 denúncias de uma vez e
  // filtrava/paginava em memória — acima disso, denúncias mais antigas
  // (inclusive pendentes de alta gravidade) somem da lista em silêncio.
  // Agora busca/filtro/paginação rodam de verdade no servidor via .range().
  const [totalFiltered, setTotalFiltered] = useState(0)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // handleBanAd não tinha guard de re-submit — um duplo clique disparava
  // dois updates concorrentes em ads/reports. Mesmo padrão já usado em
  // admin/assinaturas/page.tsx (processingId).
  const [processingId, setProcessingId] = useState<string | null>(null)

  // Filters
  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebounce(search, 300)
  const [severityFilter, setSeverityFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // KPIs: contagens reais e globais (não afetadas pelo filtro/busca atual),
  // mesmo padrão já usado no dashboard e em /admin/verificacoes.
  const [counts, setCounts] = useState({ total: 0, pendentes: 0, altaGravidade: 0, resolvidas: 0 })

  useEffect(() => {
    loadCounts()
  }, [])

  // Aplica filtro inicial vindo por query string (ex.: cartão "Denúncias
  // Abertas" do Dashboard linkando pra cá com ?status=pending) — lido do
  // próprio window (sem useSearchParams) pra não exigir Suspense boundary
  // nesta página, que já é 100% client-rendered.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const statusParam = params.get('status')
    const severityParam = params.get('severity')
    if (statusParam && ['pending', 'resolved', 'dismissed'].includes(statusParam)) {
      setStatusFilter(statusParam)
    }
    if (severityParam && ['high', 'medium', 'low'].includes(severityParam)) {
      setSeverityFilter(severityParam)
    }
  }, [])

  useEffect(() => {
    // Seleção não sobrevive à troca de página/filtro: a ação em massa atingia
    // itens que já não estavam na tela.
    setSelectedIds([])
    loadReports()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [currentPage, debouncedSearch, severityFilter, statusFilter])

  useEffect(() => {
    setCurrentPage(1)
  }, [debouncedSearch, severityFilter, statusFilter])

  async function loadReports() {
    setLoading(true)
    const supabase = getSupabase()
    const from = (currentPage - 1) * pageSize
    const to = from + pageSize - 1

    let q = supabase.from('reports').select('*, ads(title_pt, slug), profiles!reporter_id(name)', { count: 'exact' })
    if (severityFilter) q = q.eq('severity', severityFilter)
    if (statusFilter) q = q.eq('status', statusFilter)

    // A busca cruza duas tabelas relacionadas (título do anúncio, nome do
    // denunciante) — o PostgREST não faz OR entre colunas de tabelas
    // diferentes numa query só, então resolvemos os IDs que batem em cada
    // uma primeiro e combinamos com .in() na query principal.
    if (debouncedSearch) {
      const term = `%${debouncedSearch}%`
      const [adsMatch, profilesMatch] = await Promise.all([
        supabase.from('ads').select('id').ilike('title_pt', term).limit(500),
        supabase.from('profiles').select('id').ilike('name', term).limit(500),
      ])
      const adIds = (adsMatch.data || []).map((a: { id: string }) => a.id)
      const reporterIds = (profilesMatch.data || []).map((p: { id: string }) => p.id)
      if (adIds.length === 0 && reporterIds.length === 0) {
        setReports([])
        setTotalFiltered(0)
        setLoading(false)
        return
      }
      const orParts: string[] = []
      if (adIds.length) orParts.push(`ad_id.in.(${adIds.join(',')})`)
      if (reporterIds.length) orParts.push(`reporter_id.in.(${reporterIds.join(',')})`)
      q = q.or(orParts.join(','))
    }

    const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to)

    if (!error && data) {
      setReports(data)
      if (count !== null) setTotalFiltered(count)
    } else if (error) {
      // GAP CORRIGIDO: falha aqui deixava a tela em "Nenhuma denúncia
      // encontrada" sem nenhum aviso — indistinguível de fila realmente vazia.
      showToast('Erro ao carregar denúncias: ' + error.message, 'error')
    }
    setLoading(false)
  }

  async function loadCounts() {
    const supabase = getSupabase()
    const [r1, r2, r3, r4] = await Promise.all([
      supabase.from('reports').select('*', { count: 'exact', head: true }),
      supabase.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('reports').select('*', { count: 'exact', head: true }).eq('severity', 'high').eq('status', 'pending'),
      supabase.from('reports').select('*', { count: 'exact', head: true }).in('status', ['resolved', 'dismissed']),
    ])
    const firstError = [r1, r2, r3, r4].find(r => r.error)?.error
    if (firstError) showToast('Erro ao carregar contadores: ' + firstError.message, 'error')
    setCounts({ total: r1.count || 0, pendentes: r2.count || 0, altaGravidade: r3.count || 0, resolvidas: r4.count || 0 })
  }

  const handleDismiss = async (id: string) => {
    if (!(await confirm('Dispensar esta denúncia como falso positivo? O anúncio continua como está.', 'Dispensar denúncia'))) return
    const supabase = getSupabase()
    const { data, error } = await supabase.from('reports').update({ status: 'dismissed', resolved_at: new Date().toISOString() }).eq('id', id).select()
    if (!error && data && data.length > 0) {
      logAdminAction(supabase, 'report_dismiss', 'report', id)
      showToast('Denúncia dispensada como falso positivo. O anúncio não foi alterado.', 'success')
      // BUG CORRIGIDO: com filtro/paginação real de servidor, um patch só
      // local deixava a denúncia visível mesmo depois de deixar de bater
      // com o filtro de status atual. Recarrega de verdade.
      loadReports()
      loadCounts()
    } else if (!error) {
      showToast('Nenhuma linha foi atualizada — verifique permissões ou se o registro ainda existe.', 'error')
    } else {
      showToast('Erro ao atualizar: ' + error.message, 'error')
    }
  }

  // Encerra denúncias sem mexer nos anúncios. Devolve quantas mudaram.
  async function encerrarDenuncias(ids: string[], status: 'resolved' | 'dismissed') {
    const supabase = getSupabase()
    let total = 0
    // Em lotes: os IDs vão na URL, que tem tamanho limitado.
    for (const lote of emLotes(ids, 100)) {
      const { data, error } = await supabase.from('reports')
        .update({ status, resolved_at: new Date().toISOString() })
        .in('id', lote).eq('status', 'pending').select('id')
      if (error) throw new Error(error.message)
      total += data?.length || 0
    }
    return total
  }

  // Remove do ar os anúncios denunciados e encerra as denúncias. Usado pela
  // ação individual e pela em massa.
  async function removerAnuncios(denuncias: { id: string; ad_id: string }[]) {
    if (processingId) return
    const adIds = [...new Set(denuncias.map(d => d.ad_id))]
    const mensagem = `Remover do ar ${plural(adIds.length, 'anúncio', 'anúncios')} e encerrar ${plural(denuncias.length, 'denúncia', 'denúncias')}? Os anúncios ficam como Recusado e deixam de aparecer no site. Dá para desfazer em "Reverter", que devolve o anúncio para revisão.`
    if (!(await confirm(mensagem, 'Remover anúncio do ar'))) return
    setProcessingId(denuncias[0].id)
    try {
      const supabase = getSupabase()
      // Anúncio já excluído pelo dono fica como está: 'rejected' permitiria ressuscitá-lo.
      const { data: removidos, error: adError } = await supabase.from('ads')
        .update({ status: 'rejected', rejection_reason: 'Removido após análise de denúncia. Revise as fotos, a descrição e o preço antes de reenviar, ou fale com o suporte.' }).in('id', adIds).neq('status', 'deleted').select('id')
      if (adError) return showToast('Erro ao remover anúncio: ' + adError.message, 'error')
      if (!removidos || removidos.length === 0) {
        return showToast('Nenhum anúncio foi alterado: já excluído pelo dono ou sem permissão. Use "Encerrar sem remover".', 'error')
      }
      const idsRemovidos = new Set(removidos.map((a: { id: string }) => a.id))
      const reportIds = denuncias.filter(d => idsRemovidos.has(d.ad_id)).map(d => d.id)
      logAdminAction(supabase, 'ban_ad', 'ad', [...idsRemovidos].join(','), { reportIds })

      // Aviso ao vendedor: a remoção já está gravada, então falha aqui não a desfaz.
      for (const lote of emLotes([...idsRemovidos], 50)) {
        void fetch('/api/admin/notify-ad-decision', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adIds: lote, decisao: 'recusado' }),
        }).then(r => r.json()).then(c => { if (c?.error || c?.falhas) throw new Error() })
          .catch(() => showToast('O anúncio foi removido, mas o e-mail de aviso ao vendedor não saiu.', 'warning'))
      }
      const encerradas = await encerrarDenuncias(reportIds, 'resolved')
      showToast(`${plural(removidos.length, 'anúncio removido', 'anúncios removidos')} do ar e ${plural(encerradas, 'denúncia encerrada', 'denúncias encerradas')}.`, 'success')
    } catch (err) {
      showToast('Anúncio removido, mas houve erro ao encerrar a denúncia: ' + (err as Error).message, 'error')
    } finally {
      setProcessingId(null)
      setSelectedIds([])
      loadReports()
      loadCounts()
    }
  }

  const handleRevert = async (id: string, adId: string | null) => {
    if (!(await confirm('Reabrir esta denúncia como pendente? Se o anúncio estiver recusado, ele volta para revisão (Pendente), ainda fora do ar.', 'Reverter decisão'))) return
    const supabase = getSupabase()
    
    if (adId) {
      // Volta o anúncio para pending para ser analisado novamente
      // Só se ele foi mesmo banido ('rejected'): reverter um falso positivo
      // tirava do ar um anúncio ativo que nunca tinha sido punido, e
      // ressuscitava anúncio excluído pelo dono.
      const { error: adError } = await supabase.from('ads').update({ status: 'pending' }).eq('id', adId).eq('status', 'rejected')
      if (adError) {
        return showToast('Erro ao reverter anúncio: ' + adError.message, 'error')
      }
    }

    const { data, error } = await supabase.from('reports').update({ status: 'pending', resolved_at: null }).eq('id', id).select()

    if (!error && data && data.length > 0) {
      logAdminAction(supabase, 'report_revert', 'report', id, { adId })
      showToast('Decisão revertida! Denúncia de volta para análise.', 'success')
      loadReports()
      loadCounts()
    } else if (!error) {
      showToast('Nenhuma linha foi atualizada — verifique permissões ou se o registro ainda existe.', 'error')
    } else {
      showToast('Erro ao reverter: ' + error.message, 'error')
    }
  }

  const handleResolveAll = async () => {
    const supabase = getSupabase()

    // BUG CORRIGIDO (achado de usabilidade, 2026-08-29): o confirm() usava
    // texto genérico ("TODAS as denúncias pendentes") porque a contagem real
    // (idsToResolve.length) só era calculada DEPOIS da confirmação — o admin
    // aprovava uma ação em massa sem saber se eram 3 ou 300 denúncias.
    // Agora os IDs são buscados ANTES do confirm() pra poder interpolar a
    // contagem real na própria pergunta.
    //
    // BUG CORRIGIDO (mantido): com paginação real, `reports` só tem a página
    // atual — "resolver todas as filtradas" precisa buscar os IDs no
    // servidor, não só os que já estão carregados na tela.
    let filtroBusca = ''
    if (debouncedSearch) {
      const term = `%${debouncedSearch}%`
      const [adsMatch, profilesMatch] = await Promise.all([
        supabase.from('ads').select('id').ilike('title_pt', term).limit(500),
        supabase.from('profiles').select('id').ilike('name', term).limit(500),
      ])
      const adIds = (adsMatch.data || []).map((a: { id: string }) => a.id)
      const reporterIds = (profilesMatch.data || []).map((p: { id: string }) => p.id)
      if (adIds.length === 0 && reporterIds.length === 0) return showToast('Nenhuma denúncia pendente nos filtros atuais.', 'success')
      const orParts: string[] = []
      if (adIds.length) orParts.push(`ad_id.in.(${adIds.join(',')})`)
      if (reporterIds.length) orParts.push(`reporter_id.in.(${reporterIds.join(',')})`)
      filtroBusca = orParts.join(',')
    }
    let ids: string[]
    try {
      const pendentes = await buscarTudo<{ id: string }>((de, ate) => {
        let q = supabase.from('reports').select('id').eq('status', 'pending')
        if (severityFilter) q = q.eq('severity', severityFilter)
        if (filtroBusca) q = q.or(filtroBusca)
        return q.order('id').range(de, ate)
      })
      ids = pendentes.map(r => r.id)
    } catch (err) {
      return showToast('Erro ao buscar denúncias pendentes: ' + (err as Error).message, 'error')
    }
    if (ids.length === 0) return showToast('Nenhuma denúncia pendente nos filtros atuais.', 'success')

    const mensagem = `Encerrar ${plural(ids.length, 'denúncia pendente', 'denúncias pendentes')} do filtro atual, em todas as páginas? Os anúncios denunciados NÃO são removidos: continuam no ar.`
    if (!(await confirm(mensagem, 'Encerrar sem remover anúncios'))) return
    await encerrarEAvisar(ids, 'resolved')
  }

  async function encerrarEAvisar(ids: string[], status: 'resolved' | 'dismissed') {
    try {
      const n = await encerrarDenuncias(ids, status)
      if (n === 0) return showToast('Nenhuma denúncia foi atualizada — verifique permissões ou se os registros ainda existem.', 'error')
      logAdminAction(getSupabase(), status === 'resolved' ? 'report_resolve' : 'report_dismiss', 'report', null, { reportIds: ids })
      showToast(`${plural(n, 'denúncia encerrada', 'denúncias encerradas')}. Nenhum anúncio foi alterado.`, 'success')
    } catch (err) {
      showToast('Erro ao atualizar denúncias: ' + (err as Error).message, 'error')
    } finally {
      setSelectedIds([])
      loadReports()
      loadCounts()
    }
  }

  const toggleSelectAll = () => {
    if (selectedIds.length === reports.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(reports.map((r: Denuncia) => r.id))
    }
  }

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(sid => sid !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  // Ações em massa: só as pendentes da seleção; as já encerradas ficam como estão.
  const handleBulk = async (acao: 'remover' | 'encerrar' | 'dispensar') => {
    const pendentes = reports.filter(r => selectedIds.includes(r.id) && r.status === 'pending')
    if (pendentes.length === 0) return showToast('Nenhuma denúncia pendente na seleção.', 'error')

    if (acao === 'remover') {
      const comAnuncio = pendentes.filter(r => r.ad_id)
      if (comAnuncio.length === 0) return showToast('As denúncias selecionadas não têm anúncio para remover.', 'error')
      return removerAnuncios(comAnuncio)
    }
    const qtd = plural(pendentes.length, 'denúncia pendente', 'denúncias pendentes')
    const ok = acao === 'encerrar'
      ? await confirm(`Encerrar ${qtd} como Resolvida? Os anúncios NÃO são removidos: continuam no ar.`, 'Encerrar sem remover anúncios')
      : await confirm(`Dispensar ${qtd} como falso positivo? Os anúncios continuam como estão.`, 'Dispensar denúncias')
    if (!ok) return
    await encerrarEAvisar(pendentes.map(r => r.id), acao === 'encerrar' ? 'resolved' : 'dismissed')
  }

  const totalPages = Math.ceil(totalFiltered / pageSize)
  const intervalo = intervaloPagina(currentPage, pageSize, totalFiltered)

  // KPIs: globais, vindos de loadCounts() — não dependem do filtro/busca atual
  const { total, pendentes, altaGravidade, resolvidas } = counts

  return (
    <>
      <div className="adm-page-header">
        <h1 className="adm-page-title">Central de Denúncias</h1>
        <p className="adm-page-sub">Gerencie os anúncios denunciados pelos usuários do portal.</p>
      </div>

      {altaGravidade > 0 && (
        <div style={{
          display: 'flex',
          background: 'linear-gradient(to right, rgba(239,68,68,0.1), rgba(239,68,68,0.02))',
          border: '1px solid rgba(239,68,68,0.3)',
          borderLeft: '4px solid var(--adm-red)',
          borderRadius: 'var(--adm-r-md)',
          padding: '16px 20px',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '24px',
          boxShadow: '0 4px 12px rgba(239,68,68,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              background: 'rgba(239,68,68,0.15)',
              borderRadius: '50%',
              padding: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--adm-red)'
            }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            </div>
            <div>
              <h4 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--adm-red)', fontWeight: 600 }}>Ação Necessária</h4>
              <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--adm-text-secondary)' }}>
                Existem <strong style={{ color: 'var(--adm-text)', fontWeight: 600 }}>{altaGravidade}</strong> denúncia{altaGravidade > 1 ? 's' : ''} de alta gravidade que requer{altaGravidade > 1 ? 'em' : ''} atenção imediata.
              </p>
            </div>
          </div>
          <button 
            className="adm-btn adm-btn--sm" 
            style={{ background: 'var(--adm-red)', color: '#fff', borderColor: 'var(--adm-red)' }}
            onClick={() => {
              setSeverityFilter('high')
              setStatusFilter('pending')
            }}
          >
            Revisar Agora
          </button>
        </div>
      )}

      <div className="adm-stats-grid" style={{ marginBottom: '20px' }}>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val">{total}</div><div className="adm-stat-lbl">Total Denúncias</div></div>
          <div className="adm-stat-icon adm-stat-icon--blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg></div>
        </div>
        <div className="adm-stat-card" style={{ borderColor: 'rgba(245,158,11,.3)' }}>
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-amber)' }}>{pendentes}</div><div className="adm-stat-lbl">Pendentes</div></div>
          <div className="adm-stat-icon adm-stat-icon--amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div>
        </div>
        <div className="adm-stat-card" style={{ borderColor: 'rgba(239,68,68,.3)' }}>
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-red)' }}>{altaGravidade}</div><div className="adm-stat-lbl">Alta Gravidade</div></div>
          <div className="adm-stat-icon adm-stat-icon--red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-accent)' }}>{resolvidas}</div><div className="adm-stat-lbl">Resolvidas</div></div>
          <div className="adm-stat-icon adm-stat-icon--green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por anúncio ou denunciante" type="search" className="adm-search-input" placeholder="Buscar por anúncio ou denunciante..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filtrar por gravidade" className="adm-select" value={severityFilter} onChange={e => setSeverityFilter(e.target.value)}>
            <option value="">Todas as gravidades</option>
            <option value="high">Alta</option>
            <option value="medium">Média</option>
            <option value="low">Baixa</option>
          </select>
          <select aria-label="Filtrar por status" className="adm-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="pending">Pendente</option>
            <option value="resolved">Resolvida</option>
            <option value="dismissed">Falso Positivo</option>
          </select>
          <button className="adm-btn adm-btn--danger adm-btn--sm" onClick={handleResolveAll}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            Encerrar pendentes sem remover anúncios
          </button>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>
                  <input type="checkbox" aria-label="Selecionar todos nesta página" style={{ accentColor: 'var(--adm-accent)' }}
                         checked={reports.length > 0 && selectedIds.length === reports.length}
                         onChange={toggleSelectAll} />
                </th>
                <th>Anúncio Denunciado</th>
                <th>Denunciante</th>
                <th>Motivo</th>
                <th>Gravidade</th>
                <th>Status</th>
                <th>Data</th>
                <th style={{ textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : reports.map(rep => (
                <tr key={rep.id} style={{ background: selectedIds.includes(rep.id) ? 'var(--adm-surface-2)' : 'transparent' }}>
                  <td>
                    <input type="checkbox" aria-label={`Selecionar "${rep.ads?.title_pt || 'denúncia'}"`} style={{ accentColor: 'var(--adm-accent)' }}
                           checked={selectedIds.includes(rep.id)}
                           onChange={() => toggleSelect(rep.id)} />
                  </td>
                  <td style={{ fontWeight: 600 }}>
                    {rep.ads?.title_pt ? (
                      <Link href={`/anuncio/${rep.ads.slug}`} target="_blank" style={{ color: 'var(--adm-text)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px' }} title="Abrir Anúncio em Nova Aba">
                        {rep.ads.title_pt}
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--adm-text-secondary)' }}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                      </Link>
                    ) : (
                      'Anúncio Excluído'
                    )}
                  </td>
                  <td>{rep.profiles?.name || 'Desconhecido'}</td>
                  <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: '160px', maxWidth: '320px' }}>{rep.reason}</td>
                  <td>
                    {rep.severity === 'high' && <span className="adm-badge adm-badge--red">Alta</span>}
                    {rep.severity === 'medium' && <span className="adm-badge adm-badge--amber">Média</span>}
                    {rep.severity === 'low' && <span className="adm-badge" style={{ background: 'var(--adm-surface-3)' }}>Baixa</span>}
                  </td>
                  <td>
                    {rep.status === 'pending' && (
                      <span className="adm-badge adm-badge--amber">Pendente</span>
                    )}
                    {rep.status === 'resolved' && (
                      <span className="adm-badge adm-badge--green">Resolvida</span>
                    )}
                    {rep.status === 'dismissed' && (
                      <span className="adm-badge" style={{ background: 'var(--adm-surface-3)', color: 'var(--adm-text-muted)' }}>Falso Positivo</span>
                    )}
                  </td>
                  <td>{new Date(rep.created_at).toLocaleDateString()}</td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', justifyContent: 'center' }}>
                      {rep.status === 'pending' ? (
                        <>
                          <button className="adm-btn adm-btn--sm adm-btn--outline" disabled={processingId === rep.id} onClick={() => handleDismiss(rep.id)} title="Falso positivo: encerra a denúncia sem mexer no anúncio">Dispensar</button>
                          {rep.ad_id && (
                            <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} disabled={processingId === rep.id} onClick={() => removerAnuncios([{ id: rep.id, ad_id: rep.ad_id }])} title="Tira o anúncio do ar e encerra a denúncia">Remover anúncio</button>
                          )}
                        </>
                      ) : (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleRevert(rep.id, rep.ad_id)} title="Reverter decisão">Reverter</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* PAGINATION FOOTER */}
        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', background: 'var(--adm-surface)', borderRadius: '0 0 var(--adm-r-xl) var(--adm-r-xl)' }}>
            <div style={{ fontSize: '14px', color: 'var(--adm-text-secondary)' }}>
              Mostrando de <strong style={{ color: 'var(--adm-text)' }}>{intervalo.de}</strong> até <strong style={{ color: 'var(--adm-text)' }}>{intervalo.ate}</strong> de <strong style={{ color: 'var(--adm-text)' }}>{totalFiltered}</strong> itens
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              <button 
                className="adm-btn adm-btn--outline adm-btn--sm" 
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              >
                Anterior
              </button>
              
              {Array.from({ length: totalPages }).map((_, i) => {
                if (totalPages > 7) {
                  if (i !== 0 && i !== totalPages - 1 && Math.abs(currentPage - 1 - i) > 1) {
                    if (Math.abs(currentPage - 1 - i) === 2) return <span key={i} style={{ padding: '0 8px', color: 'var(--adm-text-secondary)' }}>...</span>
                    return null
                  }
                }
                
                return (
                  <button 
                    key={i} 
                    className={`adm-btn adm-btn--sm ${currentPage === i + 1 ? 'adm-btn--primary' : 'adm-btn--outline'}`}
                    style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => setCurrentPage(i + 1)}
                  >
                    {i + 1}
                  </button>
                )
              })}

              <button 
                className="adm-btn adm-btn--outline adm-btn--sm" 
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              >
                Próxima
              </button>
            </div>
          </div>
      </div>

      {selectedIds.length > 0 && (
        <div style={{
          position: 'fixed', bottom: '24px', left: '50%', transform: 'translateX(-50%)',
          background: 'var(--adm-surface)', border: '1px solid var(--adm-border)',
          boxShadow: '0 10px 25px rgba(0,0,0,0.1)', padding: '12px 24px',
          borderRadius: '100px', display: 'flex', alignItems: 'center', gap: '20px', zIndex: 1000
        }}>
          <div style={{ fontWeight: 600, color: 'var(--adm-accent)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            {selectedIds.length} selecionado{selectedIds.length > 1 ? 's' : ''}
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', borderLeft: '1px solid var(--adm-border)', paddingLeft: '20px' }}>
            <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => setSelectedIds([])}>Cancelar</button>
            <button className="adm-btn adm-btn--sm adm-btn--danger" onClick={() => handleBulk('remover')}>Remover anúncios</button>
            <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleBulk('encerrar')}>Encerrar sem remover</button>
            <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleBulk('dispensar')}>Dispensar (falso positivo)</button>
          </div>
        </div>
      )}
    </>
  )
}
