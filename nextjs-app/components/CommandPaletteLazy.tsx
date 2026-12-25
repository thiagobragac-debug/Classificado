'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

// A paleta (Ctrl+K) entrava no JavaScript de TODA página pública, embora quase
// nenhum visitante a abra. Aqui fica só o atalho de teclado; o componente de
// verdade (e o framer-motion que ele usa) só é baixado no primeiro Ctrl+K.
const CommandPalette = dynamic(
  () => import('./CommandPalette').then((m) => m.CommandPalette),
  { ssr: false }
);

export function CommandPaletteLazy() {
  const [carregar, setCarregar] = useState(false);

  useEffect(() => {
    if (carregar) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCarregar(true);
      }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [carregar]);

  return carregar ? <CommandPalette defaultOpen /> : null;
}
