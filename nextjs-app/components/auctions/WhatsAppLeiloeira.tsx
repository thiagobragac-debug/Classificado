import type { CSSProperties } from 'react';
import type { Lang } from '@/lib/constants';

const TEXTO = {
  pt: { rotulo: 'Falar com a leiloeira', mensagem: (assunto: string, url: string) => `Olá! Vi ${assunto} no Tauze Class e quero mais informações. ${url}` },
  es: { rotulo: 'Hablar con la casa de remates', mensagem: (assunto: string, url: string) => `¡Hola! Vi ${assunto} en Tauze Class y quiero más información. ${url}` },
} as const;

/** Abre a conversa com a leiloeira já dizendo de qual leilão ou lote se trata. */
export function WhatsAppLeiloeira({ numero, lang, assunto, url, className, style }: {
  numero: string; lang: Lang; assunto: string; url: string; className?: string; style?: CSSProperties;
}) {
  const T = TEXTO[lang];
  return (
    <a href={`https://wa.me/${numero}?text=${encodeURIComponent(T.mensagem(assunto, url))}`} target="_blank" rel="noopener noreferrer" className={className} style={style}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.6 7.3L3 21l2.2-5.3A8.4 8.4 0 1 1 21 11.5z" /></svg>
      {T.rotulo}
    </a>
  );
}
