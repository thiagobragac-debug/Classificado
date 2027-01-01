'use client'

import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import React, { useEffect, useState } from 'react'
import { useDebounce } from 'use-debounce'
import { showToast } from '@/lib/toast'
import { getSupabase } from '@/lib/dados/cliente'
import { normalizeCountry } from '@/lib/local/geo-utils'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { baixarCsv, montarCsv } from '../_lib/csv'
import { usePagina, paginaAcabou } from '../_lib/usePagina'
import Paginacao from '../_components/Paginacao'
import LinhaVazia from '../_components/LinhaVazia'
import Acao from '../_components/Acao'
import { AcessosDoUsuario, dataEHora, resumoDeVisitas, type Acessos } from '../_components/AcessosDoUsuario'

// Mapeia os rótulos exibidos na UI para os valores reais aceitos por
// /api/admin/users (status/plan) — ver STATUS_MAP/PLAN_MAP abaixo.
const STATUS_MAP: Record<string, string> = { 'Ativo': 'active', 'Bloqueado': 'blocked' }
const PLAN_MAP: Record<string, string> = { 'Premium': 'premium', 'Pro': 'pro', 'Grátis': 'free' }

const SITUACAO_ASSINATURA: Record<string, string> = { active: 'ativa', past_due: 'pagamento atrasado', cancelled: 'cancelada', canceled: 'cancelada', expired: 'vencida', pending: 'aguardando pagamento', free: 'sem assinatura', trialing: 'em teste' }
const SITUACAO_KYC: Record<string, string> = { approved: 'documentos aprovados', pending: 'documentos em análise', rejected: 'documentos recusados', none: 'nada enviado', not_submitted: 'nada enviado' }

type Usuario = {
  id: string
  name: string | null
  display_name: string | null
  email: string | null
  phone_whatsapp: string | null
  avatar_url: string | null
  city: string | null
  state: string | null
  country: string | null
  bio: string | null
  plan: string | null
  plan_expires_at: string | null
  subscription_status: string | null
  kyc_status: string | null
  is_blocked: boolean | null
  verified: boolean | null
  email_verified: boolean | null
  whatsapp_verified: boolean | null
  ads_count: number | null
  created_at: string
  acessos?: Acessos | null
}

const ACESSO_MAP: Record<string, string> = { 'Acessou hoje': 'hoje', 'Acessou em 7 dias': '7d', 'Acessou em 30 dias': '30d', 'Sem acesso há 30 dias': 'parados' }
const QUALQUER_ACESSO = 'Qualquer acesso'

// O quadro de exclusão fica no fim da janela: aparece já com o botão à vista.
const mostrarInteiro = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'end' })

