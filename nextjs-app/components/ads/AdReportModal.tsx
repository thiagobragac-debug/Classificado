'use client';

import { createPortal } from 'react-dom';
import { useVoltarFecha } from '@/lib/telas/voltar-fecha';
import { useState, useEffect, useRef } from 'react';
import { getSupabase } from '@/lib/supabase';
import { X, CheckCircle, AlertTriangle } from 'lucide-react';
import { useLang } from '@/lib/idioma/lang-context';

interface AdReportModalProps {
  adId: string;
  isOpen: boolean;
  onClose: () => void;
}

// Códigos internos estáveis pros motivos de denúncia — desacoplados do texto
// exibido, que agora varia por idioma. O VALOR gravado em reports.reason
// continua sendo exatamente o texto em português de antes (REASON_DB_VALUE),
// pra não quebrar denúncias antigas nem qualquer filtro/relatório que já
// compare esse campo por igualdade de string.
const REPORT_REASON_CODES = [
  'fake_product',
  'misleading_price',
  'inappropriate_content',
  'spam',
  'scam',
  'other',
] as const;
type ReportReasonCode = typeof REPORT_REASON_CODES[number];

const REASON_DB_VALUE: Record<ReportReasonCode, string> = {
  fake_product: 'Produto inexistente ou falso',
  misleading_price: 'Preço enganoso',
  inappropriate_content: 'Conteúdo inapropriado',
  spam: 'Spam ou publicidade enganosa',
  scam: 'Golpe ou fraude',
  other: 'Outro',
};

// Traduções locais deste componente (padrão de components/ads/AdsSidebar.tsx)
// — o modal nunca importava useLang, então título, motivos, erros e botões
// ficavam sempre em português independente do idioma selecionado.
const TRANSLATIONS = {
  pt: {
    title: 'Denunciar Anúncio',
    reasons: REASON_DB_VALUE,
    close: 'Fechar',
    sentTitle: 'Denúncia enviada!',
    sentBody: 'Nossa equipe irá analisar em breve.',
    detailLabel: 'Conte o que aconteceu',
    detailHint: 'Isso ajuda nossa equipe a entender o problema.',
    rateLimited: 'Você enviou muitas denúncias seguidas. Espere um minuto e tente de novo.',
    limitePorHora: 'Você já enviou muitas denúncias. Tente de novo em uma hora.',
    genericError: 'Erro ao enviar denúncia. Tente novamente.',
    already: 'Você já denunciou este anúncio. Nossa equipe está analisando.',
    cancel: 'Cancelar',
    send: 'Enviar Denúncia',
    sending: 'Enviando...',
  },
  es: {
    title: 'Denunciar Anuncio',
    reasons: {
      fake_product: 'Producto inexistente o falso',
      misleading_price: 'Precio engañoso',
      inappropriate_content: 'Contenido inapropiado',
      spam: 'Spam o publicidad engañosa',
      scam: 'Estafa o fraude',
      other: 'Otro',
    } satisfies Record<ReportReasonCode, string>,
    close: 'Cerrar',
    sentTitle: '¡Denuncia enviada!',
    sentBody: 'Nuestro equipo la revisará pronto.',
    detailLabel: 'Cuéntanos qué pasó',
    detailHint: 'Esto ayuda a nuestro equipo a entender el problema.',
    rateLimited: 'Enviaste muchas denuncias seguidas. Espera un minuto e inténtalo de nuevo.',
    limitePorHora: 'Ya enviaste muchas denuncias. Inténtalo de nuevo en una hora.',
    genericError: 'Error al enviar la denuncia. Inténtalo de nuevo.',
    already: 'Ya denunciaste este anuncio. Nuestro equipo lo está analizando.',
    cancel: 'Cancelar',
    send: 'Enviar Denuncia',
    sending: 'Enviando...',
  },
} as const;

