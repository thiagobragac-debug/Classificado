'use client';

import { useVoltarFecha } from '@/lib/telas/voltar-fecha';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
// AppImage (não next/image direto): todo uso aqui é de foto de anúncio, do
// Storage do Supabase — trocar aqui e nos outros 9 arquivos que usam foto do
// Supabase é o que deixa o Image Transformations do Supabase pronto pra
// ativar no futuro só com uma env var + upgrade de plano, sem editar nenhum
// desses arquivos de novo (ver componentes/AppImage.tsx pro raciocínio
// completo).
import { AppImage as Image } from '@/components/AppImage';
import { ChevronLeft, ChevronRight, Play, X, Grid } from 'lucide-react';
import { imageUrl, SEM_FOTO } from '@/lib/anuncios/storage';

const FALLBACK_IMG = SEM_FOTO;

// BUG CORRIGIDO (auditoria i18n): textos fixos em português (aria-labels, alt,
// botão "Ver todas as fotos") mesmo com ES selecionado — componente nunca
// recebia o idioma ativo. Mesmo padrão local usado em outros componentes de
// anúncio (ex.: ShareButton.tsx).
const TRANSLATIONS = {
  pt: {
    seeAllPhotos: (n: number) => `Ver todas as ${n} fotos`,
    prevAria: 'Imagem anterior',
    nextAria: 'Próxima imagem',
    imageAlt: 'Imagem',
    closeAria: 'Fechar',
    expandAria: 'Ampliar imagem',
    dialogAria: 'Galeria de imagens em tela cheia',
  },
  es: {
    seeAllPhotos: (n: number) => `Ver todas las ${n} fotos`,
    prevAria: 'Imagen anterior',
    nextAria: 'Imagen siguiente',
    imageAlt: 'Imagen',
    closeAria: 'Cerrar',
    expandAria: 'Ampliar imagen',
    dialogAria: 'Galería de imágenes en pantalla completa',
  },
} as const;

interface AdGalleryProps {
  images: string[] | null;
  videoUrl: string | null;
  title: string;
  lang?: 'pt' | 'es';
}

