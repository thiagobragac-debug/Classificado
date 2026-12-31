'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useLang } from '@/lib/idioma/lang-context';
import { localizedPath } from '@/lib/idioma/locale';
import { whatsappDigitado } from '@/lib/contas/telefone-whatsapp';
import { ASSUNTO_LEILOEIRA } from '@/lib/emails/assunto-leiloeira';
import styles from './divulgue.module.css';

const TEXTO = {
  pt: {
    titulo: 'Fale com a gente', leiloeira: 'Leiloeira ou organizador', leiloeiraEx: 'Nome da empresa', whatsapp: 'WhatsApp com DDD',
    leilao: 'Nome do leilão', leilaoEx: 'Ex.: Leilão Nelore Elite', data: 'Data', opcional: '(se já tiver)', conte: 'Conte sobre o leilão', conteEx: 'Raça, quantidade de lotes, link do catálogo',
    enviar: 'Enviar pedido', enviando: 'Enviando…', resposta: 'Respondemos pelo WhatsApp informado.', privacidade: 'Como cuidamos dos seus dados',
    faltaNome: 'Informe o nome da leiloeira ou do organizador.', faltaWhats: 'Confira o WhatsApp: informe o DDD e o número.',
    limite: 'Muitos pedidos em pouco tempo. Aguarde 10 minutos e tente de novo.', erro: 'Não foi possível enviar. Confira sua internet e tente de novo.',
    ok: 'Pedido recebido', okTexto: (n: string) => `Vamos responder pelo WhatsApp ${n}.`, outro: 'Enviar outro pedido',
  },
  es: {
    titulo: 'Habla con nosotros', leiloeira: 'Casa de remates u organizador', leiloeiraEx: 'Nombre de la empresa', whatsapp: 'WhatsApp con código de país',
    leilao: 'Nombre del remate', leilaoEx: 'Ej.: Remate Nelore Elite', data: 'Fecha', opcional: '(si ya la tienes)', conte: 'Cuéntanos sobre el remate', conteEx: 'Raza, cantidad de lotes, enlace del catálogo',
    enviar: 'Enviar pedido', enviando: 'Enviando…', resposta: 'Respondemos por el WhatsApp informado.', privacidade: 'Cómo cuidamos tus datos',
    faltaNome: 'Ingresa el nombre de la casa de remates o del organizador.', faltaWhats: 'Revisa el WhatsApp: ingresa el número completo. Desde fuera de Brasil, empieza con +.',
    limite: 'Demasiados pedidos en poco tiempo. Espera 10 minutos e intenta de nuevo.', erro: 'No se pudo enviar. Revisa tu conexión e intenta de nuevo.',
    ok: 'Pedido recibido', okTexto: (n: string) => `Vamos a responder por el WhatsApp ${n}.`, outro: 'Enviar otro pedido',
  },
} as const;

const VAZIO = { leiloeira: '', whatsapp: '', leilao: '', data: '', conte: '' };

