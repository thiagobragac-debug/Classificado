'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useLang } from '@/lib/lang-context';
import { aoAbrirPreferencias, gravarConsentimento, lerConsentimento, type Consentimento } from '@/lib/cookie-consent';

const TEXTOS = {
  pt: {
    titulo: 'Aviso de cookies',
    texto: 'Usamos cookies necessários para o site funcionar. Com sua permissão, usamos também cookies do Google para medir visitas e exibir publicidade.',
    politica: 'Política de Cookies',
    recusar: 'Só os necessários',
    aceitar: 'Aceitar todos',
  },
  es: {
    titulo: 'Aviso de cookies',
    texto: 'Usamos cookies necesarias para que el sitio funcione. Con tu permiso, también usamos cookies de Google para medir visitas y mostrar publicidad.',
    politica: 'Política de Cookies',
    recusar: 'Solo las necesarias',
    aceitar: 'Aceptar todas',
  },
} as const;

interface Props {
  adsenseClientId?: string | null;
  gaId?: string;
  nonce?: string;
}

/** Aviso de cookies. Os scripts do Google só entram na página depois do aceite. */
export function CookieConsent({ adsenseClientId, gaId, nonce }: Props) {
  const { lang } = useLang();
  const t = TEXTOS[lang];
  const [escolha, setEscolha] = useState<Consentimento | null>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    const salva = lerConsentimento();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- cookie só existe no navegador
    setEscolha(salva);
    setAberto(!salva);
    return aoAbrirPreferencias(() => setAberto(true));
  }, []);

  const escolher = (valor: Consentimento) => {
    const retirou = escolha === 'todos' && valor === 'essenciais';
    gravarConsentimento(valor);
    setEscolha(valor);
    setAberto(false);
    // Script já carregado não dá para descarregar: recarrega sem ele.
    if (retirou) window.location.reload();
  };

  return (
    <>
      {escolha === 'todos' && adsenseClientId && (
        <Script
          id="adsense"
          strategy="afterInteractive"
          nonce={nonce}
          crossOrigin="anonymous"
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseClientId}`}
        />
      )}
      {escolha === 'todos' && gaId && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" nonce={nonce} />
          <Script
            id="ga4-init"
            strategy="afterInteractive"
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${gaId}');
              `,
            }}
          />
        </>
      )}
      {aberto && (
        <section className="cookie-consent" aria-label={t.titulo}>
          <p>
            {t.texto} <Link href="/institucional?page=cookies">{t.politica}</Link>
          </p>
          <div className="cookie-consent__acoes">
            <button type="button" onClick={() => escolher('essenciais')}>{t.recusar}</button>
            <button type="button" onClick={() => escolher('todos')}>{t.aceitar}</button>
          </div>
        </section>
      )}
    </>
  );
}
