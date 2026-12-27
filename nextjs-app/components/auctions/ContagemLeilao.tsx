'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLang } from '@/lib/lang-context';
import { tempoAteLeilao } from '@/lib/tempo-ate-leilao';

/** Quanto falta para o leilão, em texto. Ao zerar, busca o estado novo no servidor. */
export default function ContagemLeilao({ data }: { data: string }) {
  const { lang } = useLang();
  const router = useRouter();
  // null até montar: o servidor não sabe a hora de quem está vendo.
  const [texto, setTexto] = useState<string | null>(null);

  useEffect(() => {
    const inicio = new Date(data).getTime();
    const atualiza = () => {
      const falta = inicio - Date.now();
      setTexto(tempoAteLeilao(falta, lang));
      if (falta <= 0) {
        clearInterval(id);
        router.refresh();
      }
    };
    const id = setInterval(atualiza, 1000);
    atualiza();
    return () => clearInterval(id);
  }, [data, lang, router]);

  return <>{texto ?? '\u00a0'}</>;
}