export function FormDivulgarLeilao() {
  const { lang } = useLang();
  const T = TEXTO[lang];
  const [form, setForm] = useState(VAZIO);
  const [erros, setErros] = useState<{ leiloeira?: string; whatsapp?: string; geral?: string }>({});
  const [estado, setEstado] = useState<'preenchendo' | 'enviando' | 'enviado'>('preenchendo');
  const nomeRef = useRef<HTMLInputElement>(null);
  const whatsRef = useRef<HTMLInputElement>(null);

  const mudar = (campo: keyof typeof VAZIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(f => ({ ...f, [campo]: e.target.value }));
    setErros(x => ({ ...x, [campo]: undefined, geral: undefined }));
  };

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (estado === 'enviando') return;
    const faltas = {
      leiloeira: form.leiloeira.trim() ? undefined : T.faltaNome,
      whatsapp: whatsappDigitado(form.whatsapp) ? undefined : T.faltaWhats,
    };
    setErros(faltas);
    if (faltas.leiloeira) return nomeRef.current?.focus();
    if (faltas.whatsapp) return whatsRef.current?.focus();
    setEstado('enviando');
    // Quem lê é o administrador, no painel: sempre em português.
    const linhas = [
      ['Leiloeira ou organizador', form.leiloeira], ['WhatsApp', form.whatsapp], ['Leilão', form.leilao],
      ['Data', form.data.split('-').reverse().join('/')], ['Sobre o leilão', form.conte],
    ].filter(([, v]) => v.trim()).map(([k, v]) => `${k}: ${v.trim()}`);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.leiloeira, phone: form.whatsapp, subject: ASSUNTO_LEILOEIRA, message: linhas.join('\n'), lang }),
      });
      if (!res.ok) {
        setErros({ geral: res.status === 429 ? T.limite : T.erro });
        return setEstado('preenchendo');
      }
      setEstado('enviado');
    } catch {
      setErros({ geral: T.erro });
      setEstado('preenchendo');
    }
  };

  if (estado === 'enviado') {
    return (
      <section className={styles.cartao} role="status">
        <h2>{T.ok}</h2>
        <p>{T.okTexto(form.whatsapp.trim())}</p>
        <button type="button" className={styles.outro} onClick={() => { setForm(VAZIO); setEstado('preenchendo'); }}>{T.outro}</button>
      </section>
    );
  }

  return (
    <form className={styles.cartao} onSubmit={enviar} noValidate>
      <h2>{T.titulo}</h2>
      <div className={styles.campos}>
        <div>
          <label htmlFor="dl-leiloeira">{T.leiloeira}</label>
          <input ref={nomeRef} id="dl-leiloeira" autoComplete="organization" placeholder={T.leiloeiraEx} maxLength={200} value={form.leiloeira} onChange={mudar('leiloeira')} required aria-invalid={!!erros.leiloeira} aria-describedby={erros.leiloeira ? 'dl-leiloeira-erro' : undefined} />
          {erros.leiloeira && <p id="dl-leiloeira-erro" className={styles.erro}>{erros.leiloeira}</p>}
        </div>
        <div>
          <label htmlFor="dl-whatsapp">{T.whatsapp}</label>
          <input ref={whatsRef} id="dl-whatsapp" type="tel" autoComplete="tel" placeholder={lang === 'es' ? '+595 981 123456' : '(34) 99999-0000'} maxLength={40} value={form.whatsapp} onChange={mudar('whatsapp')} required aria-invalid={!!erros.whatsapp} aria-describedby={erros.whatsapp ? 'dl-whatsapp-erro' : undefined} />
          {erros.whatsapp && <p id="dl-whatsapp-erro" className={styles.erro}>{erros.whatsapp}</p>}
        </div>
        <div>
          <label htmlFor="dl-leilao">{T.leilao} <small>{T.opcional}</small></label>
          <input id="dl-leilao" placeholder={T.leilaoEx} maxLength={200} value={form.leilao} onChange={mudar('leilao')} />
        </div>
        <div>
          <label htmlFor="dl-data">{T.data} <small>{T.opcional}</small></label>
          <input id="dl-data" type="date" value={form.data} onChange={mudar('data')} />
        </div>
        <div className={styles.largo}>
          <label htmlFor="dl-conte">{T.conte}</label>
          <textarea id="dl-conte" rows={4} placeholder={T.conteEx} maxLength={4000} value={form.conte} onChange={mudar('conte')} />
        </div>
      </div>
      {erros.geral && <p role="alert" className={styles.erro}>{erros.geral}</p>}
      <button type="submit" className={styles.enviar} disabled={estado === 'enviando'}>{estado === 'enviando' ? T.enviando : T.enviar}</button>
      <p className={styles.resposta}>{T.resposta} <Link href={localizedPath('/institucional?page=privacidade', lang)}>{T.privacidade}</Link></p>
    </form>
  );
}
