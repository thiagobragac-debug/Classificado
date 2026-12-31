'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useLang } from '@/lib/idioma/lang-context';
import { ajustarRegiaoAoConsentimento } from '@/lib/hooks/useGeoLocation';
import { aoAbrirPreferencias, aoMudarConsentimento, gravarConsentimento, type Consentimento } from '@/lib/seguranca/cookie-consent';

const TEXTOS = {
  pt: {
    titulo: 'Aviso de cookies',
    texto: 'Usamos cookies necessários e, se você permitir, cookies do Google para medir visitas e exibir anúncios, além de guardar sua região para a próxima visita.',
    politica: 'Política de Cookies',
    recusar: 'Só os necessários',
    aceitar: 'Aceitar todos',
  },
  es: {
    titulo: 'Aviso de cookies',
    texto: 'Usamos cookies necesarias y, si lo permites, cookies de Google para medir visitas y mostrar anuncios, además de guardar tu región para la próxima visita.',
    politica: 'Política de Cookies',
    recusar: 'Solo las necesarias',
    aceitar: 'Aceptar todas',
  },
} as const;

interface Props {
  adsenseClientId?: string | null;
  gaId?: string;
  nonce?: string;
  /** Escolha lida do cookie no servidor: o aviso já sai no HTML, sem esperar o JavaScript. */
  escolhaInicial?: Consentimento | null;
}

/** Aviso de cookies. Os scripts do Google só entram na página depois do aceite. */
export function CookieConsent({ adsenseClientId, gaId, nonce, escolhaInicial = null }: Props) {
  const { lang } = useLang();
  const t = TEXTOS[lang];
  const [escolha, setEscolha] = useState<Consentimento | null>(escolhaInicial);
  const [aberto, setAberto] = useState(!escolhaInicial);

  useEffect(() => aoAbrirPreferencias(() => setAberto(true)), []);
  useEffect(() => {
    ajustarRegiaoAoConsentimento();
    return aoMudarConsentimento(ajustarRegiaoAoConsentimento);
  }, []);

  // No celular o aviso cobria o botão "Filtros" e a barra "Enviar Mensagem".
  // Informa a altura ocupada para que esses botões fixos subam (globals.css).
  const avisoRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const raiz = document.documentElement;
    const el = avisoRef.current;
    if (!aberto || !el) { raiz.style.removeProperty('--cookie-h'); return; }
    const medir = () => raiz.style.setProperty('--cookie-h', `${Math.ceil(el.getBoundingClientRect().height) + 24}px`);
    medir();
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null;
    obs?.observe(el);
    return () => { obs?.disconnect(); raiz.style.removeProperty('--cookie-h'); };
  }, [aberto]);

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
        <section ref={avisoRef} className="cookie-consent" aria-label={t.titulo}>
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
