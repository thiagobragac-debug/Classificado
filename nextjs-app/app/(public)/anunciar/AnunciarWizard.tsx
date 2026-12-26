'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useForm, FormProvider } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { m, LazyMotion, domAnimation, AnimatePresence } from 'framer-motion'
import dynamic from 'next/dynamic'

import { createAd, updateAd, deleteAdImages, deleteAdVideo } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { useLang } from '@/lib/lang-context'
import styles from './page.module.css'
import { createAnuncioSchema, AnuncioFormValues, InsertAdDTO } from './_components/schema'
import { StepData } from './_components/StepData'

// Lazy load steps that are not immediately visible
const StepLocation = dynamic(() => import('./_components/StepLocation').then(m => m.StepLocation), {
  loading: () => (
    <div className={styles.skeletonContainer}>
      <div className={styles.skeletonHeader} />
      <div className={styles.skeletonGrid}>
        <div className={styles.skeletonField} />
        <div className={styles.skeletonField} />
        <div className={styles.skeletonField} />
      </div>
    </div>
  )
})

const StepPhotos = dynamic(() => import('./_components/StepPhotos').then(m => m.StepPhotos), {
  loading: () => (
    <div className={styles.skeletonContainer}>
      <div className={styles.skeletonHeader} />
      <div className={styles.skeletonField} style={{ height: '150px' }} />
    </div>
  )
})

interface AnunciarWizardProps {
  initialData: any | null; // Ad data if editing or existing draft
  userProfile: any | null; // User profile for default location
  isEditMode: boolean;
}

// Strings exclusivas deste wizard (sem equivalente no dicionário global
// I18N) — padrão local de TRANSLATIONS, igual components/ads/AdsSidebar.tsx.
// "Início" usa o dicionário global (t('nav_home')) por ser texto genuinamente
// compartilhado entre várias áreas do site.
const TRANSLATIONS = {
  pt: {
    breadcrumbCreate: 'Novo Anúncio',
    titleEdit: 'Editar Anúncio',
    titleCreate: 'Criar Anúncio',
    subtitle: 'Preencha os dados abaixo e apresente seu anúncio a compradores do agronegócio.',
    progressAria: 'Progresso do formulário',
    step1: 'Dados do Anúncio',
    step2: 'Localização',
    step3: 'Fotos',
    savingDraft: 'Salvando rascunho...',
    draftSaved: 'Rascunho salvo',
    saveError: 'Não foi possível salvar agora. Suas informações continuam preenchidas — tente novamente em instantes.',
    draftRestored: 'Rascunho recuperado. Você pode continuar de onde parou.',
    draftPermError: 'Erro de permissão no rascunho. Reiniciando novo.',
    almostThere: 'Quase lá! Faça login ou cadastre-se para publicar seu anúncio.',
    submitSuccess: 'Anúncio enviado com sucesso!',
    submitError: 'Erro ao publicar o anúncio. Tente novamente.',
  },
  es: {
    breadcrumbCreate: 'Nuevo Anuncio',
    titleEdit: 'Editar Anuncio',
    titleCreate: 'Crear Anuncio',
    subtitle: 'Completa los datos a continuación y muestra tu anuncio a compradores del agronegocio.',
    progressAria: 'Progreso del formulario',
    step1: 'Datos del Anuncio',
    step2: 'Ubicación',
    step3: 'Fotos',
    savingDraft: 'Guardando borrador...',
    draftSaved: 'Borrador guardado',
    saveError: 'No se pudo guardar ahora. Tu información sigue completa — inténtalo de nuevo en unos instantes.',
    draftRestored: 'Borrador recuperado. Puedes continuar donde lo dejaste.',
    draftPermError: 'Error de permiso en el borrador. Reiniciando uno nuevo.',
    almostThere: '¡Ya casi! Inicia sesión o regístrate para publicar tu anuncio.',
    submitSuccess: '¡Anuncio publicado con éxito!',
    submitError: 'Error al publicar el anuncio. Inténtalo de nuevo.',
  },
} as const

