import React from 'react'
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { ImagemComReserva as Image } from '@/components/ImagemComReserva'
import Link from 'next/link'
import { t as _t, Lang } from '@/lib/constants'
import { parseEventDate } from '@/lib/leiloes/event-date'
import { imageUrl } from '@/lib/anuncios/storage'

export interface AuctionEvent {
  id: string
  // MIGRAÇÃO UUID→SLUG (auditoria de SEO, 2026-09-26): link do card agora
  // sempre usa slug, nunca o id cru — ver kind abaixo pra saber qual rota.
  slug: string
  kind: 'auction' | 'evento'
  title: string
  location?: string
  date: string
  cover?: string
  status?: string
  description?: string
  organizer?: string | null
  organizerSite?: string | null
}

interface EventCardProps {
  ev: AuctionEvent
  lang?: Lang
  encerrado?: boolean
}

export default function EventCard({ ev, lang = 'pt', encerrado = false }: EventCardProps) {
  const t = (key: string) => _t(key, lang)
  let day = '--';
  // BUG CORRIGIDO (achado de usabilidade): fallback era a string literal
  // "TBD" (inglês), único ponto não-PT/ES do produto. Agora vem do
  // dicionário PT/ES (lib/constants.ts).
  let month = t('events_date_tbd');
  let ano = '';

  // GAP CORRIGIDO (auditoria completa, 2026-08-25): esta badge usava um
  // regex próprio, mais simples que o já corrigido em page.tsx (usado só
  // pra ordenação) — pegava a primeira palavra depois do número, sem pular
  // conectivos como "de"/"a", então "12 de Novembro" virava "12 DE" em vez
  // de "12 NOV". Reusa a mesma função (lib/leiloes/event-date.ts) que já lida com
  // isso corretamente, pra badge e ordenação nunca mais divergirem.
  if (ev.date) {
    const parsed = parseEventDate(ev.date);
    if (!isNaN(parsed)) {
      const dateObj = new Date(parsed);
      // BUG CORRIGIDO (mesmo achado do leilão, 2026-09-25): getDate() usa o
      // fuso do processo que roda o código. No servidor (Render, UTC), um
      // evento marcado pra madrugada no fuso do Brasil (ex.: 00:30 de
      // Brasília = 03:30 UTC do mesmo dia civil, mas o inverso também
      // ocorre pra eventos à noite) pode cair no dia de calendário ERRADO
      // — badge mostrando "16" quando no Brasil ainda é "15". Fixando o
      // fuso em America/Sao_Paulo garante o dia/mês certo pro público do
      // site, independente de onde o processo (servidor ou navegador) roda.
      day = dateObj.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', day: '2-digit' });
      month = dateObj.toLocaleString(lang === 'es' ? 'es-AR' : 'pt-BR', { month: 'short', timeZone: 'America/Sao_Paulo' }).replace('.', '').toUpperCase();
      ano = dateObj.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric' });
    }
  }

  return (
    <Link href={ev.kind === 'auction' ? `/leiloes/${ev.slug}` : `/eventos/${ev.slug}`} className="event-card glass-card" style={{ textDecoration: 'none', color: 'inherit', display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden', height: '100%', transition: 'transform 0.2s, box-shadow 0.2s' }}>
      <div style={{ position: 'relative', width: '100%', height: '220px', backgroundColor: '#f1f5f9' }}>
        <Image
          src={imageUrl(ev.cover)}
          alt={ev.title}
          fill
          style={{ objectFit: 'cover' }}
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
        />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, transparent 50%, rgba(15,23,42,0.8) 100%)' }}></div>
        {/* Data: ao vivo, a etiqueta "Ao vivo" já diz quando é. */}
        {ev.status !== 'live' && <div style={{ position: 'absolute', top: '12px', left: '12px', background: 'white', borderRadius: 'var(--r-md)', padding: '6px 12px', textAlign: 'center', boxShadow: 'var(--shadow-md)', display: 'flex', flexDirection: 'column', minWidth: '56px' }}>
          <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 800, color: 'var(--clr-primary)', lineHeight: 1 }}>{day}</span>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--clr-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{ano ? `${month} ${ano}` : month}</span>
        </div>}
        {/* BUG CORRIGIDO (achado de usabilidade): nenhuma query mapeia uma
            coluna description real (confirmado direto no banco: nem
            `eventos` nem `auction_events` têm essa coluna) — este overlay
            caía sempre no mesmo texto de preenchimento fixo pra TODO
            evento, afirmando um resumo que não existe. Agora só renderiza
            quando houver descrição de verdade (se uma coluna real for
            adicionada e mapeada no futuro). */}
        {ev.description && (
          <div style={{ position: 'absolute', bottom: '12px', left: '16px', right: '16px', color: 'white', fontSize: 'var(--fs-sm)', fontWeight: 500, display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden', textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>
            {ev.description}
          </div>
        )}
      </div>
      <div className="event-card-body" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', flex: 1, background: 'white' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', marginBottom: '8px' }}>
          <div className="event-card-tag" style={{ background: 'var(--clr-primary-pale)', color: 'var(--clr-primary)', fontSize: '0.75rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>{t(ev.kind === 'auction' ? 'events_badge_auction' : 'events_badge_fair')}</div>
          {encerrado && (
            <div style={{ background: '#e2e8f0', color: '#334155', fontSize: '0.75rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 700 }}>{t('events_ended')}</div>
          )}
          {ev.status === 'live' && !encerrado && (
             <div style={{ background: 'rgba(239, 68, 68, 0.1)', color: '#B91C1C', fontSize: '0.75rem', padding: '2px 8px', borderRadius: '4px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
               <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#EF4444', display: 'inline-block', animation: 'pulse 1.5s infinite' }}></span>
               {t('events_live')}
             </div>
          )}
        </div>
        <h3 className="event-card-title" style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--clr-text)', marginBottom: '1rem', lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{ev.title}</h3>
        
        <div className="event-card-info" style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--clr-text-muted)', fontSize: '0.85rem', fontWeight: 500 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
            <circle cx="12" cy="10" r="3"/>
          </svg>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ev.location || t(ev.kind === 'auction' ? 'events_online' : 'events_no_location')}</span>
        </div>
      </div>
    </Link>
  )
}