export function AdReportModal({ adId, isOpen, onClose }: AdReportModalProps) {
  const { lang } = useLang();
  const tr = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const [reportReason, setReportReason] = useState<ReportReasonCode | ''>('');
  const [detalhe, setDetalhe] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus trap — mesmo padrão de components/seller/ReviewModal.tsx (Tab/
  // Shift+Tab preso dentro do modal, foco inicial no primeiro elemento
  // focável). Antes só tratava Escape, deixando o Tab vazar pro conteúdo
  // atrás do overlay.
  useEffect(() => {
    if (!isOpen) {
      document.body.style.overflow = '';
      return;
    }
    document.body.style.overflow = 'hidden'; // Prevent background scrolling

    // Lido a cada Tab (não guardado uma única vez) porque o conteúdo do
    // modal muda depois de enviar a denúncia (reportSent troca pra tela de
    // sucesso, com outro conjunto de elementos focáveis).
    const getFocusable = () =>
      containerRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      ) ?? null;

    getFocusable()?.[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // 'Outro' sozinho não diz nada a quem vai analisar.
  const podeEnviar = !!reportReason && (reportReason !== 'other' || detalhe.trim().length >= 5);

  const sendReport = async () => {
    if (!podeEnviar || !reportReason || !adId) return;
    setIsSending(true);
    setErrorMsg('');

    const sb = getSupabase();
    const { data: { session } } = await sb.auth.getSession();

    // Zero rate limit aqui — um usuário (ou visitante anônimo) podia disparar denúncias falsas em loop
    // contra o mesmo anúncio. Sem sessão (denúncia anônima, ainda permitida por design), não tem como
    // saber quem é de verdade — limita por anúncio em vez de por usuário, pra pelo menos travar flood
    // contra um alvo só. Chamava check_rate_limit(p_bucket livre) direto, mas o EXECUTE dessa função
    // foi revogado de anon/authenticated em 20260830200000 (fecha bypass de bucket livre) — a chamada
    // sempre retornava erro de permissão, nunca tratado, então este guard nunca disparava de verdade.
    // rpc_check_report_rate_limit(p_ad_id) (RPC nova — constrói o bucket internamente a partir de
    // auth.uid() quando logado, ou do próprio p_ad_id quando anônimo, nunca de um bucket livre)
    // restaura o pré-check sem reabrir o bypass original. Nome com prefixo rpc_pra evitar confusão com
    // check_report_rate_limit() (a função de TRIGGER homônima já existente, 0 parâmetros, returns
    // trigger — não colidia de fato por assinatura diferente, mas o prefixo deixa a distinção clara
    // depois do susto com check_message_rate_limit() na mesma migration).
    const { data: dentroDoLimite, error: rateLimitError } = await sb.rpc('rpc_check_report_rate_limit', { p_ad_id: adId })
    if (rateLimitError) {
      console.warn('[AdReportModal] rpc_check_report_rate_limit falhou, seguindo sem pré-check client-side (trigger no banco continua protegendo):', rateLimitError.message);
    } else if (dentroDoLimite === false) {
      setErrorMsg(tr.rateLimited);
      setIsSending(false);
      return;
    }

    const { error } = await sb.from('reports').insert({
      ad_id: adId,
      reporter_id: session?.user?.id ?? null,
      // Valor gravado continua o código estável em PT (REASON_DB_VALUE),
      // independente do idioma em que o motivo foi exibido/selecionado.
      reason: reportReason === 'other' ? `${REASON_DB_VALUE.other}: ${detalhe.trim()}` : REASON_DB_VALUE[reportReason],
    });

    if (error) {
      // 23505: esta pessoa já tem uma denúncia deste anúncio em análise.
      setErrorMsg(error.code === '23505' ? tr.already : /rate limit/i.test(error.message) ? tr.limitePorHora : tr.genericError);
      setIsSending(false);
      return;
    }

    setReportSent(true);
    setIsSending(false);
  };

  const handleClose = () => {
    setReportSent(false);
    setReportReason('');
    setDetalhe('');
    setErrorMsg('');
    onClose();
  };

  useVoltarFecha(isOpen, handleClose, isSending);

  if (!isOpen) return null;

  // No body: dentro da coluna do anúncio o cabeçalho do site cobria o X no celular.
  return createPortal(
    <div
      className="report-modal-overlay"
      onClick={(e) => { if (e.target === e.currentTarget) handleClose(); }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '1rem'
      }}
    >
      <div
        ref={containerRef}
        className="report-modal-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
        style={{
          background: 'var(--clr-surface)',
          padding: '2rem',
          borderRadius: '1rem',
          maxWidth: '500px',
          width: '100%',
          // Celular baixo com o campo de texto aberto: rola em vez de cortar os botões.
          maxHeight: 'calc(100dvh - 2rem)',
          overflowY: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          position: 'relative'
        }}
      >
        <button
          onClick={handleClose}
          aria-label={tr.close}
          style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--clr-text-muted)' }}
        >
          <X className="w-6 h-6" />
        </button>

        {reportSent ? (
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
              <CheckCircle className="w-16 h-16 text-green-500" />
            </div>
            <h3 style={{ fontSize: '1.5rem', fontWeight: 700 }}>{tr.sentTitle}</h3>
            <p style={{ color: 'var(--clr-text-muted)', marginTop: '0.5rem', marginBottom: '1.5rem' }}>{tr.sentBody}</p>
            <button className="btn btn--primary" style={{ width: '100%' }} onClick={handleClose}>
              {tr.close}
            </button>
          </div>
        ) : (
          <>
            <h3
              id="report-modal-title"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.25rem', fontWeight: 700, marginBottom: '1.5rem' }}
            >
              <AlertTriangle className="w-6 h-6 text-amber-500" /> {tr.title}
            </h3>

            <div className="report-reasons" style={{ display: 'grid', gap: '0.5rem', marginBottom: '1.5rem' }}>
              {REPORT_REASON_CODES.map(code => (
                <button
                  key={code}
                  className={`report-reason-btn ${reportReason === code ? 'selected' : ''}`}
                  onClick={() => setReportReason(code)}
                  style={{
                    padding: '0.75rem',
                    textAlign: 'left',
                    borderRadius: '0.5rem',
                    border: `1px solid ${reportReason === code ? 'var(--clr-primary)' : 'var(--clr-border)'}`,
                    background: reportReason === code ? 'var(--clr-primary-light, #f0fdf4)' : 'transparent',
                    color: 'var(--clr-text)',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  {tr.reasons[code]}
                </button>
              ))}
            </div>

            {reportReason === 'other' && (
              <div style={{ marginBottom: '1.25rem' }}>
                <label htmlFor="report-detalhe" style={{ display: 'block', fontWeight: 600, marginBottom: '0.35rem' }}>{tr.detailLabel}</label>
                <textarea
                  id="report-detalhe"
                  className="form-control"
                  rows={3}
                  maxLength={500}
                  value={detalhe}
                  onChange={e => setDetalhe(e.target.value)}
                  aria-describedby="report-detalhe-dica"
                  style={{ width: '100%', padding: '0.6rem 0.75rem', border: '1px solid var(--clr-border)', borderRadius: '0.5rem', font: 'inherit', resize: 'vertical' }}
                />
                <small id="report-detalhe-dica" style={{ color: 'var(--clr-text-muted)' }}>{tr.detailHint}</small>
              </div>
            )}

            {errorMsg && (
              <div style={{ marginBottom: '1rem', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem', background: '#fef2f2', color: '#991b1b' }}>
                {errorMsg}
              </div>
            )}

            <div style={{ display: 'flex', gap: '1rem' }}>
              <button
                className="btn btn--outline"
                style={{ flex: 1, padding: '0.8rem', borderRadius: '0.8rem' }}
                onClick={handleClose}
              >
                {tr.cancel}
              </button>
              <button
                className="btn btn--primary"
                style={{ flex: 1, padding: '0.8rem', borderRadius: '0.8rem', opacity: (!podeEnviar || isSending) ? 0.6 : 1 }}
                onClick={sendReport}
                disabled={!podeEnviar || isSending}
              >
                {isSending ? tr.sending : tr.send}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
