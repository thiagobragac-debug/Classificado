'use client';

import { useLang } from '@/lib/idioma/lang-context';

const TEXTO = {
  pt: 'O Tauze Class é um site de classificados. Os anúncios são de responsabilidade de quem os publica. Não vendemos, não intermediamos e não garantimos os produtos, animais ou serviços anunciados.',
  es: 'Tauze Class es un sitio de clasificados. Los anuncios son responsabilidad de quien los publica. No vendemos, no intermediamos ni garantizamos los productos, animales o servicios anunciados.',
} as const;

/** Aviso do rodapé: o site divulga anúncios de terceiros e não responde por eles. */
export default function AvisoClassificado() {
  const { lang } = useLang();
  return <p style={{ margin: '0 0 1rem', fontSize: '.8rem', lineHeight: 1.6, color: '#94a3b8' }}>{TEXTO[lang as 'pt' | 'es'] ?? TEXTO.pt}</p>;
}
