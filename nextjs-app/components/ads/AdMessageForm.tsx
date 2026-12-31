'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getSupabase, sendMessage as enviarMensagem, SendMessageError } from '@/lib/supabase';
import { useLang } from '@/lib/idioma/lang-context';

// Mesmo padrão de components/seller/ReviewModal.tsx (textarea com
// maxLength + contador "X/limite" visível).
const MAX_MESSAGE_LENGTH = 1000;

// Traduções locais deste componente (padrão de components/ads/AdsSidebar.tsx)
// — o formulário nunca importava useLang, então placeholder, erros e o toast
// de sucesso ficavam sempre em português independente do idioma selecionado.
const TRANSLATIONS = {
  pt: {
    placeholder: 'Olá! Tenho interesse neste anúncio e gostaria de mais informações...',
    needLogin: 'Você precisa estar logado para enviar mensagens.',
    loginCta: 'Fazer login',
    rateLimited: 'Você chegou ao limite de mensagens por hora (20 no total, 8 para a mesma pessoa). Seu texto continua aqui: envie de novo em até 1 hora.',
    unavailable: 'Esta conta não está mais disponível e não recebe mensagens.',
    genericError: 'Erro ao enviar. Tente novamente.',
    seuAnuncio: 'Este anúncio é seu. As mensagens de quem se interessar chegam em Minhas Mensagens.',
    seuAnuncioCta: 'Abrir Minhas Mensagens',
    success: '✓ Mensagem enviada com sucesso!',
    successHint: 'O vendedor foi avisado e pode responder a qualquer momento. Acompanhe em Minhas Mensagens para não perder a resposta.',
    successCta: 'Acompanhar a resposta',
    sending: 'Enviando…',
    send: 'Enviar Mensagem',
  },
  es: {
    placeholder: '¡Hola! Estoy interesado en este anuncio y me gustaría más información...',
    needLogin: 'Debes iniciar sesión para enviar mensajes.',
    loginCta: 'Iniciar sesión',
    rateLimited: 'Llegaste al límite de mensajes por hora (20 en total, 8 para la misma persona). Tu texto sigue aquí: envíalo de nuevo en hasta 1 hora.',
    unavailable: 'Esta cuenta ya no está disponible y no recibe mensajes.',
    genericError: 'Error al enviar. Inténtalo de nuevo.',
    seuAnuncio: 'Este anuncio es tuyo. Los mensajes de los interesados llegan a Mis Mensajes.',
    seuAnuncioCta: 'Abrir Mis Mensajes',
    success: '✓ ¡Mensaje enviado con éxito!',
    successHint: 'Avisamos al vendedor y puede responder en cualquier momento. Sigue la conversación en Mis Mensajes para no perder la respuesta.',
    successCta: 'Seguir la respuesta',
    sending: 'Enviando…',
    send: 'Enviar Mensaje',
  },
} as const;

interface AdMessageFormProps {
  adId: string;
  receiverId: string | null;
}

