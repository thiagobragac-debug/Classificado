'use client'

import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import { erroDoBanco } from '@/app/(admin)/admin/_lib/erro-banco'
import React, { useEffect, useState } from 'react'
import { getSupabase, uploadAdImage } from '@/lib/supabase'
import { imageUrl } from '@/lib/anuncios/storage'
import { carregarLances, carregarVencedores, type LanceDoLote, type Vencedor } from '@/lib/leiloes/vencedores-leilao'
import { compararLotes } from '@/lib/leiloes/lance-minimo'
import { useUmaVez } from '@/lib/hooks/useUmaVez'
import { showToast } from '@/lib/toast'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { baixarCsv, montarCsv } from '../../_lib/csv'
import { normalizarVideoDoLote } from '../../_lib/video'
import { ESPECIES, errosDaFicha, fichaParaFormulario, limparFicha, trocarEspecie, type Especie, type FichaForm } from '@/lib/anuncios/ficha-animal'
import { FichaAnimalCampos } from '@/components/animal/FichaAnimalCampos'

const mensagemFicha = (c: { tipo: string; min?: number; max?: number }) =>
  c.tipo === 'numero' ? `Digite um número entre ${String(c.min).replace('.', ',')} e ${c.max}` : 'Valor inválido'

const MAX_MAIS_FOTOS = 9

interface Contato { lotId: string; valor: number; nome: string; email: string; telefone: string; whatsapp: string | null; avisadoEm: string | null }

const FORM_VAZIO = {
  lot_number: '', title: '', title_es: '', min_bid: 0, image: '', images: [] as string[], video: '',
  sire: '', sire_es: '', dam: '', dam_es: '', description: '', description_es: '',
  ficha: fichaParaFormulario(null, '') as FichaForm,
}

type Leilao = { title: string; date: string; min_bid: number | null; status: string }
type Lote = {
  id: string
  lot_number: string
  title: string
  title_es: string | null
  min_bid: number
  current_bid: number
  image: string | null
  images: string[] | null
  video: string | null
  sire: string | null
  sire_es: string | null
  dam: string | null
  dam_es: string | null
  description: string | null
  description_es: string | null
  ficha_animal: (Record<string, unknown> & { especie?: Parameters<typeof fichaParaFormulario>[1] }) | null
  winner?: Vencedor
}

