'use client'

import React, { useEffect, useState } from 'react'
import { useDebounce } from 'use-debounce'
import { getSupabase } from '@/lib/supabase'
import { imageUrl } from '@/lib/anuncios/storage'
import { showToast } from '@/lib/toast'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { getCurrencySymbol } from '@/lib/currency'
import { baixarCsv, montarCsv } from '../_lib/csv'
import { buscarTudo, contemParaOr, emLotes } from '../_lib/listagem'
import AnuncioDetalheModal from '../_components/AnuncioDetalheModal'
import RecusaModal from '../_components/RecusaModal'

const STATUS_LABEL: Record<string, string> = {
  active: 'Ativo', pending: 'Pendente', rejected: 'Rejeitado', paused: 'Pausado', expired: 'Expirado', draft: 'Rascunho', deleted: 'Excluído',
}

type Aviso = { ad_id: string; decisao: 'aprovado' | 'recusado'; enviado: boolean; criado_em: string }
const DECISAO_DO_STATUS: Record<string, Aviso['decisao']> = { active: 'aprovado', rejected: 'recusado' }

function AvisoPorEmail({ aviso, status }: { aviso?: Aviso; status: string }) {
  // Aviso de uma decisão que já não vale (ex.: aprovado e depois recusado) não aparece.
  if (!aviso || aviso.decisao !== DECISAO_DO_STATUS[status]) return null
  const quando = new Date(aviso.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return (
    <div
      style={{ fontSize: '12px', marginTop: '4px', color: aviso.enviado ? 'var(--adm-text-muted)' : 'var(--adm-red)' }}
      title={`E-mail de anúncio ${aviso.decisao}: ${aviso.enviado ? 'enviado ao vendedor' : 'não saiu'}`}
    >
      {aviso.enviado ? `✓ E-mail enviado ${quando}` : `E-mail não saiu ${quando}`}
    </div>
  )
}

type Anuncio = React.ComponentProps<typeof AnuncioDetalheModal>['ad'] & {
  id: string
  category_id: string
  updated_at: string
  expires_at: string | null
  featured: boolean | null
  pausado_pela_equipe?: boolean
}
type AnuncioExportado = Pick<Anuncio, 'id' | 'title_pt' | 'category_id' | 'price' | 'country' | 'status' | 'created_at' | 'profiles'>

export default function AdminAnuncios() {
  const { confirm } = useConfirm()
  const [ads, setAds] = useState<Anuncio[]>([])
  // Último e-mail de aprovação/recusa de cada anúncio da página.
  const [avisos, setAvisos] = useState<Record<string, Aviso>>({})
  const [loading, setLoading] = useState(true)

  // Filters
  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebounce(search, 300)
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [countryFilter, setCountryFilter] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 15
  // BUG CORRIGIDO: a tela carregava até 1.500 anúncios de uma vez e
  // filtrava/paginava em memória — acima disso, anúncios mais antigos
  // (inclusive pendentes) somem da lista em silêncio. Agora busca/filtro/
  // paginação rodam de verdade no servidor via .range().
  const [totalFiltered, setTotalFiltered] = useState(0)

  const [categories, setCategories] = useState<{ id: string; name_pt: string }[]>([])

  const [detalhe, setDetalhe] = useState<Anuncio | null>(null)
  const [recusaIds, setRecusaIds] = useState<string[] | null>(null)
  const [recusando, setRecusando] = useState(false)
  const [exportando, setExportando] = useState(false)

  // KPIs: contagens reais e globais (não afetadas pelo filtro/busca atual)
  const [counts, setCounts] = useState({ total: 0, ativos: 0, pendentes: 0, rejeitados: 0 })

  useEffect(() => {
    // Cartões do Dashboard linkam com ?status=... (lido do window para não exigir Suspense).
    const status = new URLSearchParams(window.location.search).get('status')
    if (status && ['active', 'pending', 'rejected'].includes(status)) setStatusFilter(status)
    loadCategories()
    loadCounts()
  }, [])

  useEffect(() => {
    // Seleção não sobrevive à troca de página/filtro: a ação em massa atingia
    // itens que já não estavam na tela.
    setSelectedIds([])
    loadAds()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [currentPage, debouncedSearch, statusFilter, categoryFilter, countryFilter])

  useEffect(() => {
    setCurrentPage(1)
  }, [debouncedSearch, statusFilter, categoryFilter, countryFilter])

  // Filtros da tela, usados pela lista e pela exportação.
  async function montarFiltro() {
    const supabase = getSupabase()
    // Busca cruza duas tabelas (título do anúncio, nome do vendedor) — o
    // PostgREST não faz OR entre colunas de tabelas diferentes numa query
    // só, então resolvemos os IDs de vendedor que batem primeiro (mesma
    // técnica já usada em /admin/denuncias e /admin/usuarios).
    let busca = ''
    if (debouncedSearch) {
      const { data: sellerMatch } = await supabase.from('profiles').select('id').ilike('name', `%${debouncedSearch}%`).limit(500)
      const sellerIds = (sellerMatch || []).map((p: { id: string }) => p.id)
      const orParts = [`title_pt.ilike.${contemParaOr(debouncedSearch)}`]
      if (sellerIds.length) orParts.push(`user_id.in.(${sellerIds.join(',')})`)
      busca = orParts.join(',')
    }
    return <Q extends { eq(coluna: string, valor: string): Q; ilike(coluna: string, padrao: string): Q; or(filtro: string): Q }>(q: Q) => {
      if (statusFilter) q = q.eq('status', statusFilter)
      if (categoryFilter) q = q.eq('category_id', categoryFilter)
      if (countryFilter) q = q.ilike('country', `%${countryFilter}%`)
      if (busca) q = q.or(busca)
      return q
    }
  }

  async function loadAds() {
    setLoading(true)
    const supabase = getSupabase()
    const from = (currentPage - 1) * pageSize
    const to = from + pageSize - 1

    const aplicarFiltro = await montarFiltro()
    const q = aplicarFiltro(supabase.from('ads').select('*, profiles(name)', { count: 'exact' }))
    const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to)

    if (!error && data) {
      setAds(data)
      void loadAvisos(data.map((a: { id: string }) => a.id))
      if (count !== null) setTotalFiltered(count)
    } else if (error) {
      // GAP CORRIGIDO: falha aqui deixava a tela em "0 anúncios" sem
      // nenhum aviso — indistinguível de base realmente vazia.
      showToast('Erro ao carregar anúncios: ' + error.message, 'error')
    }
    setLoading(false)
  }

  // Falha aqui só deixa a lista sem o registro do e-mail.
  async function loadAvisos(ids: string[]) {
    if (ids.length === 0) return
    const { data, error } = await getSupabase().from('avisos_anuncio')
      .select('ad_id, decisao, enviado, criado_em').in('ad_id', ids).order('criado_em', { ascending: true })
    if (error) { console.warn('[Anúncios] avisos por e-mail:', error.message); return }
    const ultimos = Object.fromEntries(((data || []) as Aviso[]).map(a => [a.ad_id, a]))
    setAvisos(antes => ({ ...antes, ...ultimos }))
  }

  async function loadCounts() {
    const supabase = getSupabase()
    const [r1, r2, r3, r4] = await Promise.all([
      supabase.from('ads').select('*', { count: 'exact', head: true }),
      supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'active'),
      supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('ads').select('*', { count: 'exact', head: true }).eq('status', 'rejected'),
    ])
    const firstError = [r1, r2, r3, r4].find(r => r.error)?.error
    if (firstError) showToast('Erro ao carregar contadores: ' + firstError.message, 'error')
    setCounts({ total: r1.count || 0, ativos: r2.count || 0, pendentes: r3.count || 0, rejeitados: r4.count || 0 })
  }

  async function loadCategories() {
    const supabase = getSupabase()
    const { data, error } = await supabase.from('categories').select('id, name_pt').order('sort_order', { ascending: true })
    if (data) setCategories(data)
    else if (error) showToast('Erro ao carregar categorias: ' + error.message, 'error')
  }

  // A decisão já está gravada quando isto roda: falha no e-mail só gera aviso.
  const avisarVendedores = async (ids: string[], decisao: 'aprovado' | 'recusado') => {
    let semEmail = 0
    for (const lote of emLotes(ids, 50)) {
      try {
        const res = await fetch('/api/admin/notify-ad-decision', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ adIds: lote, decisao }),
        })
        const corpo = await res.json().catch(() => null)
        semEmail += res.ok ? (corpo?.falhas || 0) : lote.length
      } catch {
        semEmail += lote.length
      }
    }
    void loadAvisos(ids)
    if (semEmail > 0) showToast(decisao === 'recusado'
      ? `A recusa foi gravada, mas o e-mail de aviso não saiu (${semEmail}). O motivo aparece no painel do vendedor.`
      : `A aprovação foi gravada, mas o e-mail de aviso ao vendedor não saiu (${semEmail}).`, 'warning', 7000)
  }

  const handleRecusar = async (motivo: string) => {
    if (!recusaIds || recusando) return
    setRecusando(true)
    const supabase = getSupabase()
    const results = await Promise.all(recusaIds.map(async id => {
      const { data, error } = await supabase.from('ads')
        .update({ status: 'rejected', rejection_reason: motivo })
        .eq('id', id).not('status', 'in', '(draft,deleted)').select('id')
      const erro = error?.message ?? (data?.length ? null : 'anúncio não encontrado, já excluído ou sem permissão')
      return { id, erro }
    }))
    const recusados = results.filter(r => !r.erro).map(r => r.id)
    const falhas = results.filter(r => r.erro)

    if (falhas.length === 0) showToast(recusados.length === 1 ? 'Anúncio recusado.' : `${recusados.length} anúncios recusados.`, 'success')
    else showToast(`${recusados.length} recusados, ${falhas.length} falharam: ${falhas[0].erro}`, 'error')

    setSelectedIds(prev => prev.filter(id => !recusados.includes(id)))
    setRecusando(false)
    setRecusaIds(null)
    loadAds()
    loadCounts()

    void avisarVendedores(recusados, 'recusado')
  }

  // O banco não aplica ao admin o limite de anúncios do plano: avisa antes de
  // aprovar além dele. Sem a função no banco, só não há aviso.
  const avisoDeLimite = async (ids: string[]): Promise<string> => {
    const { data, error } = await getSupabase().rpc('admin_anuncios_acima_do_limite', { p_ad_ids: ids })
    if (error) { console.warn('[Anúncios] limite do plano não conferido:', error.message); return '' }
    const acima = (data || []) as Array<{ nome: string | null; ativos: number; aprovando: number; maximo: number }>
    if (acima.length === 0) return ''
    const nomes = acima.slice(0, 5).map(v => `${v.nome || 'Sem nome'} (${v.ativos} ativos + ${v.aprovando}, limite ${v.maximo})`).join('; ')
    return ` Atenção: passa do limite do plano de ${nomes}${acima.length > 5 ? ` e mais ${acima.length - 5}` : ''}.`
  }

  // Anúncio reenviado com a validade antiga voltava a "expirado" minutos depois de aprovado.
  const mudancaDeStatus = (anuncio: { expires_at?: string | null } | undefined, status: string) =>
    status === 'active' && anuncio?.expires_at && new Date(anuncio.expires_at) < new Date()
      ? { status, expires_at: null } : { status }

  // Recebe o anúncio como está na tela, não só o id: a aprovação vale para o que foi lido.
  const handleStatusUpdate = async (anuncio: Anuncio, newStatus: string) => {
    const supabase = getSupabase()
    const adId: string = anuncio.id
    if (newStatus === 'active') {
      const limite = await avisoDeLimite([adId])
      const situacao = anuncio.status !== 'pending' ? ` Situação atual: ${STATUS_LABEL[anuncio.status] || anuncio.status}.` : ''
      if (!(await confirm(`"${anuncio.title_pt || 'Sem título'}" vai aparecer no site para todos.${situacao}${limite}`, 'Aprovar e publicar?'))) return
    }
    // Rascunho ainda é do vendedor e excluído não volta, mesmo se a tela estiver velha.
    let gravar = supabase.from('ads').update(mudancaDeStatus(anuncio, newStatus)).eq('id', adId).not('status', 'in', '(draft,deleted)')
    // O vendedor pode editar enquanto o anúncio está em análise: só publica o texto que foi lido.
    if (newStatus === 'active') gravar = gravar.eq('updated_at', anuncio.updated_at)
    const { data, error } = await gravar.select('id')
    if (!error && data && data.length > 0) {
      showToast(newStatus === 'active' ? 'Anúncio aprovado!' : `Anúncio atualizado para ${STATUS_LABEL[newStatus] || newStatus}!`, 'success')
      // BUG CORRIGIDO: com filtro/paginação real de servidor, um patch só
      // local deixava o anúncio visível na tela mesmo depois de deixar de
      // bater com o filtro de status atual (ex.: filtrar "Pendente" e
      // aprovar um item — ele sumiria sozinho antes, quando a lista inteira
      // era refiltrada em memória a cada render). Recarrega de verdade.
      loadAds()
      loadCounts()
      if (newStatus === 'active') void avisarVendedores([adId], 'aprovado')
    } else if (!error) {
      showToast(newStatus === 'active'
        ? 'Não foi aprovado: o anúncio mudou depois que você abriu a lista. Ela foi atualizada; confira de novo antes de aprovar.'
        : 'Nada mudou: o anúncio pode ter virado rascunho ou sido excluído.', 'error', 8000)
      loadAds()
    } else if (error.message.includes('Limite de') && error.message.includes('anuncios ativos')) {
      // BUG CORRIGIDO (3ª varredura de pré-lançamento, 2026-08-26): a
      // trigger enforce_ad_quota devolve uma mensagem em 1ª pessoa
      // endereçada ao VENDEDOR ("seu plano", "faca upgrade"), mas quem lê
      // o toast aqui é o ADMIN aprovando o anúncio — o texto cru confundia
      // o admin, que lia como se fosse sobre o próprio plano dele.
      showToast('Não é possível aprovar: o vendedor já atingiu o limite de anúncios ativos do plano dele. Ele precisa pausar outro anúncio ou fazer upgrade antes de aprovar este.', 'error')
    } else {
      showToast('Erro ao atualizar anúncio: ' + error.message, 'error')
    }
  }

  // GAP CORRIGIDO (revisão de regras de negócio, 2026-08-25): esta tela
  // nunca teve botão de destacar, apesar de plans.highlight_count ser
  // vendido em /planos. O banco já reforça quem pode escrever (guard_ad_
  // featured) e agora também quanto (limite de highlight_count do plano do
  // dono) — este botão é o único caminho de UI que usa isso.
  const handleToggleFeatured = async (adId: string, currentFeatured: boolean) => {
    const supabase = getSupabase()
    const { data, error } = await supabase.from('ads').update({ featured: !currentFeatured }).eq('id', adId).select()
    if (!error && data && data.length > 0) {
      setAds(ads.map(a => a.id === adId ? { ...a, featured: !currentFeatured } : a))
      showToast(currentFeatured ? 'Destaque removido.' : 'Anúncio destacado!', 'success')
    } else if (!error) {
      showToast('Nenhuma linha foi atualizada — verifique permissões ou se o registro ainda existe.', 'error')
    } else {
      showToast('Erro ao destacar: ' + error.message, 'error')
    }
  }

  const handleBulkStatusUpdate = async (newStatus: string) => {
    if (selectedIds.length === 0) return
    const supabase = getSupabase()

    // Só entra o que faz sentido aprovar: nem rascunho, nem excluído, nem já ativo.
    const alvo = ads.filter(a => selectedIds.includes(a.id) && !['draft', 'deleted', newStatus].includes(a.status))
    const fora = selectedIds.length - alvo.length
    if (alvo.length === 0) {
      showToast('Nenhum dos selecionados pode ser aprovado: são rascunhos, excluídos ou já estão ativos.', 'warning')
      return
    }
    const naoPendentes = alvo.filter(a => a.status !== 'pending').length
    const limite = newStatus === 'active' ? await avisoDeLimite(alvo.map(a => a.id)) : ''
    if (!(await confirm(
      `${alvo.length} ${alvo.length === 1 ? 'anúncio vai aparecer' : 'anúncios vão aparecer'} no site para todos.`
      + (naoPendentes ? ` ${naoPendentes} não ${naoPendentes === 1 ? 'está pendente' : 'estão pendentes'} (pausado, recusado ou expirado).` : '')
      + (fora ? ` ${fora} ${fora === 1 ? 'fica' : 'ficam'} de fora (rascunho, excluído ou já ativo).` : '')
      + limite,
      'Aprovar os selecionados?'))) return

    // BUG CORRIGIDO (teste do plano Grátis, 2026-08-25): um único .update()
    // com .in() é uma transação só — se qualquer anúncio do lote esbarrasse
    // na cota de anúncios do dono (trigger enforce_ad_quota), a transação
    // inteira abortava e NENHUM anúncio selecionado era aprovado, sem
    // indicar qual causou o erro. Atualizando um por um, os que podem ser
    // aprovados são aprovados, e os que falham continuam selecionados (e
    // identificáveis) pro admin decidir o que fazer.
    const results = await Promise.all(alvo.map(async (anuncio) => {
      const { id } = anuncio
      const { data, error } = await supabase.from('ads').update(mudancaDeStatus(anuncio, newStatus))
        .eq('id', id).eq('updated_at', anuncio.updated_at).not('status', 'in', '(draft,deleted)').select('id')
      const erro = error?.message ?? (data?.length ? null : 'o anúncio mudou depois que a lista foi aberta. Confira de novo antes de aprovar.')
      return { id, erro }
    }))

    const succeededIds = results.filter(r => !r.erro).map(r => r.id)
    const failed = results.filter(r => r.erro)

    if (failed.length === 0) {
      showToast(`${succeededIds.length} ${succeededIds.length === 1 ? 'anúncio aprovado' : 'anúncios aprovados'}!`, 'success')
    } else if (succeededIds.length === 0) {
      showToast(`Nenhum anúncio atualizado. Erro: ${failed[0].erro}`, 'error')
    } else {
      showToast(`${succeededIds.length} atualizados, ${failed.length} falharam: ${failed[0].erro}`, 'error')
    }

    setSelectedIds(failed.map(r => r.id)) // mantém selecionados só os que falharam, pra inspeção
    // BUG CORRIGIDO: mesmo motivo do handleStatusUpdate individual — recarrega
    // de verdade em vez de só corrigir o array local, pra itens que deixaram
    // de bater com o filtro atual sumirem da tela.
    loadAds()
    loadCounts()
    if (newStatus === 'active') void avisarVendedores(succeededIds, 'aprovado')
  }

  // Mesmo critério do botão da linha: rascunho nunca foi enviado, e o já recusado
  // receberia outro e-mail.
  const abrirRecusaEmMassa = () => {
    const alvo = ads.filter(a => selectedIds.includes(a.id) && !['draft', 'rejected', 'deleted'].includes(a.status)).map(a => a.id)
    const fora = selectedIds.length - alvo.length
    if (alvo.length === 0) {
      showToast('Nenhum dos selecionados pode ser recusado: são rascunhos, excluídos ou já estão recusados.', 'warning')
      return
    }
    if (fora > 0) showToast(`${fora} ${fora === 1 ? 'fica' : 'ficam'} de fora (rascunho, excluído ou já recusado).`, 'info')
    setRecusaIds(alvo)
  }

  const toggleSelectAll = () => {
    if (selectedIds.length === ads.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(ads.map(a => a.id))
    }
  }

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(sid => sid !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  // BUG CORRIGIDO: exportava só `filteredAds` (os até 1.500 já carregados na
  // tela, filtrados em memória) — com paginação real, a tela só tem a
  // página atual em memória. Busca de novo no servidor com os mesmos
  // filtros, sem paginação, pra exportar TODOS os resultados filtrados.
  const handleExport = async () => {
    setExportando(true)
    try {
      const supabase = getSupabase()
      const aplicarFiltro = await montarFiltro()
      const exportAds = await buscarTudo<AnuncioExportado>((de, ate) =>
        aplicarFiltro(supabase.from('ads').select('id, title_pt, category_id, price, country, status, created_at, profiles(name)'))
          .order('created_at', { ascending: false }).order('id').range(de, ate))

      baixarCsv('anuncios_export.csv', montarCsv(
        ['ID', 'Título', 'Vendedor', 'Categoria', 'Preço', 'País', 'Status', 'Data'],
        exportAds.map(a => [
          a.id, a.title_pt, a.profiles?.name, a.category_id, a.price || 0, a.country, a.status,
          new Date(a.created_at).toLocaleDateString('pt-BR'),
        ]),
      ))
    } catch (err) {
      showToast('Erro ao exportar: ' + (err as Error).message, 'error')
    } finally {
      setExportando(false)
    }
  }

  // Pagination logic
  const totalPages = Math.ceil(totalFiltered / pageSize)

  // KPIs: globais, vindos de loadCounts() — não dependem do filtro/busca atual
  const { total, ativos, pendentes, rejeitados } = counts

  return (
    <>
      <div className="adm-page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="adm-page-title">Gerenciar Anúncios</h1>
          {/* GAP CORRIGIDO (auditoria completa, 2026-08-25): o subtítulo
              prometia "destaque" e "remova". Na época esta tela não tinha
              nem um nem outro, só aprovar/rejeitar/pausar — texto foi
              ajustado. Destacar foi implementado numa rodada seguinte
              (revisão de regras de negócio, 2026-08-25) — "remova"
              (excluir anúncio) continua não existindo nesta tela. */}
          <p className="adm-page-sub">Aprove, rejeite, pause ou destaque anúncios do portal.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="adm-btn adm-btn--outline" onClick={handleExport} disabled={exportando}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            {exportando ? 'Exportando...' : 'Exportar CSV'}
          </button>
        </div>
      </div>

      {/* Mini Stats */}
      <div className="adm-stats-grid" style={{ marginBottom: '20px' }}>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val">{total}</div><div className="adm-stat-lbl">Total</div></div>
          <div className="adm-stat-icon adm-stat-icon--green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-accent)' }}>{ativos}</div><div className="adm-stat-lbl">Ativos</div></div>
          <div className="adm-stat-icon adm-stat-icon--green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-amber)' }}>{pendentes}</div><div className="adm-stat-lbl">Pendentes</div></div>
          <div className="adm-stat-icon adm-stat-icon--amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-red)' }}>{rejeitados}</div><div className="adm-stat-lbl">Rejeitados</div></div>
          <div className="adm-stat-icon adm-stat-icon--red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg></div>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por título ou vendedor" type="search" className="adm-search-input" placeholder="Buscar por título ou vendedor..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filtrar por status" className="adm-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="active">Ativo</option>
            <option value="pending">Pendente</option>
            <option value="rejected">Rejeitado</option>
            <option value="paused">Pausado</option>
            <option value="expired">Expirado</option>
            <option value="draft">Rascunho</option>
          </select>
          <select aria-label="Filtrar por categoria" className="adm-select" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
            <option value="">Todas as categorias</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name_pt}</option>)}
          </select>
          <select aria-label="Filtrar por país" className="adm-select" value={countryFilter} onChange={e => setCountryFilter(e.target.value)}>
            <option value="">Todos os países</option>
            <option value="brasil">Brasil</option>
            <option value="argentina">Argentina</option>
            <option value="uruguai">Uruguai</option>
            <option value="paraguai">Paraguai</option>
          </select>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>
                  <input 
                    type="checkbox" 
                    style={{ accentColor: 'var(--adm-accent)' }} 
                    checked={ads.length > 0 && selectedIds.length === ads.length}
                    onChange={toggleSelectAll}
                    aria-label="Selecionar todos nesta página"
                  />
                </th>
                <th>Anúncio</th>
                <th>Vendedor</th>
                <th>Preço</th>
                <th>País</th>
                <th>Status</th>
                <th>Data</th>
                <th style={{ textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : ads.map(ad => (
                <tr key={ad.id} style={{ background: selectedIds.includes(ad.id) ? 'var(--adm-surface-2)' : 'transparent' }}>
                  <td>
                    <input 
                      type="checkbox" 
                      style={{ accentColor: 'var(--adm-accent)' }} 
                      aria-label={`Selecionar "${ad.title_pt}"`}
                      checked={selectedIds.includes(ad.id)}
                      onChange={() => toggleSelect(ad.id)}
                    />
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <img src={imageUrl((ad.images && ad.images.length > 0) ? ad.images[0] : null, 'https://placehold.co/100x100?text=Sem+Foto')} alt="" style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover' }} />
                      <button type="button" onClick={() => setDetalhe(ad)} style={{ fontWeight: 600, color: 'var(--adm-text)', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', background: 'none', border: 'none', padding: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer' }} title="Ver detalhes do anúncio">
                        <strong>{ad.title_pt}</strong>
                      </button>
                    </div>
                  </td>
                  <td style={{ whiteSpace: 'nowrap', maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }} title={ad.profiles?.name || 'Desconhecido'}>
                    {ad.profiles?.name || 'Desconhecido'}
                  </td>
                  {/* BUG CORRIGIDO (aplicação de todos os achados de baixa prioridade
                      pendentes): mostrava o código ISO cru (ex.: "ARS 160.000,00")
                      pra qualquer anúncio não-BRL — agora usa o mesmo mapa de
                      símbolos canônico do resto do site (lib/currency.ts). */}
                  <td style={{ whiteSpace: 'nowrap' }}><strong>{getCurrencySymbol(ad.currency)} {Number(ad.price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{ad.country || '-'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {ad.status === 'active' && <span className="adm-badge adm-badge--green">Ativo</span>}
                    {ad.status === 'pending' && <span className="adm-badge adm-badge--amber">Pendente</span>}
                    {ad.status === 'rejected' && <span className="adm-badge adm-badge--red">Rejeitado</span>}
                    {ad.status === 'paused' && <span className="adm-badge" style={{ background: 'var(--adm-surface-3)' }}>{ad.pausado_pela_equipe ? 'Pausado pela equipe' : 'Pausado'}</span>}
                    {!['active', 'pending', 'rejected', 'paused'].includes(ad.status) && <span className="adm-badge">{STATUS_LABEL[ad.status] || ad.status}</span>}
                    <AvisoPorEmail aviso={avisos[ad.id]} status={ad.status} />
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(ad.created_at).toLocaleDateString()}</td>
                  <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', justifyContent: 'center' }}>
                      {!['active', 'draft', 'deleted'].includes(ad.status) && (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-green)', borderColor: 'var(--adm-green)' }} onClick={() => handleStatusUpdate(ad, 'active')} title="Aprovar">Aprovar</button>
                      )}
                      {!['rejected', 'deleted', 'draft'].includes(ad.status) && (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} onClick={() => setRecusaIds([ad.id])} title="Recusar com motivo">Rejeitar</button>
                      )}
                      {ad.status === 'active' && (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleStatusUpdate(ad, 'paused')} title="Pausar: o vendedor só volta ao ar com nova aprovação">Pausar</button>
                      )}
                      {ad.status === 'active' && (
                        <button
                          className="adm-btn adm-btn--sm adm-btn--outline"
                          style={ad.featured ? { color: 'var(--adm-amber)', borderColor: 'var(--adm-amber)' } : undefined}
                          onClick={() => handleToggleFeatured(ad.id, !!ad.featured)}
                          title={ad.featured ? 'Remover destaque' : 'Destacar (respeita o limite do plano do vendedor)'}
                        >
                          {ad.featured ? '★ Remover' : '☆ Destacar'}
                        </button>
                      )}
                      <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => setDetalhe(ad)} title="Ver detalhes do anúncio">Ver</button>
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
              Mostrando de <strong style={{ color: 'var(--adm-text)' }}>{totalFiltered === 0 ? 0 : ((currentPage - 1) * pageSize) + 1}</strong> até <strong style={{ color: 'var(--adm-text)' }}>{Math.min(currentPage * pageSize, totalFiltered)}</strong> de <strong style={{ color: 'var(--adm-text)' }}>{totalFiltered}</strong> anúncios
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
                // Show max 5 page buttons to avoid overflow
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
            <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => setSelectedIds([])}>
              Cancelar
            </button>
            <button className="adm-btn adm-btn--sm adm-btn--primary" style={{ background: 'var(--adm-green)', borderColor: 'var(--adm-green)' }} onClick={() => handleBulkStatusUpdate('active')}>
              Aprovar Todos
            </button>
            <button className="adm-btn adm-btn--sm adm-btn--primary" style={{ background: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} onClick={abrirRecusaEmMassa}>
              Rejeitar Todos
            </button>
          </div>
        </div>
      )}

      {detalhe && (
        <AnuncioDetalheModal
          ad={detalhe}
          categoria={categories.find(c => c.id === detalhe.category_id)?.name_pt || detalhe.category_id || 'Sem categoria'}
          onAprovar={() => { handleStatusUpdate(detalhe, 'active'); setDetalhe(null) }}
          onRecusar={() => { setRecusaIds([detalhe.id]); setDetalhe(null) }}
          onFechar={() => setDetalhe(null)}
        />
      )}

      {recusaIds && (
        <RecusaModal quantidade={recusaIds.length} enviando={recusando} onRecusar={handleRecusar} onFechar={() => setRecusaIds(null)} />
      )}
    </>
  )
}
