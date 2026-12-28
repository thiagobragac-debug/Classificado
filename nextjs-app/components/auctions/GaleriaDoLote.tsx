'use client';

import { useState } from 'react';
import { AppImage as Image } from '@/components/AppImage';
import { idDoYoutube } from '@/lib/leiloes/youtube';
import type { Lang } from '@/lib/constants';
import { FotoDoLote } from './FotoDoLote';
import styles from './lote.module.css';

const TEXTO = {
  pt: { foto: (n: number, total: number) => `Ver foto ${n} de ${total}`, video: 'Ver o vídeo do lote', semFoto: 'Este lote ainda não tem foto.' },
  es: { foto: (n: number, total: number) => `Ver foto ${n} de ${total}`, video: 'Ver el video del lote', semFoto: 'Este lote todavía no tiene foto.' },
} as const;

/** Foto grande com as miniaturas embaixo. O vídeo, se houver, é a última. */
export function GaleriaDoLote({ fotos, video, titulo, lang }: { fotos: string[]; video: string | null; titulo: string; lang: Lang }) {
  const T = TEXTO[lang];
  const itens = [...fotos.map(url => ({ video: false, url })), ...(video ? [{ video: true, url: video }] : [])];
  const [indice, setIndice] = useState(0);
  const item = itens[Math.min(indice, itens.length - 1)];
  const youtube = item?.video ? idDoYoutube(item.url) : null;

  return (
    <div className={styles.galeria}>
      <div className={styles.quadro}>
        {!item ? <p>{T.semFoto}</p>
          : youtube ? <iframe key={youtube} src={`https://www.youtube.com/embed/${youtube}?autoplay=1&mute=1`} allow="autoplay; encrypted-media" allowFullScreen title={titulo} />
          : item.video ? <video key={item.url} src={item.url} controls autoPlay muted playsInline />
          : <FotoDoLote key={item.url} src={item.url} alt={titulo} />}
      </div>
      {itens.length > 1 && (
        <div className={styles.miniaturas}>
          {itens.map((x, i) => (
            <button key={x.url} type="button" onClick={() => setIndice(i)} aria-pressed={i === indice} aria-label={x.video ? T.video : T.foto(i + 1, fotos.length)}>
              {x.video
                ? <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                : <Image miniatura src={x.url} alt="" fill sizes="112px" style={{ objectFit: 'cover' }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