export default function AdminUsuarios() {
  const { confirm } = useConfirm()
  const [users, setUsers] = useState<Usuario[]>([])
  const [loading, setLoading] = useState(true)

  const pageSize = 15
  // A rota carregava até 1.500 perfis de uma vez e a tela filtrava/paginava tudo em memória — acima
  // disso, usuários mais antigos somem da lista em silêncio. Agora busca/filtro/paginação rodam de
  // verdade no servidor via .range() em /api/admin/users.
  const [totalFiltered, setTotalFiltered] = useState(0)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  // handleBlockToggle não tinha guard de re-submit — um duplo clique disparava duas requisições
  // concorrentes a /api/admin/block-user. Mesmo padrão já usado em admin/assinaturas/page.tsx
  // (processingId).
  const [processingId, setProcessingId] = useState<string | null>(null)

  // Filters
  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebounce(search, 300)
  const [statusFilter, setStatusFilter] = useState('Todos os status')
  const [countryFilter, setCountryFilter] = useState('Todos os países')
  const [planFilter, setPlanFilter] = useState('Todos os planos')
  const [acessoFilter, setAcessoFilter] = useState(QUALQUER_ACESSO)
  const [currentPage, setCurrentPage] = usePagina([debouncedSearch, statusFilter, countryFilter, planFilter, acessoFilter].join('|'))

  // KPIs: contagens reais e globais (não afetadas pelo filtro/busca atual)
  const [counts, setCounts] = useState<{ total: number; assinantes: number; free: number; blocked: number; acessos?: { hoje: number; sete: number; trinta: number } | null }>({ total: 0, assinantes: 0, free: 0, blocked: 0 })

  // Modals state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const janelaConvite = useJanela(isInviteModalOpen, () => setIsInviteModalOpen(false))
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviting, setInviting] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [selectedUserForDetails, setSelectedUserForDetails] = useState<Usuario | null>(null)
  const janelaDetalhes = useJanela(!!selectedUserForDetails, () => setSelectedUserForDetails(null))
  // Exclusão (LGPD): null = fechada; texto = o e-mail digitado para confirmar.
  const [emailExclusao, setEmailExclusao] = useState<string | null>(null)
  const abrirDetalhes = (user: Usuario, excluir = false) => {
    setEmailExclusao(excluir ? '' : null)
    setSelectedUserForDetails(user)
  }
  const emailConfere = !!emailExclusao?.trim() && emailExclusao.trim().toLowerCase() === (selectedUserForDetails?.email || '').toLowerCase()

  useEffect(() => {
    loadCounts()
  }, [])

  useEffect(() => {
    // Seleção não sobrevive à troca de página/filtro: a ação em massa atingia
    // itens que já não estavam na tela.
    setSelectedIds([])
    loadUsers()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [currentPage, debouncedSearch, statusFilter, countryFilter, planFilter, acessoFilter])

  function buildParams(extra: Record<string, string> = {}) {
    const params = new URLSearchParams(extra)
    if (debouncedSearch) params.set('search', debouncedSearch)
    if (statusFilter !== 'Todos os status') params.set('status', STATUS_MAP[statusFilter] || '')
    if (countryFilter !== 'Todos os países') params.set('country', countryFilter)
    if (planFilter !== 'Todos os planos') params.set('plan', PLAN_MAP[planFilter] || '')
    if (acessoFilter !== QUALQUER_ACESSO) params.set('acesso', ACESSO_MAP[acessoFilter] || '')
    return params
  }

  // Esta função consultava user_secrets direto do browser (getSupabase(), sujeito a RLS). A policy de
  // user_secrets só libera auth.uid() = id, então o join `user_secrets(is_blocked, plan, email)` vinha
  // `null` para todo mundo que não fosse o próprio admin logado. Resultado real: "Assinantes" sempre
  // mostrava 0, o badge de plano nunca aparecia e o filtro Pro/Premium sempre devolvia lista vazia —
  // mesmo com assinaturas pagas de verdade no banco. Mesmo motivo pelo qual /api/admin/block-user já
  // existe como rota de servidor em vez de escrita direta do browser; /api/admin/users aplica o mesmo
  // padrão para leitura.
  async function loadUsers() {
    setLoading(true)
    try {
      const params = buildParams({ page: String(currentPage), pageSize: String(pageSize) })
      const res = await fetch('/api/admin/users?' + params.toString())
      const payload = await res.json()
      if (res.ok) {
        if (paginaAcabou(currentPage, payload.users)) return setCurrentPage(currentPage - 1)
        setUsers(payload.users || [])
        setTotalFiltered(payload.total || 0)
      } else {
        // Uma falha aqui deixava a tela em "0 usuários" sem nenhum aviso — indistinguível de uma base
        // realmente vazia.
        showToast('Erro ao carregar usuários: ' + (payload.error || res.statusText), 'error')
      }
    } catch (err) {
      showToast('Erro ao carregar usuários: ' + (err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  async function loadCounts() {
    try {
      const res = await fetch('/api/admin/users?counts=true')
      const payload = await res.json()
      if (res.ok) {
        setCounts(payload)
      } else {
        showToast('Erro ao carregar contadores: ' + (payload.error || res.statusText), 'error')
      }
    } catch (err) {
      showToast('Erro ao carregar contadores: ' + (err as Error).message, 'error')
    }
  }

  // is_blocked é coluna privilegiada: só o service_role escreve nela, e o
  // bloqueio precisa banir o usuário no Auth para derrubar a sessão ativa.
  // Por isso passa pela rota de servidor em vez do client do browser.
  const setBlocked = async (userIds: string[], blocked: boolean) => {
    const res = await fetch('/api/admin/block-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds, blocked }),
    })
    const payload = await res.json().catch(() => ({}))
    if (payload.cobrancaFalhou) {
      showToast('Conta bloqueada, mas a cobrança da assinatura não pôde ser cancelada. Abra Assinaturas e cancele por lá.', 'error')
    } else if (payload.assinaturasCanceladas > 0) {
      showToast('A cobrança da assinatura também foi cancelada.', 'success')
    }
    if (!res.ok) throw new Error(payload.error || 'Falha ao alterar status')
    const comLances: string[] = payload.lancesAoVivo ?? []
    if (comLances.length && await confirm(
      `${comLances.length === 1 ? 'Esta conta tem lances' : `${comLances.length} destas contas têm lances`} em leilão ao vivo e ainda pode vencer. Anular tira todos esses lances e cada lote volta ao maior que sobrar. Não dá para desfazer.`,
      'Anular os lances em leilões ao vivo?')) {
      const r = await Promise.all(comLances.map(id => getSupabase().rpc('anular_lances_da_conta', { p_user_id: id })))
      const falhou = r.some(x => x.error || !x.data?.success)
      showToast(falhou ? 'Nem todos os lances foram anulados. Abra o leilão e anule pelo histórico do lote.' : 'Lances anulados.', falhou ? 'error' : 'success')
    }
    return payload
  }

  const handleBlockToggle = async (userId: string, currentStatus: boolean) => {
    if (processingId) return
    const newStatus = !currentStatus
    // Bloquear derruba a sessão do usuário na hora (ban nativo do GoTrue, ver /api/admin/block-user) —
    // confirmado ao vivo que o login já falha imediatamente após a chamada. Não tinha nenhuma
    // confirmação, diferente de ações equivalentes em outras telas (cancelar assinatura, excluir
    // categoria/cupom/chave).
    if (newStatus && !(await confirm('Bloquear este usuário? O acesso dele é cortado imediatamente e, se houver assinatura, a cobrança é cancelada.'))) return
    setProcessingId(userId)
    try {
      await setBlocked([userId], newStatus)
      setUsers(users.map(u => u.id === userId ? { ...u, is_blocked: newStatus } : u))
      showToast(`Usuário ${newStatus ? 'bloqueado' : 'desbloqueado'} com sucesso!`, 'success')
      loadCounts()
    } catch (err) {
      showToast('Erro ao alterar status: ' + (err as Error).message, 'error')
    } finally {
      setProcessingId(null)
    }
  }

  const handleDeleteAccount = async (userId: string) => {
    if (processingId || !emailExclusao) return
    const nome = selectedUserForDetails?.name || emailExclusao.trim()
    if (!(await confirm('A conta, os anúncios, as fotos e as mensagens serão apagados agora, e a assinatura será cancelada. Não tem volta.',
      `Excluir a conta de ${nome}?`, { cancel: 'Não excluir', confirm: 'Sim, excluir', perigo: true }))) return
    setProcessingId(userId)
    try {
      const res = await fetch('/api/admin/delete-user', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, email: emailExclusao }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Falha ao excluir a conta')
      showToast(payload.arquivosFalharam ? 'Conta excluída, mas alguns arquivos não foram apagados. Veja o registro de erros em Monitoramento.' : 'Conta excluída.', payload.arquivosFalharam ? 'warning' : 'success')
      setSelectedUserForDetails(null)
      loadUsers()
      loadCounts()
    } catch (err) {
      showToast((err as Error).message, 'error')
    } finally {
      setProcessingId(null)
    }
  }

  // profiles.verified é coluna privilegiada (migration 20260822120400): o
  // update direto do browser não passa mais. A rota confere is_admin no
  // servidor antes de escrever com service_role.
  const handleVerifyToggle = async (userId: string, currentStatus: boolean) => {
    const newStatus = !currentStatus
    const nome = users.find(u => u.id === userId)?.name || 'este usuário'
    if (!(await confirm(
      newStatus
        ? 'O selo diz aos compradores que a identidade foi conferida. Um pedido de verificação pendente será aprovado junto. Confira os documentos em Verificações antes.'
        : 'O selo some do perfil e dos anúncios, e a verificação passa a constar como recusada.',
      newStatus ? `Dar o selo de verificado a ${nome}?` : `Retirar o selo de ${nome}?`))) return
    try {
      const res = await fetch('/api/admin/verify-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, verified: newStatus }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Falha ao atualizar')
      setUsers(users.map(u => u.id === userId ? { ...u, verified: newStatus } : u))
      showToast(`Usuário marcado como ${newStatus ? 'Verificado' : 'Não Verificado'}!`, 'success')
    } catch (err) {
      showToast('Erro ao alterar selo de verificação: ' + (err as Error).message, 'error')
    }
  }

  // Exportava só `filteredUsers` (os até 1.500 já carregados na tela, filtrados em memória) — com
  // paginação real, a tela só tem a página atual em memória. "Exportar CSV" busca de novo no servidor,
  // aplicando os mesmos filtros mas sem paginação (?export=true), pra exportar TODOS os resultados
  // filtrados, não só os 15 visíveis.
  const handleExport = async () => {
    setExporting(true)
    try {
      let exportUsers: Usuario[] = users
      try {
        const params = buildParams({ export: 'true' })
        const res = await fetch('/api/admin/users?' + params.toString())
        const payload = await res.json()
        if (res.ok) {
          exportUsers = payload.users || []
        } else {
          showToast('Erro ao exportar: ' + (payload.error || res.statusText), 'error')
          return
        }
      } catch (err) {
        showToast('Erro ao exportar: ' + (err as Error).message, 'error')
        return
      }

      const headers = ['Nome', 'Email', 'País', 'Plano', 'Status', 'Data Cadastro', 'Último acesso', 'Visitas em 30 dias', 'Dias com acesso em 30 dias']
      const rows = exportUsers.map(u => [
        u.name || '',
        u.email || '',
        normalizeCountry(u.country) || u.country || '',
        u.plan || 'Grátis',
        u.is_blocked ? 'Bloqueado' : 'Ativo',
        new Date(u.created_at).toLocaleDateString('pt-BR'),
        u.acessos?.ultimo ? dataEHora(u.acessos.ultimo) : '',
        u.acessos ? String(u.acessos.visitas) : '',
        u.acessos ? String(u.acessos.dias) : ''
      ])

      baixarCsv('usuarios_export.csv', montarCsv(headers, rows))
    } finally {
      setExporting(false)
    }
  }

  const toggleSelectAll = () => {
    if (selectedIds.length === users.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(users.map(u => u.id))
    }
  }

  const toggleSelect = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(sid => sid !== id))
    } else {
      setSelectedIds([...selectedIds, id])
    }
  }

  const handleBulkBlock = async (shouldBlock: boolean) => {
    if (selectedIds.length === 0) return
    if (shouldBlock && !(await confirm(`Bloquear ${selectedIds.length} usuário${selectedIds.length > 1 ? 's' : ''}? O acesso deles é cortado imediatamente e, se houver assinatura, a cobrança é cancelada.`))) return
    // Escrevia em profiles.is_blocked — coluna removida pela migration
    // 20260723072100_split_user_secrets.sql, ou seja, não bloqueava ninguém.
    try {
      await setBlocked(selectedIds, shouldBlock)
      setUsers(users.map(u => selectedIds.includes(u.id) ? { ...u, is_blocked: shouldBlock } : u))
      showToast(`${selectedIds.length} usuários ${shouldBlock ? 'bloqueados' : 'desbloqueados'}!`, 'success')
      setSelectedIds([])
      loadCounts()
    } catch (err) {
      showToast('Erro ao atualizar usuários: ' + (err as Error).message, 'error')
    }
  }

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inviteEmail) return
    
    setInviting(true)
    try {
      const res = await fetch('/api/admin/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao convidar')
      
      showToast('Convite enviado com sucesso para ' + inviteEmail, 'success')
      setIsInviteModalOpen(false)
      setInviteEmail('')
      loadUsers()
    } catch (err) {
      showToast((err as Error).message, 'error')
    } finally {
      setInviting(false)
    }
  }


  // KPIs: globais, vindos de loadCounts() — não dependem do filtro/busca atual
  const { total, assinantes, free, blocked, acessos } = counts

  return (
    <>
      <div className="adm-page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '24px' }}>
        <div>
          <h1 className="adm-page-title" style={{ margin: '0 0 8px 0' }}>Gerenciar Usuários</h1>
          <p className="adm-page-sub" style={{ margin: 0, color: 'var(--adm-text-muted)' }}>Verifique, bloqueie e gerencie os usuários do portal.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button className="adm-btn adm-btn--outline" onClick={handleExport} disabled={exporting}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            {exporting ? 'Exportando...' : 'Exportar CSV'}
          </button>
          <button className="adm-btn adm-btn--primary" onClick={() => setIsInviteModalOpen(true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Convidar Usuário
          </button>
        </div>
      </div>

      <div className="adm-stats-grid adm-stats-grid--dupla" style={{ marginBottom: '20px' }}>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val">{total}</div><div className="adm-stat-lbl">Total</div></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-blue)' }}>{assinantes}</div><div className="adm-stat-lbl">Assinantes</div></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-green)' }}>{free}</div><div className="adm-stat-lbl">Grátis</div></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-red)' }}>{blocked}</div><div className="adm-stat-lbl">Bloqueados</div></div>
        </div>
      </div>
      {acessos && (
        <div className="adm-stats-grid adm-stats-grid--dupla" role="group" aria-label="Pessoas que entraram no site" style={{ marginBottom: '20px' }}>
          {([['Acessou hoje', acessos.hoje, 'Acessaram hoje'], ['Acessou em 7 dias', acessos.sete, 'Acessaram em 7 dias'], ['Acessou em 30 dias', acessos.trinta, 'Acessaram em 30 dias'], ['Sem acesso há 30 dias', Math.max(0, total - acessos.trinta), 'Sem acesso há 30 dias']] as const).map(([filtro, n, rotulo]) => (
            <button key={filtro} type="button" className="adm-stat-card" aria-pressed={acessoFilter === filtro} title="Mostrar só estes na lista"
              onClick={() => setAcessoFilter(f => f === filtro ? QUALQUER_ACESSO : filtro)}
              style={{ font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', ...(acessoFilter === filtro ? { outline: '2px solid var(--adm-accent)' } : {}) }}>
              <div><div className="adm-stat-val">{n}</div><div className="adm-stat-lbl">{rotulo}</div></div>
            </button>
          ))}
        </div>
      )}

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por nome, nome público, e-mail ou telefone" type="search" className="adm-search-input" placeholder="Buscar por nome, nome público, e-mail ou telefone..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filtrar por status" className="adm-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option>Todos os status</option>
            <option>Ativo</option>
            <option>Bloqueado</option>
          </select>
          <select aria-label="Filtrar por país" className="adm-select" value={countryFilter} onChange={e => setCountryFilter(e.target.value)}>
            <option>Todos os países</option>
            <option>Brasil</option>
            <option>Argentina</option>
            <option>Uruguai</option>
            <option>Paraguai</option>
            <option>Bolívia</option>
          </select>
          <select aria-label="Filtrar por plano" className="adm-select" value={planFilter} onChange={e => setPlanFilter(e.target.value)}>
            <option>Todos os planos</option>
            <option>Premium</option>
            <option>Pro</option>
            <option>Grátis</option>
          </select>
          <select aria-label="Filtrar por último acesso" className="adm-select" value={acessoFilter} onChange={e => setAcessoFilter(e.target.value)}>
            {[QUALQUER_ACESSO, ...Object.keys(ACESSO_MAP)].map(o => <option key={o}>{o}</option>)}
          </select>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table adm-table--densa">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>
                  <input type="checkbox" style={{ accentColor: 'var(--adm-accent)' }}
                         checked={users.length > 0 && selectedIds.length === users.length}
                         onChange={toggleSelectAll}
                         title="Selecionar todos nesta página"
                         aria-label="Selecionar todos nesta página" />
                </th>
                <th>Usuário</th>
                <th className="adm-so-larga">País</th>
                <th>Plano</th>
                <th style={{ textAlign: 'center' }}>Anúncios</th>
                <th>Status</th>
                <th className="adm-so-larga">Cadastro</th>
                <th>Último acesso</th>
                <th style={{ textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : users.length === 0 ? (
                <LinhaVazia
                  colunas={9}
                  filtrado={!!search || statusFilter !== 'Todos os status' || countryFilter !== 'Todos os países' || planFilter !== 'Todos os planos' || acessoFilter !== QUALQUER_ACESSO}
                  onLimpar={() => { setSearch(''); setStatusFilter('Todos os status'); setCountryFilter('Todos os países'); setPlanFilter('Todos os planos'); setAcessoFilter(QUALQUER_ACESSO) }}
                />
              ) : users.map(user => {
                const plan = user.plan || 'Grátis'
                return (
                  <tr key={user.id} className={selectedIds.includes(user.id) ? 'adm-linha-marcada' : undefined}>
                    <td>
                      <input type="checkbox" style={{ accentColor: 'var(--adm-accent)' }} 
                             aria-label={`Selecionar ${user.name || 'usuário sem nome'}`}
                             checked={selectedIds.includes(user.id)}
                             onChange={() => toggleSelect(user.id)} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        {user.avatar_url ? (
                          <img src={user.avatar_url} alt="" style={{ width: '32px', height: '32px', flexShrink: 0, borderRadius: '50%', objectFit: 'cover' }} />
                        ) : (
                          <div style={{ width: '32px', height: '32px', flexShrink: 0, borderRadius: '50%', background: 'var(--adm-surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-text-muted)', fontWeight: 'bold' }}>
                            {user.name ? user.name.charAt(0).toUpperCase() : '?'}
                          </div>
                        )}
                        <div className="adm-usuario">
                          <button type="button" title="Ver detalhes" style={{ font: 'inherit', fontWeight: 600, cursor: 'pointer', color: 'var(--adm-accent)', background: 'none', border: 0, padding: 0, textAlign: 'left' }} onClick={() => abrirDetalhes(user)}>{user.name || 'Sem nome'}</button>
                          <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{user.email || user.phone_whatsapp || 'Sem contato'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="adm-so-larga">{normalizeCountry(user.country) || user.country || '-'}</td>
                    <td>
                      {plan === 'Premium' && <span className="adm-badge adm-badge--featured">⭐ Premium</span>}
                      {plan === 'Pro' && <span className="adm-badge adm-badge--verified">🔷 Pro</span>}
                      {plan === 'Grátis' && <span className="adm-badge" style={{ background: 'var(--adm-surface-3)', color: 'var(--adm-text-muted)' }}>Grátis</span>}
                    </td>
                    <td style={{ textAlign: 'center' }}>{user.ads_count || 0}</td>
                    <td>
                      {user.is_blocked ? (
                        <span className="adm-badge adm-badge--red">Bloqueado</span>
                      ) : (
                        <span className="adm-badge adm-badge--green">Ativo</span>
                      )}
                    </td>
                    <td className="adm-so-larga">{new Date(user.created_at).toLocaleDateString()}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {!user.acessos ? '-' : !user.acessos.ultimo ? 'Nunca entrou' : <>
                        {dataEHora(user.acessos.ultimo)}
                        <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{resumoDeVisitas(user.acessos)}</div>
                      </>}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <div className="adm-acoes">
                        <Acao lugar={1} icone="ver" rotulo="Ver" dica="Ver dados e histórico de acessos" onClick={() => abrirDetalhes(user)} />
                        <Acao lugar={2} icone="selo" rotulo={user.verified ? 'Com selo' : 'Dar selo'} cor={user.verified ? 'var(--adm-green)' : undefined}
                          dica={user.verified ? 'Tem o selo de verificado. Toque para retirar' : 'Dar o selo de verificado'} desligado={processingId === user.id} onClick={() => handleVerifyToggle(user.id, !!user.verified)} />
                        <Acao lugar={3} icone={user.is_blocked ? 'desbloquear' : 'bloquear'} rotulo={user.is_blocked ? 'Liberar' : 'Bloquear'} cor={user.is_blocked ? 'var(--adm-amber)' : undefined}
                          dica={user.is_blocked ? 'Está bloqueado. Toque para desbloquear' : 'Bloquear o acesso à conta'} desligado={processingId === user.id} onClick={() => handleBlockToggle(user.id, !!user.is_blocked)} />
                        <Acao lugar={4} icone="excluir" rotulo="Excluir" cor="var(--adm-red)" dica="Excluir a conta: pede o e-mail para confirmar" desligado={processingId === user.id} onClick={() => abrirDetalhes(user, true)} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <Paginacao pagina={currentPage} porPagina={pageSize} total={totalFiltered} onMudar={setCurrentPage} />
      </div>

      {selectedIds.length > 0 && (
        <div className="adm-bulk-bar" role="region" aria-label="Ações para os selecionados">
          <div className="adm-bulk-count">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            {selectedIds.length} selecionado(s) nesta página
          </div>
          <div className="adm-bulk-actions">
            <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => setSelectedIds([])}>Cancelar</button>
            <button className="adm-btn adm-btn--sm adm-btn--primary" style={{ background: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} onClick={() => handleBulkBlock(true)}>Bloquear</button>
            <button className="adm-btn adm-btn--sm adm-btn--primary" style={{ background: 'var(--adm-green)', borderColor: 'var(--adm-green)' }} onClick={() => handleBulkBlock(false)}>Desbloquear</button>
          </div>
        </div>
      )}

      {/* Invite Modal */}
      {isInviteModalOpen && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={e => { if (e.target === e.currentTarget) setIsInviteModalOpen(false) }}
        >
          <div ref={janelaConvite} style={{ background: 'var(--adm-surface)', padding: '30px', borderRadius: '12px', width: '400px', maxWidth: '90%' }}>
            <h2 style={{ margin: '0 0 15px 0' }}>Convidar Usuário</h2>
            <p style={{ color: 'var(--adm-text-muted)', marginBottom: '20px', fontSize: '0.9rem' }}>Um e-mail será enviado com um link, válido por 1 hora, para a pessoa criar a senha e entrar.</p>
            
            <form onSubmit={handleInviteUser}>
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 600, fontSize: '0.9rem' }}>E-mail do Usuário</label>
                <input 
                  type="email" 
                  value={inviteEmail} 
                  onChange={e => setInviteEmail(e.target.value)} 
                  required 
                  autoFocus
                  style={{ width: '100%', padding: '10px', borderRadius: '6px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg)', color: 'var(--adm-text)' }} 
                  placeholder="exemplo@email.com"
                />
              </div>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" className="adm-btn adm-btn--outline" onClick={() => setIsInviteModalOpen(false)}>Cancelar</button>
                <button type="submit" className="adm-btn adm-btn--primary" disabled={inviting}>
                  {inviting ? 'Enviando...' : 'Enviar Convite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Details Modal */}
      {selectedUserForDetails && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={e => { if (e.target === e.currentTarget) setSelectedUserForDetails(null) }}
        >
          <div ref={janelaDetalhes} style={{ background: 'var(--adm-surface)', padding: 'clamp(16px, 5vw, 30px)', borderRadius: '12px', width: '500px', maxWidth: '94%', maxHeight: '90vh', overflowY: 'auto', overflowWrap: 'anywhere' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ margin: 0 }}>Detalhes do Cadastro</h2>
              <button aria-label="Fechar" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }} onClick={() => setSelectedUserForDetails(null)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="24" height="24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                 {selectedUserForDetails.avatar_url ? (
                    <img src={selectedUserForDetails.avatar_url} alt="" style={{ width: '64px', height: '64px', borderRadius: '50%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'var(--adm-surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--adm-text-muted)', fontWeight: 'bold', fontSize: '24px' }}>
                      {selectedUserForDetails.name ? selectedUserForDetails.name.charAt(0).toUpperCase() : '?'}
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize: '1.2rem', fontWeight: 'bold' }}>{selectedUserForDetails.name || 'Sem nome'} {selectedUserForDetails.display_name && `(${selectedUserForDetails.display_name})`}</div>
                    <div style={{ color: 'var(--adm-text-muted)' }}>Membro desde {new Date(selectedUserForDetails.created_at).toLocaleDateString()}</div>
                  </div>
              </div>
              
              <div style={{ background: 'var(--adm-bg)', padding: '15px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '15px' }}>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Email</div>
                    <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {selectedUserForDetails.email || '-'}
                      {selectedUserForDetails.email_verified && <span title="Email Verificado" style={{ color: 'var(--adm-green)', fontSize: '14px' }}>✓</span>}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Telefone / WhatsApp</div>
                    <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {selectedUserForDetails.phone_whatsapp || '-'}
                      {selectedUserForDetails.whatsapp_verified && <span title="WhatsApp Verificado" style={{ color: 'var(--adm-green)', fontSize: '14px' }}>✓</span>}
                    </div>
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Biografia (Sobre)</div>
                    <div style={{ fontWeight: 500, fontSize: '0.9rem', color: selectedUserForDetails.bio ? 'inherit' : 'var(--adm-text-muted)' }}>
                      {selectedUserForDetails.bio || 'Sem biografia informada.'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>ID do Usuário</div>
                    <div style={{ fontWeight: 500, fontSize: '0.8rem', wordBreak: 'break-all' }}>{selectedUserForDetails.id}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Localização</div>
                    <div style={{ fontWeight: 500 }}>
                      {[selectedUserForDetails.city, selectedUserForDetails.state, normalizeCountry(selectedUserForDetails.country) || selectedUserForDetails.country].filter(Boolean).join(', ') || '-'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Plano e Assinatura</div>
                    <div style={{ fontWeight: 500 }}>
                      {selectedUserForDetails.plan || 'Grátis'} 
                      {selectedUserForDetails.subscription_status && ` (${SITUACAO_ASSINATURA[selectedUserForDetails.subscription_status] || selectedUserForDetails.subscription_status})`}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Validade do Plano</div>
                    <div style={{ fontWeight: 500 }}>
                      {selectedUserForDetails.plan_expires_at ? new Date(selectedUserForDetails.plan_expires_at).toLocaleDateString() : 'Vitalício / Indeterminado'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Selo KYC (Identidade)</div>
                    <div style={{ fontWeight: 500 }}>
                      {selectedUserForDetails.verified ? <span style={{ color: 'var(--adm-green)' }}>Verificado</span> : <span style={{ color: 'var(--adm-text-muted)' }}>Não verificado</span>}
                      {selectedUserForDetails.kyc_status && ` (${SITUACAO_KYC[selectedUserForDetails.kyc_status] || selectedUserForDetails.kyc_status})`}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Status da Conta</div>
                    <div style={{ fontWeight: 500 }}>{selectedUserForDetails.is_blocked ? <span style={{ color: 'var(--adm-red)' }}>Bloqueado</span> : <span style={{ color: 'var(--adm-green)' }}>Ativo</span>}</div>
                  </div>
                </div>
              </div>

              {emailExclusao === null && <AcessosDoUsuario key={selectedUserForDetails.id} userId={selectedUserForDetails.id} acessos={selectedUserForDetails.acessos ?? null} />}
            </div>
            
            {emailExclusao !== null && (
              <div ref={mostrarInteiro} style={{ marginTop: '20px', padding: '15px', border: '1px solid var(--adm-red)', borderRadius: '8px', scrollMarginBottom: '20px' }}>
                <strong>Excluir esta conta</strong>
                <p style={{ margin: '6px 0 12px', fontSize: '0.9rem' }}>
                  Apaga anúncios, fotos, documentos, mensagens enviadas e dados pessoais, e cancela a assinatura. Cobranças e lances ficam guardados sem nome. Não tem volta.
                </p>
                <div className="adm-field">
                  <label htmlFor="email-exclusao">Digite o e-mail da conta para confirmar</label>
                  <input id="email-exclusao" type="email" autoFocus className="adm-input" autoComplete="off" value={emailExclusao} onChange={e => setEmailExclusao(e.target.value)} />
                </div>
                <button className="adm-btn adm-btn--primary" style={{ background: 'var(--adm-red)', borderColor: 'var(--adm-red)', ...(emailConfere ? {} : { opacity: 0.45, cursor: 'not-allowed', boxShadow: 'none' }), marginTop: '12px' }}
                  disabled={!!processingId || !emailConfere}
                  onClick={() => handleDeleteAccount(selectedUserForDetails.id)}>
                  {processingId === selectedUserForDetails.id ? 'Excluindo...' : 'Excluir para sempre'}
                </button>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginTop: '20px' }}>
              {emailExclusao === null && (
                <button className="adm-btn adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} onClick={() => setEmailExclusao('')}>Excluir conta</button>
              )}
              <button className="adm-btn adm-btn--outline" onClick={() => setSelectedUserForDetails(null)}>Fechar Detalhes</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
