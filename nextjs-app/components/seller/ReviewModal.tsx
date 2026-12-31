'use client';

import { depoisDeFechar, useVoltarFecha } from '@/lib/telas/voltar-fecha';
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao';
import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import { showToast } from '@/lib/toast';
import { useLang } from '@/lib/idioma/lang-context';

const TRANSLATIONS = {
  pt: {
    selectStar: 'Selecione pelo menos 1 estrela.',
    entrar: 'Entrar para avaliar',
    mustBeLoggedIn: 'Você precisa estar logado para avaliar.',
    alreadyReviewed: 'Você já avaliou este vendedor.',
    cannotReviewSelf: 'Você não pode avaliar a si mesmo.',
    genericError: 'Erro ao enviar avaliação',
    reviewSent: 'Avaliação enviada com sucesso! Obrigado.',
    closeModal: 'Fechar modal de avaliação',
    talkFirst: 'Você poderá avaliar depois de falar com este vendedor, pelo chat ou pelo WhatsApp de um anúncio.',
    title: 'Avaliar Vendedor',
    subtitle: 'Sua avaliação ajuda a construir um ambiente seguro para todos.',
    selectRating: 'Selecione uma avaliação',
    starLabel: (val: number) => `${val} estrela${val > 1 ? 's' : ''}`,
    sending: 'Enviando...',
    sendReview: 'Enviar Avaliação',
    editTitle: 'Sua Avaliação',
    editSubtitle: 'Você já avaliou este vendedor. Pode mudar a nota ou apagar a avaliação.',
    update: 'Atualizar',
    updated: 'Avaliação atualizada.',
    remove: 'Apagar avaliação',
    removeConfirm: 'Toque de novo para apagar',
    removed: 'Avaliação apagada.',
    changeError: 'Não foi possível salvar a mudança. Tente de novo.',
  },
  es: {
    selectStar: 'Selecciona al menos 1 estrella.',
    entrar: 'Ingresar para valorar',
    mustBeLoggedIn: 'Debes iniciar sesión para valorar.',
    alreadyReviewed: 'Ya valoraste a este vendedor.',
    cannotReviewSelf: 'No puedes valorarte a ti mismo.',
    genericError: 'Error al enviar la valoración',
    reviewSent: '¡Valoración enviada con éxito! Gracias.',
    closeModal: 'Cerrar modal de valoración',
    talkFirst: 'Podrás valorar después de hablar con este vendedor, por el chat o por el WhatsApp de un anuncio.',
    title: 'Valorar Vendedor',
    subtitle: 'Tu valoración ayuda a construir un ambiente seguro para todos.',
    selectRating: 'Selecciona una valoración',
    starLabel: (val: number) => `${val} estrella${val > 1 ? 's' : ''}`,
    sending: 'Enviando...',
    sendReview: 'Enviar Valoración',
    editTitle: 'Tu Valoración',
    editSubtitle: 'Ya valoraste a este vendedor. Puedes cambiar la nota o eliminar la valoración.',
    update: 'Actualizar',
    updated: 'Valoración actualizada.',
    remove: 'Eliminar valoración',
    removeConfirm: 'Toca de nuevo para eliminar',
    removed: 'Valoración eliminada.',
    changeError: 'No fue posible guardar el cambio. Inténtalo de nuevo.',
  },
};

