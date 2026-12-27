'use client';

import { useState } from 'react';

// Parte da foto que pode sumir para ela preencher o quadro. Acima disso o corte
// esconderia o animal: a foto aparece inteira, sobre uma cópia desfocada dela.
const CORTE_MAXIMO = 0.3;

/** Preenche o elemento pai (que precisa de position: relative e altura própria). */
export function FotoDoLote({ src, alt }: { src: string; alt: string }) {
  const [inteira, setInteira] = useState(false);
  const caixa = { position: 'absolute', inset: 0, width: '100%', height: '100%' } as const;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {inteira && <img src={src} alt="" aria-hidden="true" style={{ ...caixa, objectFit: 'cover', filter: 'blur(24px) brightness(.6)', transform: 'scale(1.15)' }} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        style={{ ...caixa, objectFit: inteira ? 'contain' : 'cover' }}
        onLoad={({ currentTarget: i }) => {
          if (!i.naturalHeight || !i.clientHeight) return;
          const foto = i.naturalWidth / i.naturalHeight, quadro = i.clientWidth / i.clientHeight;
          setInteira(1 - Math.min(foto / quadro, quadro / foto) > CORTE_MAXIMO);
        }}
      />
    </>
  );
}
