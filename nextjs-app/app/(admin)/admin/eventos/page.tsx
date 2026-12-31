'use client'

import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import { erroDoBanco } from '@/app/(admin)/admin/_lib/erro-banco'
import React, { useEffect, useState } from 'react'
import { useDebounce } from 'use-debounce'
import { getSupabase, uploadAdImage } from '@/lib/supabase'
import { imageUrl } from '@/lib/anuncios/storage'
import { isSafeExternalUrl } from '@/lib/seguranca/safe-url'
import { parseEventDate, ultimoDiaDoEvento } from '@/lib/leiloes/event-date'
import { showToast } from '@/lib/toast'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { intervaloPagina } from '../_lib/listagem'

const FORM_VAZIO = {
  title: '', title_es: '', date: '', location_str: '', location_str_es: '', lat: '', lng: '',
  organizer: '', organizer_es: '', image: '', link: '', featured: false,
}
type FormEvento = typeof FORM_VAZIO

const dia = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })

// null = vazio; NaN = inválida. Aceita vírgula decimal.
function lerCoordenada(texto: string, limite: number): number | null {
  if (!texto.trim()) return null
  const n = Number(texto.trim().replace(',', '.'))
  return Math.abs(n) <= limite ? n : NaN
}

function PreviaData({ texto }: { texto: string }) {
  if (!texto.trim()) return null
  const inicio = parseEventDate(texto)
  if (isNaN(inicio)) {
    return (
      <div role="alert" style={{ fontSize: '0.75rem', color: 'var(--adm-red)', marginTop: '6px' }}>
        O site não reconhece esta data: a feira fica sem ordem na agenda e não sai do ar quando terminar. Use, por exemplo, &quot;26 abr - 4 mai 2027&quot;.
      </div>
    )
  }
  const fim = ultimoDiaDoEvento(texto)
  return (
    <div style={{ fontSize: '0.75rem', color: 'var(--adm-text-muted)', marginTop: '6px' }}>
      Reconhecida: {dia(inicio)}{fim > inicio ? ` a ${dia(fim)}` : ''}
    </div>
  )
}

type Evento = {
  id: string
  slug: string
  title: string
  title_es: string | null
  date: string | null
  location_str: string | null
  location_str_es: string | null
  lat: number | null
  lng: number | null
  organizer: string | null
  organizer_es: string | null
  image: string | null
  link: string | null
  featured: boolean | null
}