export default function ReviewModal({ sellerId, onClose }: { sellerId: string; onClose: () => void }) {
  const { lang } = useLang();
  const tr = TRANSLATIONS[lang];
  const [selectedRating, setSelectedRating] = useState(0);
  // Visitante fica sabendo ao abrir, e não depois de preencher.
  const [visitante, setVisitante] = useState(false);
  // Avaliação que a pessoa já fez deste vendedor: a janela abre preenchida, para mudar ou apagar.
  const [minha, setMinha] = useState<{ id: string; rating: number } | null>(null);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const carregarMinha = useCallback(async () => {
    const sb = getSupabase();
    const { data: { session } } = await sb.auth.getSession();
    setVisitante(!session);
    if (!session) return;
    const { data } = await sb.from('seller_reviews').select('id, rating').eq('seller_id', sellerId).eq('reviewer_id', session.user.id).maybeSingle();
    if (!data) return;
    setMinha(data);
    setSelectedRating(atual => atual || data.rating);
  }, [sellerId]);
  useEffect(() => { carregarMinha().catch(() => {}); }, [carregarMinha]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const isSubmitting = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useVoltarFecha(true, onClose, loading);

  // Focus trap
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Relido a cada Tab: o botão de apagar aparece depois que a avaliação carrega.
    const pontas = () => {
      const focusable = el.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      return [focusable[0], focusable[focusable.length - 1]];
    };

    pontas()[0]?.focus();

    const trap = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const [first, last] = pontas();
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last?.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };

    document.addEventListener('keydown', trap);
    return () => document.removeEventListener('keydown', trap);
  }, [onClose]);

  const concluir = (texto: string) => {
    showToast(texto, 'success');
    onClose();
    depoisDeFechar(() => router.refresh());
  };

  const apagar = async () => {
    if (!minha || isSubmitting.current) return;
    if (!confirmarApagar) { setConfirmarApagar(true); return; }
    isSubmitting.current = true;
    setLoading(true);
    setErrorMsg('');
    try {
      const { data, error } = await getSupabase().from('seller_reviews').delete().eq('id', minha.id).select('id');
      if (error && semConexao(error)) throw error;
      if (error || !data?.length) throw new Error(tr.changeError);
      concluir(tr.removed);
    } catch (e: unknown) {
      setErrorMsg(semConexao(e) ? TEXTO_SEM_CONEXAO[lang] : tr.changeError);
    } finally {
      setLoading(false);
      isSubmitting.current = false;
    }
  };

  const submitReview = async () => {
    if (isSubmitting.current) return;
    if (selectedRating === 0) {
      showToast(tr.selectStar, 'warning');
      return;
    }

    isSubmitting.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const sb = getSupabase();
      const { data: { user }, error: authError } = await sb.auth.getUser();
      if (authError && semConexao(authError)) throw authError;
      if (authError || !user) throw new Error(tr.mustBeLoggedIn);

      if (minha) {
        // Sem permissão o banco não dá erro, só não altera nada: por isso confere a linha devolvida.
        const { data, error } = await sb.from('seller_reviews').update({ rating: selectedRating }).eq('id', minha.id).select('id');
        if (error && semConexao(error)) throw error;
        if (error || !data?.length) throw new Error(tr.changeError);
        concluir(tr.updated);
        return;
      }

      const { error } = await sb.from('seller_reviews').insert({
        seller_id: sellerId,
        reviewer_id: user.id,
        rating: selectedRating,
      });

      if (error) {
        if (error.message.includes('duplicate')) await carregarMinha().catch(() => {});
        // 23505 = unique_violation (par seller_id/reviewer_id repetido).
        // seller_reviews_nao_autoavaliar = CHECK que impede autoavaliação.
        // Ambos em supabase/migrations/20260823090000_guard_seller_reviews.sql
        if (error.message.includes('duplicate')) throw new Error(tr.alreadyReviewed);
        if (error.message.includes('seller_reviews_nao_autoavaliar')) throw new Error(tr.cannotReviewSelf);
        // Regra do banco: só avalia quem conversou ou abriu o WhatsApp do vendedor.
        if (error.code === '42501') throw new Error(tr.talkFirst);
        throw error;
      }

      concluir(tr.reviewSent);
    } catch (e: unknown) {
      const msg = semConexao(e) ? TEXTO_SEM_CONEXAO[lang] : e instanceof Error ? e.message : tr.genericError;
      setErrorMsg(msg);
    } finally {
      setLoading(false);
      isSubmitting.current = false;
    }
  };

  // A página de vendedor envolve o conteúdo num wrapper com marginTop:-40px;position:relative;
  // zIndex:10 — isso cria um stacking context próprio, e um position:fixed renderizado de DENTRO dele
  // tem seu z-index:9999 comparado só contra esse contexto (nível 10), não contra o documento inteiro.
  // No mobile, o .ads-sidebar-fab (z-index:400, fora desse wrapper) desenhava por cima do modal
  // inteiro. Mesmo padrão já usado em AdGallery.tsx: portal pra document.body escapa desse aninhamento
  // por completo.
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      style={{ display: 'flex', position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 9999, alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-modal-title"
        style={{ background: '#fff', width: '90%', maxWidth: '450px', borderRadius: '1rem', padding: '2rem', position: 'relative' }}
      >
        <button
          onClick={onClose}
          aria-label={tr.closeModal}
          style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--clr-text-light)' }}
        >
          &times;
        </button>
        <h3 id="review-modal-title" style={{ marginTop: 0, color: 'var(--clr-text)', fontSize: '1.5rem' }}>{minha ? tr.editTitle : tr.title}</h3>
        <p style={{ color: '#64748b', fontSize: '0.95rem', marginBottom: '1.5rem' }}>{visitante ? tr.mustBeLoggedIn : minha ? tr.editSubtitle : tr.subtitle}</p>

        {visitante ? (
          <Link href={`/login?redirectTo=${encodeURIComponent(window.location.pathname)}`} className="btn btn--primary" style={{ width: '100%', justifyContent: 'center' }}>{tr.entrar}</Link>
        ) : <>

        <div role="radiogroup" aria-label={tr.selectRating} style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginBottom: '1.5rem' }}>
          {[1, 2, 3, 4, 5].map((val) => (
            <button
              key={val}
              role="radio"
              aria-checked={val === selectedRating}
              aria-label={tr.starLabel(val)}
              onClick={() => setSelectedRating(val)}
              style={{
                fontSize: '2.5rem',
                cursor: 'pointer',
                transition: 'color 0.2s',
                color: val <= selectedRating ? '#f59e0b' : '#e2e8f0',
                background: 'none',
                border: 'none',
                padding: '0.25rem',
                lineHeight: 1
              }}
            >
              ★
            </button>
          ))}
        </div>

        {errorMsg && (
          <div style={{ marginBottom: '1rem', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem', background: '#fef2f2', color: '#991b1b' }}>
            {errorMsg}
          </div>
        )}

        <button
          onClick={submitReview}
          disabled={loading}
          style={{ width: '100%', background: '#15803d', border: 'none', color: 'white', fontSize: '1.1rem', fontWeight: 800, padding: '1rem', borderRadius: '.75rem', cursor: loading ? 'not-allowed' : 'pointer', boxShadow: '0 8px 20px rgba(22,163,74,0.4)', opacity: loading ? 0.7 : 1 }}
        >
          {loading ? tr.sending : minha ? tr.update : tr.sendReview}
        </button>
        {minha && (
          <button type="button" onClick={apagar} disabled={loading} style={{ width: '100%', minHeight: 44, marginTop: '0.5rem', background: 'none', border: 'none', color: '#b91c1c', fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}>
            {confirmarApagar ? tr.removeConfirm : tr.remove}
          </button>
        )}
        </>}
      </div>
    </div>,
    document.body
  );
}
