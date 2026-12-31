'use client'

import { erroDoBanco } from '@/app/(admin)/admin/_lib/erro-banco'
import React, { useEffect, useState } from 'react'
import { useDebounce } from 'use-debounce'
import { getSupabase } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { contemParaOr } from '../_lib/listagem'
import { whatsappDigitado } from '@/lib/contas/telefone-whatsapp'
import { usePagina, paginaAcabou } from '../_lib/usePagina'

type MensagemContato = {
  id: string
  name: string
  email: string | null
  phone: string | null
  subject: string
  message: string
  status: string
  created_at: string
  admin_reply: string | null
  replied_at: string
}

export default function AdminMensagensContato() {
  const [messages, setMessages] = useState<MensagemContato[]>([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null)

  const pageSize = 15
  // BUG CORRIGIDO: a tela carregava até 1.500 mensagens de uma vez e
  // filtrava/paginava em memória — acima disso, mensagens mais antigas
  // (inclusive pendentes) somem da lista em silêncio, sem nenhum aviso.
  // Agora busca/filtro/paginação rodam de verdade no servidor via .range().
  const [totalFiltered, setTotalFiltered] = useState(0)

  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebounce(search, 300)
  const [statusFilter, setStatusFilter] = useState('')
  const [currentPage, setCurrentPage] = usePagina([debouncedSearch, statusFilter].join('|'))

  // KPIs: contagens reais e globais (não afetadas pelo filtro/busca atual),
  // mesmo padrão já usado no dashboard e em /admin/verificacoes.
  const [total, setTotal] = useState(0)
  const [pendentes, setPendentes] = useState(0)
  const [resolvidas, setResolvidas] = useState(0)

  useEffect(() => {
    loadCounts()
  }, [])

  useEffect(() => {
    loadMessages()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [currentPage, debouncedSearch, statusFilter])

  async function loadMessages() {
    setLoading(true)
    const supabase = getSupabase()
    const from = (currentPage - 1) * pageSize
    const to = from + pageSize - 1

    let q = supabase.from('contact_messages').select('*', { count: 'exact' })
    if (debouncedSearch) {
      const term = contemParaOr(debouncedSearch)
      q = q.or(`name.ilike.${term},email.ilike.${term},subject.ilike.${term}`)
    }
    if (statusFilter) q = q.eq('status', statusFilter)

    const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to)

    if (paginaAcabou(currentPage, data, error)) return setCurrentPage(currentPage - 1)
    if (!error && data) {
      setMessages(data)
      if (count !== null) setTotalFiltered(count)
    } else if (error) {
      showToast('Erro ao carregar mensagens: ' + erroDoBanco(error), 'error')
    }
    setLoading(false)
  }

  async function loadCounts() {
    const supabase = getSupabase()
    const [r1, r2, r3] = await Promise.all([
      supabase.from('contact_messages').select('*', { count: 'exact', head: true }),
      supabase.from('contact_messages').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('contact_messages').select('*', { count: 'exact', head: true }).eq('status', 'resolved'),
    ])
    const firstError = [r1, r2, r3].find(r => r.error)?.error
    if (firstError) showToast('Erro ao carregar contadores: ' + erroDoBanco(firstError), 'error')
    setTotal(r1.count || 0)
    setPendentes(r2.count || 0)
    setResolvidas(r3.count || 0)
  }

  const handleSetStatus = async (id: string, status: 'resolved' | 'pending') => {
    const supabase = getSupabase()
    const updates: { status: string; resolved_at?: string | null } = { status }
    updates.resolved_at = status === 'resolved' ? new Date().toISOString() : null

    const { data, error } = await supabase.from('contact_messages').update(updates).eq('id', id).select()
    if (!error && data && data.length > 0) {
      showToast(status === 'resolved' ? 'Mensagem marcada como respondida.' : 'Mensagem reaberta.', 'success')
      // BUG CORRIGIDO: com filtro/paginação real de servidor, um patch só
      // local deixava a mensagem visível mesmo depois de deixar de bater
      // com o filtro de status atual. Recarrega de verdade.
      loadMessages()
      loadCounts()
    } else if (!error) {
      showToast('Nenhuma linha foi atualizada — verifique permissões ou se o registro ainda existe.', 'error')
    } else {
      showToast('Erro ao atualizar: ' + erroDoBanco(error), 'error')
    }
  }

  const handleSendReply = async (id: string) => {
    const reply = (replyDrafts[id] || '').trim()
    if (reply.length < 5) return showToast('Escreva uma resposta com pelo menos 5 caracteres.', 'error')

    setSendingReplyId(id)
    try {
      const res = await fetch('/api/admin/contact-messages/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, reply }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || 'Falha ao enviar resposta')
      if (payload.warning) showToast(payload.warning, 'error')
      else showToast('Resposta enviada!', 'success')
      setReplyDrafts(prev => { const next = { ...prev }; delete next[id]; return next })
      loadMessages()
      loadCounts()
    } catch (err) {
      showToast('Erro: ' + erroDoBanco(err as Error), 'error')
    }
    setSendingReplyId(null)
  }

  const totalPages = Math.ceil(totalFiltered / pageSize)

  return (
    <>
      <div className="adm-page-header">
        <h1 className="adm-page-title">Mensagens de Contato</h1>
        <p className="adm-page-sub">Mensagens enviadas pelo formulário &quot;Fale Conosco&quot; e pedidos da página &quot;Divulgue seu leilão&quot;.</p>
      </div>

      <div className="adm-stats-grid" style={{ marginBottom: '20px' }}>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val">{total}</div><div className="adm-stat-lbl">Total</div></div>
        </div>
        <div className="adm-stat-card" style={{ borderColor: 'rgba(245,158,11,.3)' }}>
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-amber)' }}>{pendentes}</div><div className="adm-stat-lbl">Pendentes</div></div>
        </div>
        <div className="adm-stat-card">
          <div><div className="adm-stat-val" style={{ color: 'var(--adm-accent)' }}>{resolvidas}</div><div className="adm-stat-lbl">Respondidas</div></div>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por nome, e-mail ou assunto" type="search" className="adm-search-input" placeholder="Buscar por nome, e-mail ou assunto..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select aria-label="Filtrar por status" className="adm-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="pending">Pendente</option>
            <option value="resolved">Respondida</option>
          </select>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Contato</th>
                <th>Assunto</th>
                <th>Status</th>
                <th>Data</th>
                <th style={{ textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : messages.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '20px' }}>Nenhuma mensagem encontrada.</td></tr>
              ) : messages.map(msg => (
                <React.Fragment key={msg.id}>
                  <tr style={{ cursor: 'pointer' }} onClick={() => setExpandedId(expandedId === msg.id ? null : msg.id)}>
                    <td style={{ fontWeight: 600 }}>{msg.name}</td>
                    <td>
                      {msg.email && <div>{msg.email}</div>}
                      {msg.phone && <div style={{ fontSize: '.8rem', color: 'var(--adm-text-secondary)' }}>{msg.phone}</div>}
                    </td>
                    <td>{msg.subject}</td>
                    <td>
                      {msg.status === 'pending' ? (
                        <span className="adm-badge adm-badge--amber">Pendente</span>
                      ) : (
                        <span className="adm-badge adm-badge--green">Respondida</span>
                      )}
                    </td>
                    <td>{new Date(msg.created_at).toLocaleDateString()}</td>
                    <td style={{ textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                      {msg.status === 'pending' ? (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleSetStatus(msg.id, 'resolved')}>Marcar respondida</button>
                      ) : (
                        <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => handleSetStatus(msg.id, 'pending')}>Reabrir</button>
                      )}
                    </td>
                  </tr>
                  {expandedId === msg.id && (
                    <tr>
                      <td colSpan={6} style={{ background: 'var(--adm-surface-2)', padding: '16px 20px' }} onClick={e => e.stopPropagation()}>
                      <div className="adm-linha-aberta">
                        <div style={{ whiteSpace: 'pre-wrap', marginBottom: '16px' }}>{msg.message}</div>

                        {msg.admin_reply && (
                          <div style={{ background: 'var(--adm-surface)', border: '1px solid var(--adm-border)', borderRadius: 'var(--adm-r-md)', padding: '12px 14px', marginBottom: '16px' }}>
                            <div style={{ fontSize: '.75rem', fontWeight: 700, color: 'var(--adm-text-secondary)', marginBottom: '4px' }}>
                              Sua resposta ({new Date(msg.replied_at).toLocaleString()}):
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap' }}>{msg.admin_reply}</div>
                          </div>
                        )}

                        {msg.phone && whatsappDigitado(msg.phone) && (
                          <a className="adm-btn adm-btn--outline adm-btn--sm" style={{ marginBottom: '16px' }} target="_blank" rel="noopener noreferrer" href={`https://wa.me/${whatsappDigitado(msg.phone)}`}>
                            Responder pelo WhatsApp
                          </a>
                        )}

                        {msg.email && <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '640px' }}>
                          <label className="cfg-label" style={{ fontSize: '.8rem', fontWeight: 600 }}>
                            {msg.admin_reply ? 'Enviar nova resposta' : 'Responder por e-mail'}
                          </label>
                          <textarea
                            className="adm-input"
                            rows={4}
                            style={{ resize: 'vertical' }}
                            placeholder={`Escreva sua resposta para ${msg.name}...`}
                            value={replyDrafts[msg.id] || ''}
                            onChange={e => setReplyDrafts(prev => ({ ...prev, [msg.id]: e.target.value }))}
                            maxLength={5000}
                          />
                          <div>
                            <button
                              type="button"
                              className="adm-btn adm-btn--primary adm-btn--sm"
                              disabled={sendingReplyId === msg.id}
                              onClick={() => handleSendReply(msg.id)}
                            >
                              {sendingReplyId === msg.id ? 'Enviando...' : '✉️ Enviar resposta'}
                            </button>
                          </div>
                        </div>}
                      </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--adm-border)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', background: 'var(--adm-surface)', borderRadius: '0 0 var(--adm-r-xl) var(--adm-r-xl)' }}>
          <div style={{ fontSize: '14px', color: 'var(--adm-text-secondary)' }}>
            Mostrando de <strong style={{ color: 'var(--adm-text)' }}>{totalFiltered === 0 ? 0 : ((currentPage - 1) * pageSize) + 1}</strong> até <strong style={{ color: 'var(--adm-text)' }}>{Math.min(currentPage * pageSize, totalFiltered)}</strong> de <strong style={{ color: 'var(--adm-text)' }}>{totalFiltered}</strong> itens
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              className="adm-btn adm-btn--outline adm-btn--sm"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
            >
              Anterior
            </button>
            {Array.from({ length: totalPages }).map((_, i) => (
              <button
                key={i}
                className={`adm-btn adm-btn--sm ${currentPage === i + 1 ? 'adm-btn--primary' : 'adm-btn--outline'}`}
                style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                onClick={() => setCurrentPage(i + 1)}
              >
                {i + 1}
              </button>
            ))}
            <button
              className="adm-btn adm-btn--outline adm-btn--sm"
              disabled={currentPage === totalPages || totalPages === 0}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
            >
              Próxima
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
