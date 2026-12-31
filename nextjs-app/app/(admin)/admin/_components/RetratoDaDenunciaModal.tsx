'use client'

import React from 'react'
import { imageUrl } from '@/lib/anuncios/storage'
import { useJanela } from '../_lib/useJanela'
import { precoDoAnuncio } from '../_lib/preco'
import { emLista, mudouDesdeADenuncia, type CampoMudado, type RetratoDoAnuncio } from '../_lib/retrato-denuncia'
import TextoDoAnuncio from './TextoDoAnuncio'

function Fotos({ fotos }: { fotos: string[] }) {
  if (fotos.length === 0) return <p style={{ color: 'var(--adm-text-muted)', fontSize: '.875rem', margin: 0 }}>Sem fotos.</p>
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '8px' }}>
      {fotos.map((foto, i) => (
        <img
          key={foto + i} src={imageUrl(foto, 'https://placehold.co/300x200?text=Foto+externa')} alt={`Foto ${i + 1}`}
          onError={e => { e.currentTarget.onerror = null; e.currentTarget.src = 'https://placehold.co/300x200?text=Foto+apagada' }}
          style={{ width: '100%', height: '95px', objectFit: 'cover', borderRadius: '8px', display: 'block' }}
        />
      ))}
    </div>
  )
}

/** "Como estava quando foi denunciado", com o valor atual ao lado do que mudou depois. */
export default function RetratoDaDenunciaModal({ retrato, atual, motivo, denunciadoEm, onFechar }: {
  retrato: RetratoDoAnuncio
  atual: RetratoDoAnuncio | null
  motivo: string
  denunciadoEm: string
  onFechar: () => void
}) {
  const janela = useJanela(true, onFechar)
  const mudou = mudouDesdeADenuncia(retrato, atual)

  const campo = (rotulo: string, nome: CampoMudado | null, antes: React.ReactNode, agora?: React.ReactNode) => (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ fontSize: '.75rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '4px' }}>{rotulo}</div>
      <div style={{ fontSize: '.9rem', overflowWrap: 'anywhere' }}>{antes}</div>
      {nome && mudou.includes(nome) && (
        <div style={{ marginTop: '8px', padding: '10px 12px', borderLeft: '3px solid var(--adm-amber)', background: 'var(--adm-surface-2)', fontSize: '.875rem', overflowWrap: 'anywhere' }}>
          <strong>Agora:</strong> {agora}
        </div>
      )}
    </div>
  )

  return (
    <div className="adm-overlay open" onClick={e => { if (e.target === e.currentTarget) onFechar() }}>
      <div ref={janela} className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="retrato-titulo" style={{ maxWidth: '720px' }}>
        <h3 id="retrato-titulo" className="adm-modal-title" style={{ marginBottom: '4px' }}>Como estava quando foi denunciado</h3>
        <p style={{ margin: '0 0 16px', fontSize: '.875rem', color: 'var(--adm-text-muted)', overflowWrap: 'anywhere' }}>
          Denúncia de {new Date(denunciadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Motivo: {motivo}
        </p>
        <div role="status" style={{ padding: '12px 16px', marginBottom: '16px', borderRadius: 'var(--adm-r-md)', background: 'var(--adm-surface-2)', fontSize: '.875rem' }}>
          {mudou.length > 0
            ? <><strong>O anúncio mudou depois da denúncia:</strong> {emLista(mudou)}.</>
            : atual ? 'Título, texto, preço, fotos e vídeo continuam iguais aos da denúncia.' : 'O anúncio não existe mais, então não há com o que comparar.'}
        </div>

        {campo('Título', 'título', retrato.title_pt || 'Sem título', atual?.title_pt || 'Sem título')}
        {campo('Preço', 'preço', precoDoAnuncio(retrato.price, retrato.currency ?? atual?.currency), precoDoAnuncio(atual?.price, atual?.currency))}
        {campo('Local', null, [retrato.city, retrato.state].filter(Boolean).join(', ') || 'Não informado')}
        {campo('Fotos', 'fotos', <Fotos fotos={retrato.images ?? []} />, <Fotos fotos={atual?.images ?? []} />)}
        {(retrato.video_url || mudou.includes('vídeo')) && campo('Vídeo', 'vídeo', retrato.video_url || 'Sem vídeo', atual?.video_url || 'Sem vídeo')}
        {campo('Descrição', 'texto', <TextoDoAnuncio texto={retrato.description ?? null} />, <TextoDoAnuncio texto={atual?.description ?? null} />)}

        <div className="adm-modal-footer">
          <button type="button" autoFocus className="adm-btn adm-btn--outline" onClick={onFechar}>Fechar</button>
        </div>
      </div>
    </div>
  )
}