export default function AdminAuctionLots() {
  const { confirm } = useConfirm()
  const params = useParams()
  const router = useRouter()
  const auctionId = params.id as string

  const [auction, setAuction] = useState<Leilao | null>(null)
  const [lots, setLots] = useState<Lote[]>([])
  const [loading, setLoading] = useState(true)
  const [erroLotes, setErroLotes] = useState(false)

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false)
  const janela = useJanela(isModalOpen, () => setIsModalOpen(false))
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(FORM_VAZIO)
  const [uploading, setUploading] = useState(false)
  const [historico, setHistorico] = useState<{ lote: string; lot: Lote; lances: LanceDoLote[] | null } | null>(null)
  const janelaLances = useJanela(!!historico, () => setHistorico(null))
  const [anulando, setAnulando] = useState(false)

  // Contato de quem deu o maior lance: só depois de encerrado, para repassar à leiloeira.
  const [contatos, setContatos] = useState<Record<string, Contato>>({})
  const carregarContatos = async () => {
    const res = await fetch('/api/admin/auction-winners', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao: 'contatos', auctionIds: [auctionId] }),
    }).catch(() => null)
    if (!res?.ok) return showToast('Não foi possível carregar os contatos de quem deu o maior lance.', 'error')
    const { contatos: lista } = await res.json() as { contatos: Contato[] }
    setContatos(Object.fromEntries(lista.map(c => [c.lotId, c])))
  }
  const baixarContatos = () => baixarCsv('maiores-lances.csv', montarCsv(
    ['Lote', 'Título', 'Maior lance (R$)', 'Nome', 'Telefone', 'E-mail'],
    lots.filter(l => contatos[l.id]).map(l => { const c = contatos[l.id]; return [l.lot_number, l.title, c.valor.toFixed(2).replace('.', ','), c.nome, c.telefone, c.email] }),
  ))

  const verLances = async (lot: Lote) => {
    setHistorico({ lote: `${lot.lot_number} — ${lot.title}`, lot, lances: null })
    const lances = await carregarLances(getSupabase(), lot.id)
    if (!lances) { setHistorico(null); return showToast('Não foi possível carregar os lances.', 'error') }
    setHistorico({ lote: `${lot.lot_number} — ${lot.title}`, lot, lances })
  }

  // Lance dado por engano ou má-fé: sai da disputa e o lote volta ao maior que sobrou.
  const anularLance = async (l: LanceDoLote) => {
    if (!historico || anulando) return
    const lot = historico.lot
    const valor = `R$ ${l.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
    if (!(await confirm(
      `O lance de ${valor} de ${l.nome} sai da disputa e o lote volta ao maior lance que sobrar. Não dá para desfazer. O site não avisa a pessoa: fale com ela, se for o caso.${contatos[lot.id]?.avisadoEm ? ' ATENÇÃO: quem deu o maior lance deste lote já foi avisado por e-mail.' : ''}`,
      'Anular este lance?'))) return
    setAnulando(true)
    const { data, error } = await getSupabase().rpc('anular_lance', { p_bid_id: l.id })
    setAnulando(false)
    if (error || !data?.success) return showToast(data?.error || 'Não foi possível anular o lance.', 'error')
    showToast('Lance anulado.', 'success')
    await Promise.all([verLances(lot), loadData()])
  }

  useEffect(() => {
    if (auctionId) {
      loadData()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega só quando a página ou o filtro muda
  }, [auctionId])

  async function loadData() {
    setLoading(true)
    const supabase = getSupabase()
    
    // Fetch Auction Event
    const { data: aucData, error: aucError } = await supabase
      .from('auction_events')
      .select('*')
      .eq('id', auctionId)
      .single()

    if (aucError) {
      showToast('Erro ao carregar leilão', 'error')
      router.push('/admin/leiloes')
      return
    }
    setAuction(aucData)

    // Fetch Lots
    // BUG CORRIGIDO (teste completo do site, 2026-08-24): o admin nunca
    // mostrava lance atual/vencedor de um lote (só o lance inicial estático),
    // mesmo com lances reais já registrados em auction_lot_bids — não dava
    // pra acompanhar um leilão ao vivo pelo próprio painel.
    const { data: lotsData, error: lotsError } = await supabase
      .from('auction_lots')
      .select('*')
      .eq('auction_id', auctionId)
      .order('lot_number', { ascending: true })
    
    setErroLotes(!!lotsError)
    if (lotsData) {
      const vencedores = await carregarVencedores(supabase, lotsData)
      for (const lot of lotsData as Lote[]) lot.winner = vencedores[lot.id]
      setLots([...lotsData].sort(compararLotes))
      if (aucData.status === 'closed' && lotsData.some((l: { current_bid: number }) => l.current_bid > 0)) await carregarContatos()
      else setContatos({})
    }

    setLoading(false)
  }

  const openNew = () => {
    setEditingId(null)
    setForm({ ...FORM_VAZIO, min_bid: Number(auction?.min_bid) || 0 })
    setIsModalOpen(true)
  }

  // GAP CORRIGIDO (reteste do site, 2026-08-25): não existia UI de edição
  // de lote no admin — um erro de digitação no título/filiação/lance
  // mínimo só podia ser corrigido excluindo o lote e recriando, o que
  // também zerava qualquer lance real (current_bid/winner_id) já
  // registrado nele.
  const openEdit = (lot: Lote) => {
    setEditingId(lot.id)
    setForm({
      lot_number: lot.lot_number,
      title: lot.title,
      title_es: lot.title_es || '',
      min_bid: lot.min_bid || 0,
      image: lot.image || '',
      images: lot.images || [],
      video: lot.video || '',
      sire: lot.sire || '',
      sire_es: lot.sire_es || '',
      dam: lot.dam || '',
      dam_es: lot.dam_es || '',
      description: lot.description || '',
      description_es: lot.description_es || '',
      ficha: fichaParaFormulario(lot.ficha_animal, lot.ficha_animal?.especie || '')
    })
    setIsModalOpen(true)
  }

  const handleSave = async () => {
    if (!form.lot_number || !form.title) {
      return showToast('Preencha o número do lote e o título', 'error')
    }
    // "1" e "01" aparecem no site como o mesmo lote.
    const numero = (n: string) => n.trim().toUpperCase().replace(/^0+(?=\d)/, '')
    if (lots.some(l => l.id !== editingId && numero(String(l.lot_number)) === numero(String(form.lot_number)))) {
      return showToast(`Já existe um lote ${form.lot_number} neste leilão. Use outro número.`, 'error')
    }
    if (!(Number(form.min_bid) > 0)) return showToast('Informe o lance inicial, maior que zero.', 'error')
    const video = normalizarVideoDoLote(form.video)
    if (form.video.trim() && !video) {
      return showToast('Vídeo inválido: use o endereço ou ID do YouTube, ou o link direto de um arquivo .mp4 ou .webm.', 'error')
    }
    const erroFicha = errosDaFicha(form.ficha)[0]
    if (erroFicha) {
      document.getElementById(`ficha-${erroFicha.id}`)?.focus()
      return showToast(`Ficha do animal, ${erroFicha.rotulo.pt}: ${mensagemFicha(erroFicha)}.`, 'error')
    }
    const supabase = getSupabase()
    const payload = {
      lot_number: form.lot_number.trim(),
      title: form.title,
      title_es: form.title_es.trim() || null,
      min_bid: Number(form.min_bid) || 0,
      image: form.image || null,
      images: form.images,
      video,
      sire: form.sire || null,
      sire_es: form.sire_es.trim() || null,
      dam: form.dam || null,
      dam_es: form.dam_es.trim() || null,
      description: form.description || null,
      description_es: form.description_es.trim() || null,
      ficha_animal: limparFicha(form.ficha)
    }

    if (editingId) {
      const { data, error } = await supabase.from('auction_lots').update(payload).eq('id', editingId).select()
      if (!error && data && data.length > 0) {
        setIsModalOpen(false)
        setEditingId(null)
        showToast('Lote atualizado com sucesso!', 'success')
        loadData()
      } else if (!error) {
        showToast('Nenhum lote foi alterado — verifique suas permissões.', 'error')
      } else {
        showToast('Erro ao atualizar lote: ' + erroDoBanco(error), 'error')
      }
      return
    }

    const { data, error } = await supabase.from('auction_lots').insert([{ ...payload, auction_id: auctionId }]).select()

    if (!error && data) {
      setLots([...lots, data[0]])
      setIsModalOpen(false)
      setForm(FORM_VAZIO)
      showToast('Lote inserido com sucesso!', 'success')
      loadData() // Reload to fix sorting
    } else {
      showToast('Erro ao inserir lote: ' + erroDoBanco(error), 'error')
    }
  }

  const [salvar, salvando] = useUmaVez(handleSave)

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return
    const file = e.target.files[0]
    setUploading(true)
    try {
      const url = await uploadAdImage(file, 'auctions')
      if (url) {
        setForm(prev => ({ ...prev, image: url }))
        showToast('Imagem carregada com sucesso!', 'success')
      }
    } catch (err) {
      showToast('Erro ao fazer upload: ' + erroDoBanco(err as Error), 'error')
    } finally {
      setUploading(false)
    }
  }

  const enviarMaisFotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const campo = e.target
    const vagas = MAX_MAIS_FOTOS - form.images.length
    const arquivos = Array.from(campo.files ?? [])
    if (!arquivos.length) return
    if (arquivos.length > vagas) showToast(`${vagas === 1 ? 'Cabe só mais 1 foto' : `Cabem só mais ${vagas} fotos`} neste lote.`, 'error')
    setUploading(true)
    try {
      for (const arquivo of arquivos.slice(0, vagas)) {
        const url = await uploadAdImage(arquivo, 'auctions')
        if (url) setForm(prev => ({ ...prev, images: [...prev.images, url] }))
      }
    } catch (err) {
      showToast('Erro ao enviar foto: ' + erroDoBanco(err as Error), 'error')
    } finally {
      campo.value = ''
      setUploading(false)
    }
  }

  const handleDelete = async (id: string) => {
    // GAP CORRIGIDO: confirmação genérica não avisava quando o lote já
    // tinha lance real registrado — excluir perde current_bid/winner_id
    // (o histórico do lance) sem nenhum sinal específico disso ao admin.
    const lot = lots.find(l => l.id === id) as Lote
    const mensagem = lot?.current_bid > 0
      ? `Este lote já tem um lance de R$ ${Number(lot.current_bid).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}${lot.winner ? ` (${lot.winner.display_name || lot.winner.name})` : ''}. Excluir apaga esse histórico de lance permanentemente. Continuar?`
      : 'Tem certeza que deseja excluir este lote?'
    if (!(await confirm(mensagem))) return
    const supabase = getSupabase()
    const { data, error } = await supabase.from('auction_lots').delete().eq('id', id).select()
    if (!error && data && data.length > 0) {
      setLots(lots.filter(l => l.id !== id))
      showToast('Lote excluído!', 'success')
    } else if (!error) {
      showToast('Nenhum lote foi excluído — verifique permissões ou se o registro ainda existe.', 'error')
    } else {
      showToast('Erro ao excluir: ' + erroDoBanco(error), 'error')
    }
  }

  if (loading) {
    return <div style={{ padding: '40px', textAlign: 'center' }}>Carregando dados do leilão...</div>
  }

  return (
    <>
      <div className="adm-page-header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <Link href="/admin/leiloes" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--adm-text-muted)', textDecoration: 'none', marginBottom: '8px', fontSize: '0.9rem' }}>
            &larr; Voltar para Leilões
          </Link>
          <h1 className="adm-page-title">Gestão de Lotes: {auction?.title}</h1>
          <p className="adm-page-sub">{new Date(auction?.date as string).toLocaleString('pt-BR')} • {lots.length} {lots.length === 1 ? 'Lote cadastrado' : 'Lotes cadastrados'}</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {Object.keys(contatos).length > 0 && <button className="adm-btn adm-btn--outline" onClick={baixarContatos}>Baixar contatos para a leiloeira</button>}
          <button className="adm-btn adm-btn--outline" onClick={loadData}>Atualizar lances</button>
          <button className="adm-btn adm-btn--primary" onClick={openNew}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Novo Lote
          </button>
        </div>
      </div>

      <div className="adm-card">
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th style={{ width: '80px' }}>Lote Nº</th>
                <th>Animal / Título</th>
                <th>Filiação</th>
                <th>Lance Inicial</th>
                <th>Lance Atual</th>
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {erroLotes ? (
                <tr><td colSpan={6} role="alert" style={{ textAlign: 'center', padding: '40px' }}>
                  Não foi possível carregar os lotes. <button className="adm-btn adm-btn--outline" onClick={() => loadData()}>Tentar de novo</button>
                </td></tr>
              ) : lots.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '40px', color: 'var(--adm-text-muted)' }}>Nenhum lote cadastrado neste leilão.</td></tr>
              ) : lots.map(lot => (
                <tr key={lot.id}>
                  <td>
                    <div className="adm-badge" style={{ background: 'var(--adm-surface-3)', fontSize: '1rem', fontWeight: 'bold' }}>
                      {lot.lot_number}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px', maxWidth: 'clamp(92px, 26vw, 372px)' }}>
                      <img src={imageUrl(lot.image, 'https://placehold.co/100x100?text=Sem+Foto')} alt="" style={{ width: '60px', height: '60px', borderRadius: '6px', objectFit: 'cover' }} />
                      <div style={{ flex: '1 1 90px', minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                        <div style={{ fontWeight: 600 }}>{lot.title}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', marginTop: '4px', maxWidth: '300px', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {lot.description || 'Sem descrição'}
                        </div>
                        {lot.current_bid > 0 && <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ marginTop: '6px' }} onClick={() => verLances(lot)}>Ver lances</button>}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.85rem' }}>
                      {lot.sire ? <div><strong style={{ color: 'var(--adm-blue)' }}>Pai:</strong> {lot.sire}</div> : null}
                      {lot.dam ? <div><strong style={{ color: 'var(--adm-accent)' }}>Mãe:</strong> {lot.dam}</div> : null}
                      {!lot.sire && !lot.dam && <span style={{ color: 'var(--adm-text-muted)' }}>-</span>}
                    </div>
                  </td>
                  <td>
                    {lot.min_bid > 0 ? `R$ ${lot.min_bid.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '-'}
                  </td>
                  <td>
                    {lot.current_bid > 0 ? (
                      <div>
                        <div style={{ fontWeight: 600, color: 'var(--adm-green)' }}>
                          R$ {Number(lot.current_bid).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </div>
                        {lot.winner && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
                            🏆 {lot.winner.display_name || lot.winner.name}
                          </div>
                        )}
                        {contatos[lot.id] && (
                          <div style={{ fontSize: '0.8rem', marginTop: '4px', lineHeight: 1.6 }}>
                            <div>{contatos[lot.id].whatsapp
                              ? <a href={`https://wa.me/${contatos[lot.id].whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp {contatos[lot.id].telefone}</a>
                              : contatos[lot.id].telefone || 'Sem telefone cadastrado'}</div>
                            {contatos[lot.id].email && <div><a href={`mailto:${contatos[lot.id].email}`}>{contatos[lot.id].email}</a></div>}
                            <div style={{ color: 'var(--adm-text-muted)' }}>{contatos[lot.id].avisadoEm ? 'Avisado por e-mail' : 'Aviso por e-mail pendente'}</div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--adm-text-muted)' }}>Sem lances</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button className="adm-btn adm-btn--sm adm-btn--outline" onClick={() => openEdit(lot)}>
                        Editar
                      </button>
                      <button className="adm-btn adm-btn--sm adm-btn--outline" style={{ color: 'var(--adm-red)', borderColor: 'var(--adm-border)' }} onClick={() => handleDelete(lot.id)}>
                        Excluir
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {historico && (
        <div className="adm-overlay open" onClick={(e) => e.target === e.currentTarget && setHistorico(null)}>
          <div ref={janelaLances} className="adm-modal" role="dialog" aria-modal="true" aria-label={`Lances do lote ${historico.lote}`} style={{ maxWidth: '560px' }}>
            <h3 className="adm-modal-title">Lances do lote {historico.lote}</h3>
            <div style={{ maxHeight: '60vh', overflowY: 'auto', margin: '16px 0' }}>
              {!historico.lances ? <p>Carregando...</p> : historico.lances.length === 0 ? <p>Nenhum lance registrado.</p> : (
                <table className="adm-table" style={{ minWidth: 0 }}>
                  <thead><tr><th>Valor</th><th>Quem deu e quando</th><th>Ação</th></tr></thead>
                  <tbody>
                    {historico.lances.map(l => (
                      <tr key={l.id}>
                        <td>R$ {l.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                        <td style={{ overflowWrap: 'anywhere' }}>{l.nome}<div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>{new Date(l.quando).toLocaleString('pt-BR')}</div></td>
                        <td><button className="adm-btn adm-btn--sm adm-btn--outline" disabled={anulando} aria-label={`Anular o lance de R$ ${l.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`} onClick={() => anularLance(l)}>Anular</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <button className="adm-btn adm-btn--outline" onClick={() => setHistorico(null)}>Fechar</button>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="adm-overlay open" onClick={(e) => e.target === e.currentTarget && setIsModalOpen(false)}>
          <div ref={janela} className="adm-modal" style={{ maxWidth: '800px', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '28px 32px 20px', borderBottom: '1px solid var(--adm-border)' }}>
              <h3 className="adm-modal-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'var(--adm-accent-pale)', color: 'var(--adm-accent)', display: 'grid', placeItems: 'center' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                </div>
                {editingId ? 'Editar Lote' : 'Inserir Novo Lote'}
              </h3>
            </div>
            
            <div style={{ padding: '24px 32px', overflowY: 'auto', maxHeight: 'calc(90vh - 160px)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
              <div className="adm-field">
                <label>Número do Lote *</label>
                <input aria-label="Número do Lote" type="text" className="adm-input" placeholder="Ex: 01, 01A, 02..." value={form.lot_number} onChange={e => setForm({ ...form, lot_number: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Animal / Título *</label>
                <input aria-label="Animal / Título" type="text" className="adm-input" placeholder="Ex: Vaca Holandesa PO" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
              </div>
              
              <div className="adm-field">
                <label>Pai (Sire) (Opcional)</label>
                <input aria-label="Pai (Sire) (Opcional)" type="text" className="adm-input" placeholder="Nome do Pai" value={form.sire} onChange={e => setForm({ ...form, sire: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Mãe (Dam) (Opcional)</label>
                <input aria-label="Mãe (Dam) (Opcional)" type="text" className="adm-input" placeholder="Nome da Mãe" value={form.dam} onChange={e => setForm({ ...form, dam: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Título em espanhol (Opcional)</label>
                <input aria-label="Título em espanhol (Opcional)" type="text" className="adm-input" placeholder="Vazio: usa o português" value={form.title_es} onChange={e => setForm({ ...form, title_es: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Pai em espanhol (Opcional)</label>
                <input aria-label="Pai em espanhol (Opcional)" type="text" className="adm-input" placeholder="Vazio: usa o português" value={form.sire_es} onChange={e => setForm({ ...form, sire_es: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Mãe em espanhol (Opcional)</label>
                <input aria-label="Mãe em espanhol (Opcional)" type="text" className="adm-input" placeholder="Vazio: usa o português" value={form.dam_es} onChange={e => setForm({ ...form, dam_es: e.target.value })} />
              </div>

              <div className="adm-field">
                <label>Foto (URL ou Arquivo) (Opcional)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input type="text" className="adm-input" placeholder="https://..." value={form.image} onChange={e => setForm({ ...form, image: e.target.value })} style={{ flex: 1 }} />
                  <label className="adm-btn adm-btn--outline" style={{ cursor: 'pointer', whiteSpace: 'nowrap', opacity: uploading ? 0.7 : 1 }}>
                    {uploading ? 'Enviando...' : 'Fazer Upload'}
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} disabled={uploading} />
                  </label>
                </div>
              </div>

              <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                <label>Mais fotos (Opcional)</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                  {form.images.map((foto, i) => (
                    <div key={foto} style={{ position: 'relative' }}>
                      { }
                      <img src={imageUrl(foto)} alt={`Foto extra ${i + 1}`} style={{ width: '88px', height: '66px', objectFit: 'cover', borderRadius: '8px', display: 'block' }} />
                      <button type="button" aria-label={`Remover foto extra ${i + 1}`} onClick={() => setForm(prev => ({ ...prev, images: prev.images.filter(x => x !== foto) }))}
                        style={{ position: 'absolute', top: '-8px', right: '-8px', width: '26px', height: '26px', borderRadius: '50%', border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}>✕</button>
                    </div>
                  ))}
                  {form.images.length < MAX_MAIS_FOTOS && (
                    <label className="adm-btn adm-btn--outline" style={{ cursor: 'pointer', whiteSpace: 'nowrap', opacity: uploading ? 0.7 : 1 }}>
                      {uploading ? 'Enviando...' : 'Adicionar fotos'}
                      <input type="file" accept="image/*" multiple aria-label="Adicionar mais fotos do lote" style={{ display: 'none' }} onChange={enviarMaisFotos} disabled={uploading} />
                    </label>
                  )}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--adm-text-muted)', marginTop: '6px' }}>Aparecem na página do lote, depois da foto principal. Até {MAX_MAIS_FOTOS}.</div>
              </div>

              <div className="adm-field">
                <label>Vídeo: endereço ou ID do YouTube, ou arquivo .mp4 (Opcional)</label>
                <input aria-label="Vídeo: endereço ou ID do YouTube, ou arquivo .mp4 (Opcional)" type="text" className="adm-input" placeholder="https://..." value={form.video} onChange={e => setForm({ ...form, video: e.target.value })} />
                {form.video.trim() && !normalizarVideoDoLote(form.video) && (
                  <div role="alert" style={{ fontSize: '0.75rem', color: 'var(--adm-red)', marginTop: '6px' }}>O site não consegue tocar este endereço.</div>
                )}
              </div>

              <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                <label>Lance Inicial (R$)</label>
                <input aria-label="Lance Inicial (R$)" type="number" className="adm-input" min="0" step="50" value={form.min_bid} onChange={e => setForm({ ...form, min_bid: Number(e.target.value) })} />
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <div className="adm-field">
                  <label htmlFor="ficha-especie">Ficha do animal (Opcional)</label>
                  <select id="ficha-especie" className="adm-input" value={form.ficha.especie} onChange={e => {
                    const especie = e.target.value as Especie | ''
                    setForm({ ...form, ficha: { ...trocarEspecie(form.ficha, especie), ativa: !!especie } as FichaForm })
                  }}>
                    <option value="">Sem ficha (máquina, imóvel ou gado comum)</option>
                    {ESPECIES.map(e => <option key={e.value} value={e.value}>{e.pt}</option>)}
                  </select>
                </div>
                {form.ficha.especie && (
                  <FichaAnimalCampos admin especie={form.ficha.especie} valores={form.ficha} lang="pt" classeInput="adm-input" ocultar={['pai', 'mae']}
                    erros={Object.fromEntries(errosDaFicha(form.ficha).map(c => [c.id, mensagemFicha(c)]))}
                    onMudar={(campo, valor) => setForm(f => ({ ...f, ficha: { ...f.ficha, [campo]: valor } as FichaForm }))} />
                )}
              </div>

              <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                <label>Descrição do Lote (Opcional)</label>
                <textarea aria-label="Descrição do Lote (Opcional)" className="adm-textarea" rows={3} placeholder="Informações adicionais sobre o lote..." value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}></textarea>
              </div>

              <div className="adm-field" style={{ gridColumn: '1 / -1' }}>
                <label>Descrição em espanhol (Opcional)</label>
                <textarea aria-label="Descrição em espanhol (Opcional)" className="adm-textarea" rows={3} placeholder="Vazio: usa o português" value={form.description_es} onChange={e => setForm({ ...form, description_es: e.target.value })}></textarea>
              </div>
            </div>
            </div>

            <div className="adm-modal-footer" style={{ margin: 0, padding: '20px 32px', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-surface-2)', borderRadius: '0 0 var(--adm-r-xl) var(--adm-r-xl)' }}>
              <button className="adm-btn adm-btn--outline" onClick={() => setIsModalOpen(false)}>Cancelar</button>
              <button className="adm-btn adm-btn--primary" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Salvar Lote'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