export function AnunciarWizard({ initialData, userProfile, isEditMode }: AnunciarWizardProps) {
  const router = useRouter()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]

  const [currentStep, setCurrentStep] = useState(1)
  const [direction, setDirection] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [saveStatus, setSaveStatus] = useState<string>('idle')
  // Ref, e não estado: dois salvamentos próximos liam o valor antigo (null) e
  // cada um criava um rascunho.
  const draftIdRef = useRef<string | null>(initialData?.id || null)
  // Uma gravação por vez, em fila: publicar espera o rascunho que está no ar,
  // senão ele terminava depois e devolvia o anúncio a 'draft' (ou duplicava).
  const filaRef = useRef<Promise<unknown>>(Promise.resolve())
  const enviadoRef = useRef(false)
  const restauradoRef = useRef(false)
  const draftTimer = useRef<NodeJS.Timeout | null>(null)
  // Liga no início do envio final: o salvamento automático de rascunho não
  // pode mais rodar (ver onSubmit).
  const submittingRef = useRef(false)

  // BUG CORRIGIDO (achado em auditoria de imagens): guarda o que está DE FATO
  // persistido no banco agora — atualizado depois de cada save bem-sucedido
  // (autosave de rascunho OU submit final), não só uma vez no mount. Sem
  // isso, uma foto removida durante o autosave (ex.: usuário edita um
  // rascunho ao longo de vários dias, tira uma foto no meio do caminho)
  // nunca tinha seu objeto limpo do Storage — só o diff no submit final
  // cobria o caso mais raro de editar um anúncio já publicado de uma vez só.
  const persistedImagesRef = useRef<string[]>(initialData?.images || [])
  const persistedVideoRef = useRef<string | null>(initialData?.video_url || null)

  // Roda DEPOIS de qualquer createAd/updateAd ter sucesso — nunca apaga um
  // arquivo que ainda está referenciado se o save tiver falhado antes de
  // chegar aqui. Best-effort: uma falha ao limpar não deveria quebrar o
  // fluxo de salvar o anúncio em si.
  const cleanupRemovedMedia = async (newImages: string[], newVideo: string | null) => {
    const removedImages = persistedImagesRef.current.filter(url => !newImages.includes(url))
    if (removedImages.length > 0) {
      try { await deleteAdImages(removedImages) } catch { /* best-effort */ }
    }
    if (persistedVideoRef.current && persistedVideoRef.current !== newVideo) {
      try { await deleteAdVideo(persistedVideoRef.current) } catch { /* best-effort */ }
    }
    persistedImagesRef.current = newImages
    persistedVideoRef.current = newVideo
  }

  const anuncioSchema = useMemo(() => createAnuncioSchema(lang), [lang])

  const methods = useForm<AnuncioFormValues>({
    resolver: zodResolver(anuncioSchema),
    defaultValues: {
      titulo: initialData?.title_pt || '',
      categoria: initialData?.category_id || '',
      subcategoria: initialData?.subcategory_id || '',
      finalidade: initialData?.purpose || '',
      descricao: initialData?.description || '', // já sanitizada em anunciar/page.tsx
      moeda: initialData?.currency || 'BRL',
      preco: initialData?.price ? initialData.price.toString() : '',
      aNegociar: initialData?.negotiable || false,
      unidadePreco: initialData?.price_unit_pt || '',
      condicao: initialData?.condition || '',
      pais: initialData?.country || userProfile?.country || 'Brasil',
      estado: initialData?.state || userProfile?.state || '',
      cidade: initialData?.city || userProfile?.city || '',
      // lat/lng precisam voltar pro formulário ao editar/retomar: sem isso
      // toda edição gravava lat/lng nulos e o anúncio saía da busca por raio.
      lat: typeof initialData?.lat === 'number' ? initialData.lat : null,
      lng: typeof initialData?.lng === 'number' ? initialData.lng : null,
      fotos: initialData?.images || [],
      video: initialData?.video_url || '',
    }
  })

  const { handleSubmit, watch, getValues, reset, formState: { isDirty } } = methods

  useEffect(() => {
    // Progressive Profiling: check for local draft if no initialData
    // O que a pessoa acabou de escrever sem login vem antes do rascunho antigo da conta.
    // Uma vez só: repetir (troca de idioma, por exemplo) desfaria o que já foi digitado.
    if (isEditMode || restauradoRef.current) return;
    let cancelado = false;
    const restaurar = async () => {
      const localDraft = localStorage.getItem('tc_draft_ad');
      if (localDraft) {
        // Só quem tem rascunho local baixa o sanitizador. Se o download falhar
        // (rede), o rascunho fica guardado para a próxima visita.
        let sanitizeHtml: typeof import('@/lib/sanitize').sanitizeHtml;
        try {
          ({ sanitizeHtml } = await import('@/lib/sanitize'));
        } catch (e) {
          console.error('Falha ao carregar o sanitizador do rascunho', e);
          return;
        }
        if (cancelado) return;
        restauradoRef.current = true;
        try {
          const stored = JSON.parse(localDraft);
          // Verificar expiração: rascunho dura no máximo 24h em dispositivos compartilhados
          if (stored.expires && stored.expires < Date.now()) {
            localStorage.removeItem('tc_draft_ad');
            return;
          }
          const parsed = stored.data || stored; // compatibilidade com formato antigo
          // Restore form values
          reset({
            titulo: parsed.title_pt || '',
            categoria: parsed.category_id || '',
            subcategoria: parsed.subcategory_id || '',
            finalidade: parsed.purpose || '',
            descricao: sanitizeHtml(parsed.description) || '',
            moeda: parsed.currency || 'BRL',
            preco: parsed.price ? parsed.price.toString() : '',
            aNegociar: parsed.negotiable || false,
            unidadePreco: parsed.price_unit_pt || '',
            condicao: parsed.condition || '',
            pais: parsed.country || userProfile?.country || 'Brasil',
            estado: parsed.state || userProfile?.state || '',
            cidade: parsed.city || userProfile?.city || '',
            lat: typeof parsed.lat === 'number' ? parsed.lat : null,
            lng: typeof parsed.lng === 'number' ? parsed.lng : null,
            fotos: parsed.images || [],
            video: parsed.video_url || '',
          });
          // É um anúncio novo: não gravar por cima do rascunho antigo da conta.
          // O rascunho local só é apagado depois de salvo na conta.
          draftIdRef.current = null
          persistedImagesRef.current = []
          persistedVideoRef.current = null
          showToast(tr.draftRestored, 'info');
        } catch(e) {
          // Draft corrompido — limpar
          localStorage.removeItem('tc_draft_ad');
          console.error('Error parsing local draft', e);
        }
      }
    };
    void restaurar();
    return () => { cancelado = true; };
  }, [initialData, isEditMode, reset, userProfile, tr]);

  // Prevent accidental tab closing when saving or submitting
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Ao editar um anúncio publicado não há rascunho automático: sair perde tudo.
      const semSalvar = isDirty && saveStatus !== 'saved'
      if (!enviadoRef.current && (isSubmitting || saveStatus === 'saving' || semSalvar)) {
        e.preventDefault()
        e.returnValue = '' // Required for legacy browsers
        return ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isSubmitting, saveStatus, isDirty])

  // Watch for form changes to trigger debounced auto-save
  useEffect(() => {
    if (isEditMode && initialData?.status !== 'draft') return; // Don't auto-save active ads as draft

    const subscription = watch((value, { name, type }) => {
      if (draftTimer.current) clearTimeout(draftTimer.current)
      
      setSaveStatus('saving')
      
      draftTimer.current = setTimeout(async () => {
        if (submittingRef.current) return
        try {
          const values = getValues()
          // Only save if basic info is present to avoid junk records
          if (values.titulo.length > 3 && values.categoria) {
            const payload = preparePayload(values, 'draft')
            
            const { getSupabase } = await import('@/lib/supabase');
            const { data: { session } } = await getSupabase().auth.getSession();

            if (!session) {
              // Progressive profiling: salvar com expiração de 24h
              const draftWithExpiry = {
                data: payload,
                expires: Date.now() + 24 * 60 * 60 * 1000, // 24 horas
              };
              localStorage.setItem('tc_draft_ad', JSON.stringify(draftWithExpiry));
              setSaveStatus('saved');
              return;
            }

            const gravacao = filaRef.current.then(async () => {
              // O envio final pode ter começado enquanto esta esperava a vez.
              if (submittingRef.current) return
              if (draftIdRef.current) {
                await updateAd(draftIdRef.current, payload)
              } else {
                draftIdRef.current = (await createAd(payload)).id
              }
              await cleanupRemovedMedia(payload.images, payload.video_url ?? null)
              localStorage.removeItem('tc_draft_ad')
            })
            filaRef.current = gravacao.catch(() => {})
            await gravacao
            setSaveStatus('saved')
          } else {
            setSaveStatus('idle')
          }
        } catch (e: any) {
          // GAP CORRIGIDO (achado de usabilidade #3): a mensagem crua do
          // Supabase/Postgrest (às vezes em inglês, sem nenhuma ação
          // sugerida) era guardada em `saveStatus` e renderizada direto pro
          // usuário. Ela só vai pro console agora; a UI mostra uma mensagem
          // traduzida e genérica (tr.saveError), com o status sinalizado
          // apenas como 'error'.
          console.error("Erro ao salvar rascunho em background", e)
          setSaveStatus('error')

          // Prevenção contra spoofing/falha RLS: se não tem permissão para alterar este draft, limpa o ID
          if (e.code === '403' || e.message?.includes('RLS') || e.code === '42501') {
            draftIdRef.current = null
            showToast(tr.draftPermError, 'error')
          }
        }
      }, 1500)
    })
    return () => {
      subscription.unsubscribe()
      if (draftTimer.current) clearTimeout(draftTimer.current)
    }
  }, [watch, isEditMode, initialData, getValues, tr])


  const preparePayload = (data: AnuncioFormValues, status: InsertAdDTO['status']): InsertAdDTO => {
    const finalCategoryId = data.categoria;
    const finalSubcategoryId = data.subcategoria;

    let parsedPrice = null;
    if (data.preco) {
      let clean = String(data.preco).replace(/[^\d.,]/g, '').replace(',', '.');
      const num = parseFloat(clean);
      if (!isNaN(num)) parsedPrice = num;
    }

    return {
      title_pt: data.titulo,
      description: data.descricao,
      category_id: finalCategoryId,
      // BUG CORRIGIDO (revisão de código): subcategoria é opcional em várias
      // categorias — o form guarda '' quando nada foi escolhido, mas
      // subcategory_id é FK em `subcategories.id`; '' não é um UUID válido e
      // o insert falhava (23503) sempre que o rascunho era salvo/enviado sem
      // subcategoria selecionada.
      subcategory_id: finalSubcategoryId || null,
      purpose: data.finalidade || null,
      price: parsedPrice,
      currency: data.moeda,
      price_unit_pt: data.unidadePreco || null,
      country: data.pais,
      state: data.estado,
      city: data.cidade,
      lat: data.lat ?? null,
      lng: data.lng ?? null,
      negotiable: data.aNegociar,
      condition: data.condicao || null,
      status: status,
      images: data.fotos,
      video_url: data.video || null,
    }
  }

  const onSubmit = async (data: AnuncioFormValues) => {
    setIsSubmitting(true)
    // BUG CORRIGIDO (revisão de 2026-12-24): quem enviava o anúncio menos de
    // 1,5s depois da última alteração (subir foto, trocar a capa) tinha o
    // envio desfeito — o salvamento automático ainda agendado rodava depois e
    // regravava status 'draft' por cima do 'pending'. O anúncio nunca chegava
    // à moderação e aparecia como 'Pendente' no painel.
    submittingRef.current = true
    if (draftTimer.current) clearTimeout(draftTimer.current)

    try {
      const { getSupabase } = await import('@/lib/supabase');
      const { data: { session } } = await getSupabase().auth.getSession();
      
      const payload = preparePayload(data, 'pending') // goes to pending for review

      if (!session) {
        // Progressive Profiling: Require login before final publish
        const draftWithExpiry = {
          data: payload,
          expires: Date.now() + 24 * 60 * 60 * 1000, // 24 horas
        };
        localStorage.setItem('tc_draft_ad', JSON.stringify(draftWithExpiry));
        enviadoRef.current = true
        showToast(tr.almostThere, 'info');
        router.push('/login?redirectTo=/anunciar');
        return;
      }

      await filaRef.current
      if (draftIdRef.current || isEditMode) {
        await updateAd(draftIdRef.current || (initialData?.id), payload)
      } else {
        await createAd(payload)
      }

      // BUG CORRIGIDO (achado em auditoria de imagens): fotos/vídeo
      // removidos ou substituídos nunca eram limpos do Storage — só
      // desapareciam do array `images`/campo `video_url`, ficando órfãos pra
      // sempre. Mesmo helper que o autosave de rascunho já usa (ver
      // cleanupRemovedMedia acima) — compara contra o que estava DE FATO
      // persistido, cobrindo tanto editar um anúncio publicado de uma vez
      // quanto remover algo entre dois autosaves de um mesmo rascunho.
      await cleanupRemovedMedia(payload.images, payload.video_url ?? null)

      localStorage.removeItem('tc_draft_ad')
      enviadoRef.current = true
      showToast(tr.submitSuccess, 'success')
      router.push('/painel?success=1')
    } catch (err: any) {
      // BUG CORRIGIDO (teste de estresse final, 2026-09-02): err.message cru
      // (pode ser um erro do Postgrest/Supabase, ex. violação de RLS ou de
      // constraint) ia direto pra tela — mesma classe de vazamento já
      // fechada em várias rotas de API deste projeto (ver ERRORS em
      // app/api/checkout/route.ts), nunca replicada aqui no submit final do
      // wizard. Loga o detalhe só no console; mostra sempre a mensagem
      // genérica traduzida pro usuário.
      console.error('[AnunciarWizard] Erro ao publicar anúncio:', err.message)
      showToast(tr.submitError, 'error')
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const stepVariants = {
    initial: (direction: number) => ({ opacity: 0, x: direction > 0 ? 20 : -20 }),
    in: { opacity: 1, x: 0 },
    out: (direction: number) => ({ opacity: 0, x: direction > 0 ? -20 : 20 })
  }

  const navigateToStep = (newStep: number) => {
    setDirection(newStep > currentStep ? 1 : -1)
    setCurrentStep(newStep)
  }

  return (
    <>
      <div className="list-hero" style={{ marginTop: 'var(--header-h)' }}>
        <div className="container">
          <div className="list-hero-inner">
            <div>
              <nav aria-label={lang === 'es' ? 'Navegación' : 'Navegação'} className="breadcrumb">
                <Link href="/">{t('nav_home')}</Link>
                <span aria-hidden="true">›</span>
                <span>{tr.breadcrumbCreate}</span>
              </nav>
              <h1 className="list-hero-title">
                {isEditMode ? tr.titleEdit : tr.titleCreate}
              </h1>
              <p className="list-hero-count">
                {tr.subtitle}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="container">
        <div className={styles.anunciarLayout}>
          
          <nav className={styles.stepProgress} aria-label={tr.progressAria}>
            <button
              type="button"
              className={`${styles.stepItem} ${currentStep >= 1 ? styles.active : ''}`}
              onClick={() => currentStep > 1 && navigateToStep(1)}
              disabled={currentStep < 1}
              aria-current={currentStep === 1 ? 'step' : undefined}
            >
              <div className={styles.stepNum}>1</div><span className={styles.stepLabel}>{tr.step1}</span>
            </button>
            <button
              type="button"
              className={`${styles.stepItem} ${currentStep >= 2 ? styles.active : ''}`}
              onClick={() => currentStep > 2 && navigateToStep(2)}
              disabled={currentStep < 2}
              aria-current={currentStep === 2 ? 'step' : undefined}
            >
              <div className={styles.stepNum}>2</div><span className={styles.stepLabel}>{tr.step2}</span>
            </button>
            <button
              type="button"
              className={`${styles.stepItem} ${currentStep >= 3 ? styles.active : ''}`}
              onClick={() => currentStep > 3 && navigateToStep(3)}
              disabled={currentStep < 3}
              aria-current={currentStep === 3 ? 'step' : undefined}
            >
              <div className={styles.stepNum}>3</div><span className={styles.stepLabel}>{tr.step3}</span>
            </button>
          </nav>

          <div className={`${styles.saveStatusContainer} ${saveStatus === 'saving' ? styles.saving : (saveStatus === 'saved' ? styles.saved : (saveStatus !== 'idle' ? styles.error : ''))}`} aria-live="polite">
            {saveStatus === 'saving' && <><span className={styles.spinner}></span> {tr.savingDraft}</>}
            {saveStatus === 'saved' && <>{tr.draftSaved}</>}
            {saveStatus === 'error' && <>{tr.saveError}</>}
          </div>

          <FormProvider {...methods}>
            <form onSubmit={handleSubmit(onSubmit)}>
              <LazyMotion features={domAnimation}>
              <AnimatePresence mode="wait" custom={direction}>
                {currentStep === 1 && (
                  <m.div key="step1" custom={direction} variants={stepVariants} initial="initial" animate="in" exit="out" transition={{ duration: 0.3 }}>
                    <StepData onNext={() => navigateToStep(2)} />
                  </m.div>
                )}
                {currentStep === 2 && (
                  <m.div key="step2" custom={direction} variants={stepVariants} initial="initial" animate="in" exit="out" transition={{ duration: 0.3 }}>
                    <StepLocation onNext={() => navigateToStep(3)} onPrev={() => navigateToStep(1)} />
                  </m.div>
                )}
                {currentStep === 3 && (
                  <m.div key="step3" custom={direction} variants={stepVariants} initial="initial" animate="in" exit="out" transition={{ duration: 0.3 }}>
                    <StepPhotos onPrev={() => navigateToStep(2)} isSubmitting={isSubmitting} />
                  </m.div>
                )}
              </AnimatePresence>
              </LazyMotion>
            </form>
          </FormProvider>
        </div>
      </div>
    </>
  )
}