export default function AdminEventos() {
  const { confirm } = useConfirm()
  const [eventos, setEventos] = useState<Evento[]>([])
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 15

  const [search, setSearch] = useState('')
  const [debouncedSearch] = useDebounce(search, 300)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const janela = useJanela(isModalOpen, () => setIsModalOpen(false))
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<FormEvento>(FORM_VAZIO)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadEventos()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [currentPage, debouncedSearch])

  async function loadEventos() {
    setLoading(true)
    const from = (currentPage - 1) * pageSize
    let q = getSupabase().from('eventos').select('*', { count: 'exact' })
    if (debouncedSearch) q = q.ilike('title', `%${debouncedSearch}%`)
    const { data, count, error } = await q.order('created_at', { ascending: false }).order('id').range(from, from + pageSize - 1)
    if (error) {
      showToast('Erro ao carregar eventos: ' + erroDoBanco(error), 'error')
    } else {
      setEventos(data || [])
      if (count !== null) setTotal(count)
    }
    setLoading(false)
  }

  const set = <K extends keyof FormEvento>(campo: K, valor: FormEvento[K]) => setForm(prev => ({ ...prev, [campo]: valor }))

  const openNew = () => {
    setEditingId(null)
    setForm(FORM_VAZIO)
    setIsModalOpen(true)
  }

  const openEdit = (ev: Evento) => {
    setEditingId(ev.id)
    setForm({
      title: ev.title || '', title_es: ev.title_es || '',
      date: ev.date || '',
      location_str: ev.location_str || '', location_str_es: ev.location_str_es || '',
      lat: ev.lat != null ? String(ev.lat) : '', lng: ev.lng != null ? String(ev.lng) : '',
      organizer: ev.organizer || '', organizer_es: ev.organizer_es || '',
      image: ev.image || '', link: ev.link || '',
      featured: !!ev.featured,
    })
    setIsModalOpen(true)
  }

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const url = await uploadAdImage(file, 'eventos')
      if (url) {
        set('image', url)
        showToast('Imagem carregada com sucesso!', 'success')
      }
    } catch (err) {
      showToast('Erro ao fazer upload: ' + erroDoBanco(err as Error), 'error')
    } finally {
      e.target.value = ''
      setUploading(false)
    }
  }

  const handleSave = async () => {
    if (saving) return
    if (!form.title.trim() || !form.date.trim() || !form.location_str.trim()) {
      return showToast('Preencha título, data e local', 'error')
    }
    if (form.link.trim() && !isSafeExternalUrl(form.link.trim())) {
      return showToast('O link precisa começar com https://', 'error')
    }
    const lat = lerCoordenada(form.lat, 90)
    const lng = lerCoordenada(form.lng, 180)
    if (Number.isNaN(lat) || Number.isNaN(lng) || (lat === null) !== (lng === null)) {
      return showToast('Preencha latitude e longitude válidas, ou deixe as duas vazias', 'error')
    }

    // slug fica de fora: o banco gera na criação e ele não muda mais.
    const payload = {
      title: form.title.trim(),
      title_es: form.title_es.trim() || null,
      date: form.date.trim(),
      location_str: form.location_str.trim(),
      location_str_es: form.location_str_es.trim() || null,
      lat,
      lng,
      organizer: form.organizer.trim() || null,
      organizer_es: form.organizer_es.trim() || null,
      image: form.image.trim() || null,
      link: form.link.trim() || null,
      featured: form.featured,
    }

    setSaving(true)
    const tabela = getSupabase().from('eventos')
    const { data, error } = editingId
      ? await tabela.update(payload).eq('id', editingId).select('id')
      : await tabela.insert(payload).select('id')
    setSaving(false)

    if (error) return showToast('Erro ao salvar evento: ' + erroDoBanco(error), 'error')
    if (!data || data.length === 0) {
      return showToast('Nada foi gravado — verifique permissões ou se o registro ainda existe.', 'error')
    }
    setIsModalOpen(false)
    showToast(editingId ? 'Evento atualizado!' : 'Evento criado!', 'success')
    // Evento novo entra no topo da página 1.
    if (!editingId && currentPage !== 1) setCurrentPage(1)
    else loadEventos()
  }

  const handleDelete = async (ev: Evento) => {
    if (!(await confirm(`Excluir "${ev.title}"? O evento sai da agenda e a página dele deixa de existir. Não dá para desfazer.`, 'Excluir evento'))) return
    const { data, error } = await getSupabase().from('eventos').delete().eq('id', ev.id).select('id')
    if (error) return showToast('Erro ao excluir: ' + erroDoBanco(error), 'error')
    if (!data || data.length === 0) {
      return showToast('Nenhum evento foi excluído — verifique permissões ou se o registro ainda existe.', 'error')
    }
    showToast('Evento excluído!', 'success')
    if (eventos.length === 1 && currentPage > 1) setCurrentPage(prev => prev - 1)
    else loadEventos()
  }

  const totalPages = Math.ceil(total / pageSize)
  const intervalo = intervaloPagina(currentPage, pageSize, total)

  const campoTexto = (campo: Exclude<keyof FormEvento, 'featured'>, rotulo: string, placeholder = '') => (
    <div className="adm-field">
      <label htmlFor={`ev-${campo}`}>{rotulo}</label>
      <input id={`ev-${campo}`} type="text" className="adm-input" placeholder={placeholder} value={form[campo]} onChange={e => set(campo, e.target.value)} />
    </div>
  )

  return (
    <>
      <div className="adm-page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="adm-page-title">Eventos e Feiras</h1>
          <p className="adm-page-sub">Feiras e exposições da agenda pública. Leilões ficam na tela Leilões.</p>
        </div>
        <button className="adm-btn adm-btn--primary" onClick={openNew}>Novo Evento</button>
      </div>

      <div className="adm-card">
        <div className="adm-filter-bar">
          <div className="adm-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input aria-label="Buscar por título" type="search" className="adm-search-input" placeholder="Buscar por título..." value={search} onChange={e => { setSearch(e.target.value); setCurrentPage(1) }} />
          </div>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Data</th>
                <th>Local</th>
                <th>Destaque no app</th>
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: '20px' }}>Carregando...</td></tr>
              ) : eventos.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: '20px' }}>Nenhum evento encontrado.</td></tr>
              ) : eventos.map(ev => (
                <tr key={ev.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <img src={imageUrl(ev.image, 'https://placehold.co/100x100?text=Sem+Foto')} alt="" style={{ width: '60px', maxWidth: 'none', height: '40px', flexShrink: 0, borderRadius: '4px', objectFit: 'cover' }} />
                      <a href={`/eventos/${ev.slug}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600, color: 'var(--adm-text)', textDecoration: 'none' }} title="Ver no site">{ev.title}</a>
                    </div>
                  </td>
                  <td>
                    {ev.date}
                    {isNaN(parseEventDate(ev.date || '')) && <div style={{ fontSize: '0.75rem', color: 'var(--adm-red)' }}>Data não reconhecida</div>}
                  </td>
                  <td>{ev.location_str || '-'}</td>
                  <td>{ev.featured ? <span className="adm-badge adm-badge--green">Sim</span> : 'Não'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => openEdit(ev)}>Editar</button>
                      <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-red)' }} onClick={() => handleDelete(ev)}>Excluir</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="adm-pagination">
          <div className="adm-pag-info">Mostrando de <strong>{intervalo.de}</strong> até <strong>{intervalo.ate}</strong> de <strong>{total}</strong> eventos</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button className="adm-btn adm-btn--outline adm-btn--sm" disabled={currentPage === 1} onClick={() => setCurrentPage(prev => prev - 1)}>Anterior</button>
            <button className="adm-btn adm-btn--outline adm-btn--sm" disabled={currentPage >= totalPages} onClick={() => setCurrentPage(prev => prev + 1)}>Próxima</button>
          </div>
        </div>
      </div>

      {isModalOpen && (
        <div className="adm-overlay open" onClick={e => { if (e.target === e.currentTarget) setIsModalOpen(false) }}>
          <div ref={janela} className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="ev-modal-titulo" style={{ maxWidth: '800px' }}>
            <h3 id="ev-modal-titulo" className="adm-modal-title">{editingId ? 'Editar Evento' : 'Novo Evento'}</h3>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '20px' }}>
              {campoTexto('title', 'Título *', 'Ex: ExpoZebu 2027')}
              {campoTexto('title_es', 'Título em espanhol', 'Vazio: usa o português')}
              <div>
                {campoTexto('date', 'Data *', 'Ex: 26 abr - 4 mai 2027')}
                <PreviaData texto={form.date} />
              </div>
              {campoTexto('link', 'Site do evento', 'https://...')}
              {campoTexto('location_str', 'Local *', 'Ex: Uberaba, MG')}
              {campoTexto('location_str_es', 'Local em espanhol', 'Vazio: usa o português')}
              {campoTexto('organizer', 'Organização')}
              {campoTexto('organizer_es', 'Organização em espanhol', 'Vazio: usa o português')}
              {campoTexto('lat', 'Latitude', 'Ex: -19.7472')}
              {campoTexto('lng', 'Longitude', 'Ex: -47.9381')}

              <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="ev-image">Imagem (endereço ou arquivo)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input id="ev-image" type="text" className="adm-input" placeholder="https://..." value={form.image} onChange={e => set('image', e.target.value)} style={{ flex: 1 }} />
                  <label className="adm-btn adm-btn--outline" style={{ cursor: 'pointer', whiteSpace: 'nowrap', opacity: uploading ? 0.7 : 1 }}>
                    {uploading ? 'Enviando...' : 'Fazer Upload'}
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} disabled={uploading} />
                  </label>
                </div>
                {form.image.trim() && !imageUrl(form.image.trim(), '') && (
                  <div role="alert" style={{ fontSize: '0.75rem', color: 'var(--adm-red)', marginTop: '6px' }}>O site não exibe imagens deste endereço. Envie o arquivo.</div>
                )}
              </div>

              <div className="adm-field" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" id="ev-featured" checked={form.featured} onChange={e => set('featured', e.target.checked)} style={{ width: '20px', height: '20px', accentColor: 'var(--adm-accent)' }} />
                <label htmlFor="ev-featured" style={{ margin: 0, cursor: 'pointer' }}>Destaque no app Android (o site não usa)</label>
              </div>
            </div>

            <div className="adm-modal-footer">
              <button className="adm-btn adm-btn--outline" onClick={() => setIsModalOpen(false)}>Cancelar</button>
              <button className="adm-btn adm-btn--primary" onClick={handleSave} disabled={uploading || saving}>{saving ? 'Salvando...' : 'Salvar Evento'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
