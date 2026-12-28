'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLang } from '@/lib/idioma/lang-context';
import { tempoAteLeilao } from '@/lib/leiloes/tempo-ate-leilao';

/**
 * Quanto falta para o leilão, em texto. Ao zerar, busca o estado novo no
 * servidor e insiste a cada 30 s (até 10 vezes): a virada para "ao vivo" pode
 * demorar um pouco, e a lista guarda a resposta por 1 minuto.
 */
export default function ContagemLeilao({ data }: { data: string }) {
  const { lang } = useLang();
  const router = useRouter();
  // null até montar: o servidor não sabe a hora de quem está vendo.
  const [texto, setTexto] = useState<string | null>(null);

  useEffect(() => {
    const inicio = new Date(data).getTime();
    let buscas = 0;
    let proxima = 0;
    const atualiza = () => {
      const falta = inicio - Date.now();
      setTexto(tempoAteLeilao(falta, lang));
      if (falta <= 0 && Date.now() >= proxima) {
        proxima = Date.now() + 30_000;
        if (++buscas >= 10) clearInterval(id);
        router.refresh();
      }
    };
    const id = setInterval(atualiza, 1000);
    atualiza();
    return () => clearInterval(id);
  }, [data, lang, router]);

  return <>{texto ?? '\u00a0'}</>;
}