export function AdMessageForm({ adId, receiverId }: AdMessageFormProps) {
  const { lang } = useLang();
  const pathname = usePathname();
  const tr = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const [msgText, setMsgText] = useState('');
  const [msgStatus, setMsgStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [msgSending, setMsgSending] = useState(false);
  // A sessão só era checada dentro de sendMessage(), no clique de enviar — um visitante deslogado
  // digitava a mensagem inteira só pra descobrir, ao clicar, que precisava logar (e perdia o texto).
  // Agora checa ao montar e mostra um estado dedicado no lugar do textarea pra quem não está logado.
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  const [ehDono, setEhDono] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const sb = getSupabase();
      const { data: { session } } = await sb.auth.getSession();
      if (!active) return;
      setIsLoggedIn(!!session);
      setEhDono(!!receiverId && session?.user.id === receiverId);
    })();
    return () => { active = false; };
  }, [receiverId]);

  const sendMessage = async () => {
    if (!msgText.trim()) return;
    // Sem receiverId (ad.user_id nulo), o clique em "Enviar Mensagem" falhava em silêncio — nenhum
    // status de erro era mostrado, o usuário não tinha como saber por que nada aconteceu.
    if (!receiverId) {
      setMsgStatus({ type: 'error', text: tr.genericError });
      return;
    }

    setMsgSending(true);
    setMsgStatus(null);

    // O envio passa por POST /api/messages (lib/supabase.ts → sendMessage):
    // o servidor grava com a sessão do próprio usuário — as regras do banco
    // (quem pode escrever pra quem + limite de envio por hora) continuam
    // sendo a autoridade — e, depois, avisa o vendedor por e-mail. A rota já
    // devolve o motivo classificado (sem sessão, limite, etc.), então o
    // pré-check de limite que existia aqui (rpc_check_message_rate_limit,
    // uma ida extra ao banco a cada envio) deixou de ser necessário.
    try {
      await enviarMensagem(adId, receiverId, msgText.trim());
      setMsgStatus({ type: 'success', text: tr.success });
      setMsgText('');
    } catch (err) {
      const reason = err instanceof SendMessageError ? err.reason : 'internal';
      if (reason === 'unauthorized') setMsgStatus({ type: 'error', text: tr.needLogin });
      else if (reason === 'rate_limited') setMsgStatus({ type: 'error', text: tr.rateLimited });
      else if (reason === 'receiver_unavailable') setMsgStatus({ type: 'error', text: tr.unavailable });
      else setMsgStatus({ type: 'error', text: tr.genericError });
    }

    setMsgSending(false);
  };

  // id usado pelo CTA fixo mobile (app/(public)/anuncio/[id]/page.tsx) pra
  // dar scroll + foco até aqui quando o vendedor não tem WhatsApp cadastrado.
  if (isLoggedIn === false || ehDono) {
    return (
      <div id="ad-message-form" className="msg-body" style={{ marginTop: '1rem', background: 'var(--clr-surface-alt)', padding: '1rem', borderRadius: '0.8rem' }}>
        <p style={{ margin: 0, marginBottom: '0.75rem', color: 'var(--clr-text-muted)', fontSize: '0.9rem' }}>{ehDono ? tr.seuAnuncio : tr.needLogin}</p>
        <Link
          href={ehDono ? '/painel#messages' : `/login?redirectTo=${encodeURIComponent(pathname || '/')}`}
          className="btn btn--primary"
          style={{ width: '100%', padding: '0.75rem', borderRadius: '0.5rem', display: 'flex', justifyContent: 'center', textDecoration: 'none' }}
        >
          {ehDono ? tr.seuAnuncioCta : tr.loginCta}
        </Link>
      </div>
    );
  }

  return (
    <div id="ad-message-form" className="msg-body" style={{ marginTop: '1rem', background: 'var(--clr-surface-alt)', padding: '1rem', borderRadius: '0.8rem' }}>
      {msgStatus && (
        <div 
          className={`msg-alert ${msgStatus.type}`}
          style={{
            padding: '0.75rem',
            marginBottom: '1rem',
            borderRadius: '0.5rem',
            fontSize: '0.875rem',
            background: msgStatus.type === 'success' ? '#dcfce7' : '#fee2e2',
            color: msgStatus.type === 'success' ? '#166534' : '#991b1b',
            border: `1px solid ${msgStatus.type === 'success' ? '#bbf7d0' : '#fecaca'}`
          }}
        >
          {msgStatus.text}
          {/* Depois de enviar, o comprador costuma sair do site. Diz onde a
              resposta aparece e leva direto pra lá (decisão do dono,
              2026-12-24: manter a regra de não mandar e-mail a quem escreveu
              há menos de 10 min e, em troca, incentivar o comprador a
              acompanhar a conversa). */}
          {msgStatus.type === 'success' && (
            <>
              <div style={{ marginTop: '0.4rem', fontWeight: 400 }}>{tr.successHint}</div>
              <Link href="/painel#messages" style={{ display: 'inline-block', marginTop: '0.5rem', fontWeight: 700, color: '#166534', textDecoration: 'underline' }}>
                {tr.successCta} →
              </Link>
            </>
          )}
        </div>
      )}
      <textarea
        className="msg-textarea"
        placeholder={tr.placeholder}
        value={msgText}
        onChange={e => setMsgText(e.target.value)}
        maxLength={MAX_MESSAGE_LENGTH}
        style={{
          width: '100%',
          minHeight: '100px',
          padding: '0.75rem',
          borderRadius: '0.5rem',
          border: '1px solid var(--clr-border)',
          resize: 'vertical',
          marginBottom: '0.25rem',
          fontFamily: 'inherit'
        }}
      />
      <p style={{ fontSize: '0.78rem', color: 'var(--clr-text-muted)', textAlign: 'right', marginTop: 0, marginBottom: '1rem' }}>
        {msgText.length}/{MAX_MESSAGE_LENGTH}
      </p>
      <button
        className="btn btn--primary"
        onClick={sendMessage}
        disabled={msgSending || !msgText.trim()}
        style={{ width: '100%', padding: '0.75rem', borderRadius: '0.5rem', opacity: (msgSending || !msgText.trim()) ? 0.7 : 1 }}
      >
        {msgSending ? tr.sending : tr.send}
      </button>
    </div>
  );
}
