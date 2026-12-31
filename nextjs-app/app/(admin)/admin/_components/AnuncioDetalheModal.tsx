'use client'

import { useJanela } from '@/app/(admin)/admin/_lib/useJanela'
import React, { useEffect, useState } from 'react'
import { imageUrl } from '@/lib/anuncios/storage'
import { isSafeExternalUrl } from '@/lib/seguranca/safe-url'
import { getCurrencySymbol } from '@/lib/currency'
import { FichaAnimal } from '@/components/animal/FichaAnimal'

const STATUS: Record<string, string> = {
  active: 'Ativo', pending: 'Pendente', rejected: 'Recusado', paused: 'Pausado',
  expired: 'Expirado', draft: 'Rascunho', deleted: 'Excluído pelo vendedor',
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: '.75rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{rotulo}</div>
      <div style={{ fontSize: '.9rem' }}>{children}</div>
    </div>
  )
}

type AnuncioDetalhe = {
  slug: string
  title_pt: string
  description: string
  status: string
  rejection_reason: string | null
  images: string[] | null
  video_url: string
  price: number | null
  currency: string | null
  price_unit_pt: string | null
  negotiable: boolean | null
  subcategory_id: string | null
  city: string | null
  state: string | null
  country: string | null
  created_at: string
  ficha_animal: unknown
  tags_pt: string[] | null
  tags_es: string[] | null
  profiles: { name: string | null } | null
}

export default function AnuncioDetalheModal({ ad, categoria, onAprovar, onRecusar, onFechar }: {
  ad: AnuncioDetalhe
  categoria: string
  onAprovar: () => void
  onRecusar: () => void
  onFechar: () => void
}) {
  // sanitize-html é pesada: só é baixada quando o detalhe abre.
  const [descricao, setDescricao] = useState('')
  const janela = useJanela(true, onFechar)
  useEffect(() => {
    let vivo = true
    import('@/lib/seguranca/sanitize').then(m => { if (vivo) setDescricao(m.sanitizeHtml(ad.description)) })
    return () => { vivo = false }
  }, [ad.description])

  const fotos: string[] = ad.images || []
  const local = [ad.city, ad.state, ad.country].filter(Boolean).join(', ')

  return (
    <div
      className="adm-overlay open"
      onClick={e => { if (e.target === e.currentTarget) onFechar() }}
    >
      <div ref={janela} className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="detalhe-titulo" style={{ maxWidth: '800px' }}>
        <h3 id="detalhe-titulo" className="adm-modal-title" style={{ marginBottom: '16px' }}>{ad.title_pt}</h3>

        {ad.status === 'rejected' && (
          <div style={{ padding: '12px 16px', marginBottom: '16px', borderRadius: 'var(--adm-r-md)', background: 'var(--adm-red-pale)', fontSize: '.875rem' }}>
            <strong>Motivo da recusa:</strong> {ad.rejection_reason || 'não informado'}
          </div>
        )}

        {fotos.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '8px', marginBottom: '16px' }}>
            {fotos.map((foto, i) => {
              const src = imageUrl(foto, 'https://placehold.co/300x200?text=Foto+externa')
              return (
                <a key={i} href={src} target="_blank" rel="noopener noreferrer" title="Abrir foto em tamanho real">
                  <img src={src} alt={`Foto ${i + 1}`} style={{ width: '100%', height: '110px', objectFit: 'cover', borderRadius: '8px', display: 'block' }} />
                </a>
              )
            })}
          </div>
        ) : (
          <p style={{ color: 'var(--adm-text-muted)', fontSize: '.875rem' }}>Sem fotos.</p>
        )}

        {isSafeExternalUrl(ad.video_url) && (
          <video src={ad.video_url} controls preload="metadata" style={{ width: '100%', maxHeight: '320px', background: '#000', borderRadius: '8px', marginBottom: '16px' }} />
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <Campo rotulo="Status">{STATUS[ad.status] || ad.status}</Campo>
          <Campo rotulo="Preço">
            {ad.price == null ? 'Não informado' : `${getCurrencySymbol(ad.currency)} ${Number(ad.price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
            {ad.price_unit_pt ? ` / ${ad.price_unit_pt}` : ''}{ad.negotiable ? ' (negociável)' : ''}
          </Campo>
          <Campo rotulo="Categoria">{categoria}{ad.subcategory_id ? ` / ${ad.subcategory_id}` : ''}</Campo>
          <Campo rotulo="Local">{local || 'Não informado'}</Campo>
          <Campo rotulo="Vendedor">{ad.profiles?.name || 'Desconhecido'}</Campo>
          <Campo rotulo="Criado em">{new Date(ad.created_at).toLocaleString('pt-BR')}</Campo>
        </div>

        <FichaAnimal ficha={ad.ficha_animal} lang="pt" tema="admin" />

        <Campo rotulo="Descrição">
          {descricao
            ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} dangerouslySetInnerHTML={{ __html: descricao }} />
            : <span style={{ color: 'var(--adm-text-muted)' }}>{ad.description ? 'Carregando...' : 'Sem descrição'}</span>}
        </Campo>

        {/* Aparecem na página do anúncio e na busca: precisam ser vistas antes de aprovar. */}
        {[...(ad.tags_pt ?? []), ...(ad.tags_es ?? [])].length > 0 && (
          <Campo rotulo="Palavras-chave"><span style={{ overflowWrap: 'anywhere' }}>{[...new Set([...(ad.tags_pt ?? []), ...(ad.tags_es ?? [])])].join(', ')}</span></Campo>
        )}

        <div className="adm-modal-footer" style={{ flexWrap: 'wrap' }}>
          {ad.status === 'active' && (
            <a href={`/anuncio/${ad.slug}`} target="_blank" rel="noopener noreferrer" className="adm-btn adm-btn--outline">Ver no site</a>
          )}
          {!['rejected', 'deleted', 'draft'].includes(ad.status) && (
            <button type="button" className="adm-btn adm-btn--danger" onClick={onRecusar}>Recusar</button>
          )}
          {!['active', 'deleted', 'draft'].includes(ad.status) && (
            <button type="button" className="adm-btn adm-btn--primary" onClick={onAprovar}>Aprovar</button>
          )}
          <button type="button" autoFocus className="adm-btn adm-btn--outline" onClick={onFechar}>Fechar</button>
        </div>
      </div>
    </div>
  )
}
