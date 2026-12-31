'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { getMeusLances, type SituacaoLance } from '@/lib/leiloes/meus-lances';
import { useLang } from '@/lib/idioma/lang-context';
import { localizedPath } from '@/lib/idioma/locale';
import { formatPrice } from '@/lib/currency';
import { imageUrl, SEM_FOTO } from '@/lib/anuncios/storage';
import { rotuloLote } from '@/lib/leiloes/rotulo-lote';
import styles from '../painel.module.css';

const TRANSLATIONS = {
  pt: {
    title: 'Meus lances', subtitle: 'Lotes em que você deu lance',
    emptyTitle: 'Você ainda não deu lances', emptyDesc: 'Quando você der um lance em um leilão, ele aparece aqui com a situação do lote.',
    explore: 'Ver leilões', loadError: 'Não foi possível carregar seus lances.', retry: 'Tentar de novo',
    mine: 'Seu maior lance', current: 'Lance atual', final: 'Lance final',
    bidAgain: 'Dar outro lance', see: 'Ver leilão',
    next: (org: string) => `${org || 'A leiloeira'} confirma o resultado e combina pagamento e entrega com você.`,
    contact: 'Contato:',
    status: { vencendo: 'Você está vencendo', superado: 'Lance superado', maior: 'Seu lance foi o maior', nao_foi_o_maior: 'Não foi o maior lance', cancelado: 'Leilão cancelado', pausado: 'Lances pausados' } as Record<SituacaoLance, string>,
  },
  es: {
    title: 'Mis pujas', subtitle: 'Lotes en los que pujaste',
    emptyTitle: 'Todavía no hiciste pujas', emptyDesc: 'Cuando pujes en un remate, aparece aquí con la situación del lote.',
    explore: 'Ver remates', loadError: 'No se pudieron cargar tus pujas.', retry: 'Intentar de nuevo',
    mine: 'Tu puja más alta', current: 'Puja actual', final: 'Puja final',
    bidAgain: 'Volver a pujar', see: 'Ver remate',
    next: (org: string) => `${org || 'La casa de remates'} confirma el resultado y coordina el pago y la entrega contigo.`,
    contact: 'Contacto:',
    status: { vencendo: 'Vas ganando', superado: 'Puja superada', maior: 'Tu puja fue la más alta', nao_foi_o_maior: 'No fue la puja más alta', cancelado: 'Remate cancelado', pausado: 'Pujas en pausa' } as Record<SituacaoLance, string>,
  },
};

const COR: Record<SituacaoLance, [string, string]> = {
  vencendo: ['#dcfce7', '#166534'], maior: ['#dcfce7', '#166534'], superado: ['#fee2e2', '#991b1b'],
  nao_foi_o_maior: ['#f1f5f9', '#475569'], cancelado: ['#f1f5f9', '#475569'], pausado: ['#fef3c7', '#92400e'],
};

export function BidsTab({ userId, visivel }: { userId: string; visivel: boolean }) {
  const { lang } = useLang();
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const es = lang === 'es';
  // Só consulta com a aba aberta; com leilão em disputa, atualiza sozinha.
  const { data, error, isLoading, mutate } = useSWR(visivel && userId ? ['meusLances', userId] : null, getMeusLances, {
    refreshInterval: d => (d?.some(l => l.situacao === 'vencendo' || l.situacao === 'superado') ? 15_000 : 0),
  });
  const brl = (v: number) => formatPrice(v, 'BRL', es ? 'es' : 'pt');

  return (
    <div className={styles.fadeIn}>
      <h1 className={styles.headerTitle}>{t.title}</h1>
      <p className={styles.headerSubtitle} style={{ marginBottom: '1.5rem' }}>{t.subtitle}</p>

      {!data && error ? (
        <div className={styles.emptyState}>
          <p>{t.loadError}</p>
          <button onClick={() => mutate()} className={styles.secondaryButton} style={{ marginTop: '1rem' }}>{t.retry}</button>
        </div>
      ) : isLoading || !data ? (
        <div className={styles.spinner} />
      ) : data.length === 0 ? (
        <div className={styles.emptyState} style={{ padding: '4rem 2rem', border: '1px dashed var(--clr-border)', borderRadius: '1rem', background: 'white' }}>
          <h3 className={styles.emptyStateTitle} style={{ fontSize: '1.5rem', fontWeight: 800 }}>{t.emptyTitle}</h3>
          <p className={styles.emptyStateDesc} style={{ maxWidth: 420, lineHeight: 1.6, color: 'var(--clr-text-muted)' }}>{t.emptyDesc}</p>
          <Link href={localizedPath('/leiloes', es ? 'es' : 'pt')} className={styles.primaryButton} style={{ marginTop: '1.5rem' }}>{t.explore}</Link>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '1rem' }}>
          {data.map(l => {
            const [fundo, cor] = COR[l.situacao];
            const encerrado = l.situacao === 'maior' || l.situacao === 'nao_foi_o_maior' || l.situacao === 'cancelado';
            const titulo = (es && l.tituloEs) || l.titulo;
            return (
              <li key={l.loteId} className={styles.card} style={{ padding: '1rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
                <img src={imageUrl(l.imagem, SEM_FOTO)} alt="" loading="lazy" style={{ width: 96, height: 72, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} />
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <span style={{ display: 'inline-block', background: fundo, color: cor, fontWeight: 700, fontSize: '.8rem', padding: '.2rem .6rem', borderRadius: 6 }}>{t.status[l.situacao]}</span>
                  <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: '.4rem 0 .15rem', overflowWrap: 'anywhere' }}>{rotuloLote(l.numero)} — {titulo}</h2>
                  <p style={{ margin: 0, fontSize: '.875rem', color: 'var(--clr-text-muted)' }}>{(es && l.leilao.tituloEs) || l.leilao.titulo}</p>
                </div>
                <dl style={{ display: 'flex', gap: '1.5rem', margin: 0, flexWrap: 'wrap' }}>
                  {[[t.mine, l.meuMaior], [encerrado ? t.final : t.current, l.atual]].map(([rotulo, valor]) => (
                    <div key={rotulo}>
                      <dt style={{ fontSize: '.8rem', color: 'var(--clr-text-muted)' }}>{rotulo}</dt>
                      <dd style={{ margin: 0, fontWeight: 700 }}>{brl(valor as number)}</dd>
                    </div>
                  ))}
                </dl>
                <Link href={localizedPath(`/leiloes/${l.leilao.slug}/${l.loteId}`, es ? 'es' : 'pt')} className={l.situacao === 'superado' ? styles.primaryButton : styles.secondaryButton}>
                  {l.situacao === 'superado' ? t.bidAgain : t.see}
                </Link>
                {l.situacao === 'maior' && (
                  <p style={{ flexBasis: '100%', margin: 0, fontSize: '.875rem', color: 'var(--clr-text-muted)', overflowWrap: 'anywhere' }}>
                    {t.next(l.leilao.organizador || '')}{l.leilao.contato && ` ${t.contact} ${l.leilao.contato}`}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