export function AdGallery({ images, videoUrl, title, lang = 'pt' }: AdGalleryProps) {
  const tt = TRANSLATIONS[lang];
  const [currentIdx, setCurrentIdx] = useState(0);
  const [showLightbox, setShowLightbox] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const media: { type: 'video' | 'image'; url: string }[] = [];
  if (videoUrl) media.push({ type: 'video', url: videoUrl });
  (images || []).forEach(img => media.push({ type: 'image', url: imageUrl(img, SEM_FOTO) }));
  if (media.length === 0) media.push({ type: 'image', url: FALLBACK_IMG });

  const totalMedia = media.length;

  const handlePrev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setCurrentIdx((prev) => (prev - 1 + totalMedia) % totalMedia);
  };

  const handleNext = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setCurrentIdx((prev) => (prev + 1) % totalMedia);
  };

  const openLightbox = (idx: number) => {
    // Guarda o elemento com foco no momento da abertura (miniatura clicada
    // ou ativada via teclado) pra devolver o foco a ele no fechamento.
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setCurrentIdx(idx);
    setShowLightbox(true);
    document.body.style.overflow = 'hidden';
  };

  const closeLightbox = () => {
    setShowLightbox(false);
    document.body.style.overflow = 'auto';
    previouslyFocusedRef.current?.focus();
  };

  useVoltarFecha(showLightbox, closeLightbox);

  // Move o foco pro botão de fechar assim que o lightbox abre — sem isso o
  // foco ficava "perdido" (continuava na miniatura, agora coberta pelo
  // overlay), quebrando a semântica de diálogo modal.
  useEffect(() => {
    if (showLightbox) closeBtnRef.current?.focus();
  }, [showLightbox]);

  // Ativa a mesma ação de clique via teclado (Enter/Espaço) — usado pelas
  // miniaturas, que são divs (não <button>) por causa do layout do grid.
  const handleActivateKey = (e: React.KeyboardEvent, action: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  };

  // BUG CORRIGIDO (teste completo do site, 2026-08-24): sem handler de
  // Escape, o teclado não fechava o lightbox — a única saída era o botão X,
  // que por sua vez ficava geometricamente inalcançável (ver comentário no
  // JSX do lightbox abaixo).
  useEffect(() => {
    if (!showLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLightbox();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLightbox]);

  return (
    <>
      <div className="gallery-main-wrapper" style={{ position: 'relative' }}>
        {/* DESKTOP GRID — só renderiza quando há imagens suficientes pra
            preencher as 4 células secundárias (grid fixo 3 colunas x 2
            linhas). Com menos que isso (3 ou 4 mídias no total), o grid
            deixava células vazias (buracos) porque só existiam divs pros
            itens de fato presentes; nesse caso cai no carrossel abaixo
            (mesma correção sugerida na auditoria: proporcional ao total
            real OU carrossel também no desktop — optamos pelo carrossel,
            que já existe e funciona pra 1-2 mídias). */}
        {totalMedia >= 5 && (
          <div className="gallery-airbnb-grid">
            {/* Imagem Principal */}
            <div
              style={{ gridRow: 'span 2', position: 'relative', cursor: 'pointer', overflow: 'hidden' }}
              onClick={() => openLightbox(0)}
              onKeyDown={(e) => handleActivateKey(e, () => openLightbox(0))}
              tabIndex={0}
              role="button"
              aria-label={tt.expandAria}
              className="gallery-grid-item"
            >
              {media[0].type === 'video' ? (
                <div style={{width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', backgroundColor:'#1e293b'}}>
                  <Play className="w-16 h-16 text-white opacity-80" />
                </div>
              ) : (
                // BUG CORRIGIDO (achado ao vivo: consumo de Image Optimization do
                // Vercel bateu no limite do plano, deixando o site fora do ar —
                // fill sem `sizes` faz o navegador pedir a maior variante
                // disponível "por segurança", multiplicando transformações sem
                // necessidade. `sizes` aqui reflete a largura real: até 991px o
                // grid vira 1 coluna (globals.css, .product-grid) e a galeria
                // ocupa 100vw; de 992 a 1280px ela é ~50% da coluna esquerda
                // (~61,5% do container) enquanto o container ainda escala com o
                // viewport; acima de 1280px o container trava no max-width e a
                // largura vira fixa em px.
                <Image src={media[0].url} alt={title} fill sizes="(max-width: 991px) 100vw, (max-width: 1280px) 30vw, 384px" style={{ objectFit: 'cover' }} priority />
              )}
            </div>

            {/* Imagens secundárias */}
            {media.slice(1, 5).map((item, idx) => (
              <div
                key={idx}
                style={{ position: 'relative', cursor: 'pointer', overflow: 'hidden', backgroundColor: '#1e293b' }}
                onClick={() => openLightbox(idx + 1)}
                onKeyDown={(e) => handleActivateKey(e, () => openLightbox(idx + 1))}
                tabIndex={0}
                role="button"
                aria-label={tt.expandAria}
                className="gallery-grid-item"
              >
                {item.type === 'video' ? (
                   <div style={{width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', color:'white'}}>
                     <Play className="w-8 h-8 opacity-80" />
                   </div>
                ) : (
                  // Mesma correção de `sizes` da imagem principal acima —
                  // cada miniatura secundária ocupa ~1/4 da coluna esquerda
                  // (1fr de 4fr no grid .gallery-airbnb-grid).
                  <Image miniatura src={item.url} alt={`${title} ${idx + 1}`} fill sizes="(max-width: 768px) 50vw, (max-width: 1280px) 15vw, 192px" style={{ objectFit: 'cover' }} />
                )}
              </div>
            ))}

            {/* Botão Ver todas */}
            {totalMedia > 5 && (
              <button 
                onClick={() => openLightbox(0)}
                className="btn btn--outline"
                style={{ position: 'absolute', bottom: '1rem', right: '1rem', background: 'white', zIndex: 10, display: 'flex', gap: '0.5rem', alignItems: 'center' }}
              >
                <Grid className="w-4 h-4"/> {tt.seeAllPhotos(totalMedia)}
              </button>
            )}
          </div>
        )}

        {/* MOBILE CAROUSEL — mesmo limiar (>=5) do grid desktop acima: só vira
            "carrossel exclusivo de mobile" quando o grid é exibido; com menos
            mídias, esta div é a única visualização (mobile e desktop). */}
        <div
          className={totalMedia >= 5 ? "gallery-mobile-carousel" : ""}
          style={{
            position: 'relative',
            width: '100%',
            backgroundColor: '#1e293b',
            borderRadius: '1rem',
            overflow: 'hidden',
            border: '1px solid var(--clr-border)',
            // BUG CORRIGIDO (achado ao vivo pelo usuário, 2 rodadas seguidas):
            // primeiro um `minHeight:400px` fixo sobrava como faixa preta
            // acima/abaixo da foto no mobile; removido isso, sobrou faixa
            // preta nas LATERAIS no desktop — `width:100%` + `height:auto` +
            // `maxHeight:500px` juntos (no <Image> abaixo) forçavam uma caixa
            // cuja proporção (ex.: 938x500 numa coluna larga) não batia com a
            // foto real (~4:3), e object-fit:contain letterboxava o que
            // sobrava. Causa raiz de fundo: a caixa nunca tinha uma proporção
            // PRÓPRIA, só herdava altura do conteúdo (que varia com a
            // largura da coluna) — sempre ia haver alguma combinação de
            // largura/altura de coluna que não batesse com alguma foto.
            // Fix definitivo: aspect-ratio fixo aqui + <Image fill
            // objectFit:cover> abaixo (mesmo padrão já usado nos thumbnails
            // do grid desktop, linhas acima) — a caixa nunca mais depende do
            // formato da foto, nunca sobra vazio. Full view sem corte
            // nenhum continua disponível no lightbox (clique na foto).
            aspectRatio: '4 / 3',
            cursor: 'pointer'
          }}
          onClick={() => openLightbox(currentIdx)}
        >
          {/* Botão próprio para ampliar (o clique sobe para a caixa). Com a caixa
              inteira como botão, Enter em "próxima foto" abria a ampliação. */}
          {media[currentIdx].type !== 'video' && (
            <button
              type="button"
              aria-label={tt.expandAria}
              style={{ position: 'absolute', inset: 0, zIndex: 5, background: 'none', border: 'none', cursor: 'pointer' }}
            />
          )}
          {totalMedia > 1 && (
            <>
              <button 
                className="gallery-nav-btn prev visible" 
                onClick={handlePrev} 
                aria-label={tt.prevAria}
                style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)', zIndex: 10, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 48, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}
              >
                <ChevronLeft className="w-6 h-6 text-slate-800" />
              </button>
              <button 
                className="gallery-nav-btn next visible" 
                onClick={handleNext} 
                aria-label={tt.nextAria}
                style={{ position: 'absolute', right: '1rem', top: '50%', transform: 'translateY(-50%)', zIndex: 10, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 48, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}
              >
                <ChevronRight className="w-6 h-6 text-slate-800" />
              </button>
            </>
          )}

          {media[currentIdx].type === 'video' ? (
            <video
              src={media[currentIdx].url}
              controls
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            // BUG CORRIGIDO (achado ao vivo: consumo de Image Optimization do
            // Vercel bateu no limite do plano) — este é o caminho usado por
            // TODOS os anúncios hoje (nenhum tem 5+ fotos ainda, então o grid
            // desktop acima nunca renderiza de verdade em produção); é a
            // caixa de proporção fixa 4:3 da galeria (globals.css/AdGallery),
            // ocupando a coluna esquerda do product-grid — mesmo raciocínio
            // de breakpoints da imagem principal do grid acima, só que a
            // 100% da coluna (não 50%).
            <Image
              src={media[currentIdx].url}
              alt={`${title} - ${tt.imageAlt} ${currentIdx + 1}`}
              fill
              sizes="(max-width: 991px) 100vw, (max-width: 1280px) 60vw, 768px"
              style={{ objectFit: 'cover' }}
              priority
            />
          )}
        </div>
      </div>

      {/* LIGHTBOX — renderizado via portal em document.body: .ad-main-content
          (globals.css) tem position:relative + z-index:10, o que cria um
          stacking context próprio. Um position:fixed daqui de dentro tem seu
          z-index comparado DENTRO desse contexto (nível 10), não contra o
          documento inteiro — por isso o header do site (z-index:1000, fora
          desse contexto) sempre desenhava por cima, e o botão de fechar
          ficava geometricamente inalcançável por clique. O portal escapa
          desse aninhamento por completo. */}
      {showLightbox && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tt.dialogAria}
          onClick={closeLightbox}
          style={{
            position: 'fixed',
            top: 0, left: 0, width: '100vw', height: '100vh',
            backgroundColor: 'rgba(0,0,0,0.95)',
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
          <button
            ref={closeBtnRef}
            onClick={closeLightbox}
            aria-label={tt.closeAria}
            style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', background: 'transparent', border: 'none', color: 'white', cursor: 'pointer', zIndex: 10000 }}
          >
            <X className="w-8 h-8" />
          </button>

          <div onClick={(e) => e.stopPropagation()} style={{ position: 'relative', width: '100%', maxWidth: '1200px', height: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {totalMedia > 1 && (
              <>
                <button onClick={(e) => { e.stopPropagation(); handlePrev(); }} style={{ position: 'absolute', left: '2rem', background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: '50%', width: 60, height: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', cursor: 'pointer', zIndex: 10 }}>
                  <ChevronLeft className="w-10 h-10" />
                </button>
                <button onClick={(e) => { e.stopPropagation(); handleNext(); }} style={{ position: 'absolute', right: '2rem', background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: '50%', width: 60, height: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', cursor: 'pointer', zIndex: 10 }}>
                  <ChevronRight className="w-10 h-10" />
                </button>
              </>
            )}

            {media[currentIdx].type === 'video' ? (
              <video src={media[currentIdx].url} controls style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            ) : (
              // BUG CORRIGIDO (auditoria de SEO): <img> cru — diferente do
              // resto desta galeria (linhas acima já usam next/image), sem
              // motivo aqui: mesma origem (Supabase storage, já na allowlist
              // de next.config.ts). alt="" é intencional (mesma foto já tem
              // alt descritivo na miniatura/grade que abriu este zoom).
              <Image src={media[currentIdx].url} alt="" fill style={{ objectFit: 'contain' }} sizes="100vw" />
            )}
          </div>
          
          <div style={{ color: 'white', marginTop: '1rem', fontSize: '1.1rem' }}>
            {currentIdx + 1} / {totalMedia}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
