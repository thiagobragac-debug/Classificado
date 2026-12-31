'use client'

import { useEnvioDeMidia } from './_components/useEnvioDeMidia'
import { passoNoHistorico, segurarVoltar } from '@/lib/telas/segurar-saida'
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useForm, FormProvider } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { m, LazyMotion, domAnimation, AnimatePresence } from 'framer-motion'
import dynamic from 'next/dynamic'

import { createAd, updateAd, RascunhoDeOutraConta, RascunhoJaEnviado, deleteAdImages, deleteAdVideo } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { useLang } from '@/lib/idioma/lang-context'
import styles from './page.module.css'
import { createAnuncioSchema, AnuncioFormValues, InsertAdDTO } from './_components/schema'
import { StepData } from './_components/StepData'
import { ConviteParaEntrar } from './_components/ConviteParaEntrar'
import { especieDaCategoria, fichaParaFormulario, limparFicha } from '@/lib/anuncios/ficha-animal'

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

interface RascunhoAnuncio {
  id: string;
  status: string;
  title_pt?: string;
  category_id?: string;
  subcategory_id?: string | null;
  purpose?: string | null;
  description?: string;
  currency?: string;
  price?: number | null;
  negotiable?: boolean;
  price_unit_pt?: string | null;
  condition?: string | null;
  country?: string;
  state?: string | null;
  city?: string;
  lat?: number | null;
  lng?: number | null;
  images?: string[];
  video_url?: string | null;
  ficha_animal?: unknown;
}

interface AnunciarWizardProps {
  initialData: RascunhoAnuncio | null; // Ad data if editing or existing draft
  userProfile: { country?: string | null; state?: string | null; city?: string | null } | null; // User profile for default location
  isEditMode: boolean;
  /** O servidor não encontrou sessão ao abrir a página. */
  visitante?: boolean;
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
    otherAccount: 'Este rascunho não é da conta aberta agora. Você pode ter entrado com outra conta em outra aba, ou o rascunho foi apagado. Nada foi enviado.',
    alreadySent: 'Este anúncio já foi enviado em outra aba ou aparelho, e as mudanças feitas aqui não foram salvas. Para alterar, abra Meus Anúncios e toque em Editar.',
    submitError: 'Erro ao publicar o anúncio. Tente novamente.',
    draftLimitError: 'Você já tem muitos rascunhos guardados, então este não está sendo salvo. Exclua os que não usa em Meus Anúncios ou envie este anúncio agora.',
    dailyLimitError: 'Você já criou muitos anúncios hoje. Tente de novo amanhã.',
    pendingLimitError: 'Você já tem muitos anúncios aguardando análise. Espere a revisão deles para enviar outro.',
    photoLimitError: (n: string) => `Seu plano permite até ${n} fotos por anúncio. Remova algumas fotos e envie de novo.`,
    videoPlanError: 'Seu plano não inclui vídeo. Remova o vídeo e envie de novo.',
    draftNotice: (titulo: string) => `Você está continuando um rascunho${titulo ? `: "${titulo}"` : ''}.`,
    startOver: 'Começar um anúncio novo',
    startOverHint: 'O rascunho continua guardado em Meus Anúncios.',
    sessaoFim: 'Sua sessão terminou e nada foi enviado. Entre de novo em outra aba e toque em enviar outra vez: o que você escreveu continua aqui.',
    leaveConfirm: 'Você tem alterações que ainda não foram enviadas. Se sair agora, elas se perdem. Sair mesmo assim?',
    leaveTitle: 'Sair sem salvar?',
    noPhotoConfirm: 'Seu anúncio está sem nenhuma foto. A foto ajuda o comprador a conhecer o que você vende. Enviar sem foto mesmo assim?',
    noPhotoTitle: 'Enviar sem foto?',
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
    submitSuccess: '¡Anuncio enviado con éxito!',
    otherAccount: 'Este borrador no es de la cuenta abierta ahora. Quizás entraste con otra cuenta en otra pestaña, o el borrador fue eliminado. No se envió nada.',
    alreadySent: 'Este anuncio ya se envió en otra pestaña o dispositivo, y los cambios hechos aquí no se guardaron. Para modificarlo, abre Mis Anuncios y toca Editar.',
    submitError: 'Error al publicar el anuncio. Inténtalo de nuevo.',
    draftLimitError: 'Ya tienes muchos borradores guardados, así que este no se está guardando. Elimina los que no uses en Mis Anuncios o envía este anuncio ahora.',
    dailyLimitError: 'Ya creaste muchos anuncios hoy. Intenta de nuevo mañana.',
    pendingLimitError: 'Ya tienes muchos anuncios en revisión. Espera a que se revisen para enviar otro.',
    photoLimitError: (n: string) => `Tu plan permite hasta ${n} fotos por anuncio. Quita algunas fotos y envíalo de nuevo.`,
    videoPlanError: 'Tu plan no incluye video. Quita el video y envíalo de nuevo.',
    draftNotice: (titulo: string) => `Estás continuando un borrador${titulo ? `: "${titulo}"` : ''}.`,
    startOver: 'Empezar un anuncio nuevo',
    startOverHint: 'El borrador sigue guardado en Mis Anuncios.',
    sessaoFim: 'Tu sesión terminó y no se envió nada. Ingresa de nuevo en otra pestaña y toca enviar otra vez: lo que escribiste sigue aquí.',
    leaveConfirm: 'Tienes cambios que todavía no se enviaron. Si sales ahora, se pierden. ¿Salir de todos modos?',
    leaveTitle: '¿Salir sin guardar?',
    noPhotoConfirm: 'Tu anuncio no tiene ninguna foto. La foto ayuda al comprador a conocer lo que vendes. ¿Enviar sin foto de todos modos?',
    noPhotoTitle: '¿Enviar sin foto?',
  },
} as const

export function AnunciarWizard({ initialData, userProfile, isEditMode, visitante = false }: AnunciarWizardProps) {
  const router = useRouter()
  const { t, lang } = useLang()
  const tr = TRANSLATIONS[lang]

  const [currentStep, setCurrentStep] = useState(1)
  const envio = useEnvioDeMidia()
  const [direction, setDirection] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [saveStatus, setSaveStatus] = useState<string>('idle')
  const { confirm } = useConfirm()
  // Rascunho da conta reaberto sozinho: avisa e oferece começar do zero.
  const [avisoRascunho, setAvisoRascunho] = useState(!isEditMode && initialData?.status === 'draft')
  // Ref, e não estado: dois salvamentos próximos liam o valor antigo (null) e
  // cada um criava um rascunho.
  const draftIdRef = useRef<string | null>(initialData?.id || null)
  // Uma gravação por vez, em fila: publicar espera o rascunho que está no ar,
  // senão ele terminava depois e devolvia o anúncio a 'draft' (ou duplicava).
  const filaRef = useRef<Promise<unknown>>(Promise.resolve())
  const enviadoRef = useRef(false)
  const restauradoRef = useRef(false)
  // O texto da tela está guardado neste aparelho (ainda não na conta).
  const noAparelhoRef = useRef(false)
  // De quem é o que está na tela. Continua valendo depois que a sessão acaba: é o que impede
  // o rascunho guardado no aparelho de aparecer para outra pessoa.
  const contaRef = useRef<string | undefined>(undefined)
  const draftTimer = useRef<NodeJS.Timeout | null>(null)
  // Liga no início do envio final: o salvamento automático de rascunho não
  // pode mais rodar (ver onSubmit).
  const submittingRef = useRef(false)
  // Esta tela mostra um rascunho que já foi enviado por outra aba: parar de salvar.
  const jaEnviadoRef = useRef(false)
  const avisouLimiteRef = useRef(false)

  // Guarda o que está DE FATO persistido no banco agora — atualizado depois de cada save bem-sucedido
  // (autosave de rascunho OU submit final), não só uma vez no mount. Sem isso, uma foto removida
  // durante o autosave (ex.: usuário edita um rascunho ao longo de vários dias, tira uma foto no meio
  // do caminho) nunca tinha seu objeto limpo do Storage — só o diff no submit final cobria o caso mais
  // raro de editar um anúncio já publicado de uma vez só.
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
      ficha: fichaParaFormulario(initialData?.ficha_animal, especieDaCategoria(initialData?.category_id)),
    }
  })

  const { handleSubmit, watch, getValues, getFieldState, trigger, reset, formState: { isDirty } } = methods

  const guardarNoAparelho = (data: InsertAdDTO) => {
    localStorage.setItem('tc_draft_ad', JSON.stringify({
      data,
      dono: contaRef.current,
      // Sem o código, quem voltava ganhava um segundo rascunho com os mesmos arquivos de foto.
      rascunho: draftIdRef.current || undefined,
      expires: Date.now() + 24 * 60 * 60 * 1000, // aparelho dividido: no máximo 24 horas
    }))
    noAparelhoRef.current = true
  }

  // Conferido a cada etapa: a pessoa pode ter entrado (ou saído) em outra aba.
  const [semSessao, setSemSessao] = useState(visitante)
  useEffect(() => {
    void import('@/lib/supabase')
      .then(({ getSupabase }) => getSupabase().auth.getSession())
      .then(({ data }) => {
        contaRef.current ??= data.session?.user?.id
        setSemSessao(!data.session)
      })
      .catch(() => {})
  }, [currentStep])
  // Alteração de anúncio já enviado não vira rascunho: ali vale o aviso do envio (sessaoFim).
  const convidarParaEntrar = semSessao && !(isEditMode && initialData?.status !== 'draft')

  const irParaConta = (destino: 'entrar' | 'criar') => {
    // O salvamento automático espera 1,5 s: guarda agora o que está na tela.
    if (draftTimer.current) clearTimeout(draftTimer.current)
    if (isDirty) guardarNoAparelho(preparePayload(getValues(), 'draft'))
    enviadoRef.current = true
    router.push(`/login?${destino === 'criar' ? 'mode=register&' : ''}redirectTo=/anunciar`)
  }

  // Os erros aparecem ao tocar em "Próximo"; corrigido o campo, o aviso some na hora.
  useEffect(() => {
    const inscricao = watch((_, { name }) => {
      if (!name) return
      if (getFieldState(name).invalid) void trigger(name)
      if (name === 'aNegociar' && getFieldState('preco').invalid) void trigger('preco')
    })
    return () => inscricao.unsubscribe()
  }, [watch, getFieldState, trigger])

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
        let sanitizeHtml: typeof import('@/lib/seguranca/sanitize').sanitizeHtml;
        try {
          ({ sanitizeHtml } = await import('@/lib/seguranca/sanitize'));
        } catch (e) {
          console.error('Falha ao carregar o sanitizador do rascunho', e);
          return;
        }
        if (cancelado) return;
        try {
          const stored = JSON.parse(localDraft);
          // Escrito com outra conta neste aparelho: não mostrar a quem entrou agora.
          if (stored.dono) {
            const { getSupabase } = await import('@/lib/supabase');
            const { data: { session } } = await getSupabase().auth.getSession();
            if (cancelado || session?.user?.id !== stored.dono) return;
          }
          // Verificar expiração: rascunho dura no máximo 24h em dispositivos compartilhados
          if (stored.expires && stored.expires < Date.now()) {
            restauradoRef.current = true;
            localStorage.removeItem('tc_draft_ad');
            return;
          }
          const parsed = stored.data || stored; // compatibilidade com formato antigo
          // Já existia na conta: continua o mesmo rascunho, sem criar outro igual.
          let naConta: { status: string; images: string[] | null; video_url: string | null } | null = null;
          if (stored.rascunho && stored.dono) {
            const { getSupabase } = await import('@/lib/supabase');
            const { data, error } = await getSupabase().from('ads').select('status, images, video_url')
              .eq('id', stored.rascunho).eq('user_id', stored.dono).maybeSingle();
            if (cancelado || error) return; // sem rede: fica guardado para a próxima visita
            naConta = data;
            if (naConta && naConta.status !== 'draft' && naConta.status !== 'deleted') {
              restauradoRef.current = true;
              localStorage.removeItem('tc_draft_ad');
              showToast(tr.alreadySent, 'info');
              return;
            }
            if (naConta?.status !== 'draft') {
              // Rascunho excluído: os arquivos dele foram junto.
              naConta = null;
              parsed.images = [];
              parsed.video_url = '';
            }
          }
          restauradoRef.current = true;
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
            ficha: fichaParaFormulario(parsed.ficha_animal, especieDaCategoria(parsed.category_id)),
          });
          // Anúncio novo: não gravar por cima do rascunho antigo da conta.
          // O rascunho local só é apagado depois de salvo na conta.
          draftIdRef.current = naConta ? stored.rascunho : null
          persistedImagesRef.current = naConta?.images || []
          persistedVideoRef.current = naConta?.video_url || null
          noAparelhoRef.current = true
          setAvisoRascunho(false)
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

  // Sair por um link do próprio site não dispara o beforeunload: quem editava
  // um anúncio publicado perdia o texto sem aviso.
  const perderiaAlteracoes = isEditMode && initialData?.status !== 'draft' && isDirty
  useEffect(() => {
    if (!perderiaAlteracoes) return
    const aoClicar = async (e: MouseEvent) => {
      if (enviadoRef.current || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return
      const destino = new URL(link.href, window.location.href)
      if (destino.origin !== window.location.origin || (destino.pathname === window.location.pathname && destino.search === window.location.search)) return
      e.preventDefault()
      e.stopPropagation()
      if (await confirm(tr.leaveConfirm, tr.leaveTitle)) {
        enviadoRef.current = true // já confirmou: o navegador não pergunta de novo
        router.push(destino.pathname + destino.search + destino.hash)
      }
    }
    document.addEventListener('click', aoClicar, true)
    return () => document.removeEventListener('click', aoClicar, true)
  }, [perderiaAlteracoes, confirm, router, tr])

  // O "voltar" do celular também: segura a página, pergunta e só então sai. As refs guardam o
  // estado entre as novas execuções do efeito (a própria pergunta muda `confirm`).
  const perguntarRef = useRef(() => confirm(tr.leaveConfirm, tr.leaveTitle))
  useEffect(() => { perguntarRef.current = () => confirm(tr.leaveConfirm, tr.leaveTitle) })
  useEffect(() => {
    if (!perderiaAlteracoes) return
    const pagina = window.location.pathname + window.location.search
    let desfazendo = false, perguntando = false
    return segurarVoltar(e => {
      if (enviadoRef.current) return
      if (desfazendo) { desfazendo = false; e.stopImmediatePropagation(); return }
      if (window.location.pathname + window.location.search === pagina) return
      e.stopImmediatePropagation() // antes de o Next trocar de tela
      desfazendo = true
      const passo = passoNoHistorico()
      window.history.go(-passo)
      if (perguntando) return
      perguntando = true
      void perguntarRef.current().then(sair => {
        perguntando = false
        if (!sair) return
        enviadoRef.current = true
        window.history.go(passo)
      })
    })
  }, [perderiaAlteracoes])

  const esquecerDoAparelho = () => {
    if (!noAparelhoRef.current) return
    localStorage.removeItem('tc_draft_ad')
    noAparelhoRef.current = false
  }

  // O rascunho antigo fica na conta; só o formulário volta ao zero.
  const comecarDoZero = async () => {
    if (draftTimer.current) clearTimeout(draftTimer.current)
    await filaRef.current
    esquecerDoAparelho()
    jaEnviadoRef.current = false
    draftIdRef.current = null
    persistedImagesRef.current = []
    persistedVideoRef.current = null
    reset({
      titulo: '', categoria: '', subcategoria: '', finalidade: '', descricao: '', moeda: 'BRL', preco: '',
      aNegociar: false, unidadePreco: '', condicao: '',
      pais: userProfile?.country || 'Brasil', estado: userProfile?.state || '', cidade: userProfile?.city || '',
      lat: null, lng: null, fotos: [], video: '', ficha: fichaParaFormulario(null, ''),
    })
    if (draftTimer.current) clearTimeout(draftTimer.current)
    setSaveStatus('idle')
    setAvisoRascunho(false)
    navigateToStep(1)
  }

  // Watch for form changes to trigger debounced auto-save
  useEffect(() => {
    if (isEditMode && initialData?.status !== 'draft') return; // Don't auto-save active ads as draft

    const subscription = watch(() => {
      if (draftTimer.current) clearTimeout(draftTimer.current)
      if (jaEnviadoRef.current) return
      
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
              guardarNoAparelho(payload)
              setSaveStatus('saved');
              return;
            }

            contaRef.current = session.user.id
            const gravacao = filaRef.current.then(async () => {
              // O envio final pode ter começado enquanto esta esperava a vez.
              if (submittingRef.current) return
              if (draftIdRef.current) {
                await updateAd(draftIdRef.current, payload, true)
              } else {
                draftIdRef.current = (await createAd(payload)).id
              }
              await cleanupRemovedMedia(payload.images, payload.video_url ?? null)
              localStorage.removeItem('tc_draft_ad')
              noAparelhoRef.current = false
            })
            filaRef.current = gravacao.catch(() => {})
            await gravacao
            setSaveStatus('saved')
          } else if (values.titulo.length > 3 && !draftIdRef.current) {
            // A conta só guarda rascunho com categoria. Até lá fica neste
            // aparelho: quem escrevia só o título e saía perdia o texto.
            const { getSupabase } = await import('@/lib/supabase');
            const { data: { session } } = await getSupabase().auth.getSession();
            contaRef.current = session?.user?.id ?? contaRef.current
            guardarNoAparelho(preparePayload(values, 'draft'))
            setSaveStatus('saved')
          } else {
            // Apagou o título: o texto antigo não pode voltar na próxima visita.
            esquecerDoAparelho()
            setSaveStatus('idle')
          }
        } catch (e) {
          if (e instanceof RascunhoJaEnviado || e instanceof RascunhoDeOutraConta) {
            jaEnviadoRef.current = true
            setSaveStatus('idle')
            showToast(e instanceof RascunhoDeOutraConta ? tr.otherAccount : tr.alreadySent, 'error')
            return
          }
          // A mensagem crua do Supabase/Postgrest (às vezes em inglês, sem nenhuma ação sugerida) era
          // guardada em `saveStatus` e renderizada direto pro usuário. Ela só vai pro console agora; a
          // UI mostra uma mensagem traduzida e genérica (tr.saveError), com o status sinalizado apenas
          // como 'error'.
          console.error("Erro ao salvar rascunho em background", e)
          setSaveStatus('error')
          const limite = /(em analise|novos por dia) atingido/.exec((e as Error).message || '')?.[1]
          if (limite && !avisouLimiteRef.current) {
            avisouLimiteRef.current = true // uma vez: o salvamento tenta de novo a cada tecla
            showToast(limite === 'em analise' ? tr.draftLimitError : tr.dailyLimitError, 'error')
          }

          // Prevenção contra spoofing/falha RLS: se não tem permissão para alterar este draft, limpa o ID
          if ((e as { code?: string }).code === '403' || (e as Error).message?.includes('RLS') || (e as { code?: string }).code === '42501') {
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
      const clean = String(data.preco).replace(/[^\d.,]/g, '').replace(',', '.');
      const num = parseFloat(clean);
      if (!isNaN(num)) parsedPrice = num;
    }

    return {
      title_pt: data.titulo,
      description: data.descricao,
      category_id: finalCategoryId,
      // Subcategoria é opcional em várias categorias — o form guarda '' quando nada foi escolhido, mas
      // subcategory_id é FK em `subcategories.id`; '' não é um UUID válido e o insert falhava (23503)
      // sempre que o rascunho era salvo/enviado sem subcategoria selecionada.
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
      ficha_animal: limparFicha(data.ficha, especieDaCategoria(finalCategoryId)),
    }
  }

  const onSubmit = async (data: AnuncioFormValues) => {
    // Foto é opcional, mas o anúncio saía sem nenhuma e sem aviso.
    if ((data.fotos || []).length === 0 && !(await confirm(tr.noPhotoConfirm, tr.noPhotoTitle))) return
    setIsSubmitting(true)
    // Quem enviava o anúncio menos de 1,5s depois da última alteração (subir foto, trocar a capa)
    // tinha o envio desfeito — o salvamento automático ainda agendado rodava depois e regravava status
    // 'draft' por cima do 'pending'. O anúncio nunca chegava à moderação e aparecia como 'Pendente' no
    // painel.
    submittingRef.current = true
    if (draftTimer.current) clearTimeout(draftTimer.current)

    try {
      const { getSupabase } = await import('@/lib/supabase');
      const { data: { session } } = await getSupabase().auth.getSession();
      
      const payload = preparePayload(data, 'pending') // goes to pending for review

      if (!session) {
        // Alteração de anúncio já enviado não vira rascunho: criaria um segundo anúncio.
        if (isEditMode && initialData?.status !== 'draft') {
          showToast(tr.sessaoFim, 'error')
          submittingRef.current = false
          setIsSubmitting(false)
          return
        }
        await filaRef.current // o rascunho que ainda está sendo criado precisa entregar o código
        guardarNoAparelho({ ...payload, status: 'draft' })
        enviadoRef.current = true
        showToast(tr.almostThere, 'info');
        router.push('/login?redirectTo=/anunciar');
        return;
      }

      await filaRef.current
      if (draftIdRef.current || isEditMode) {
        // Fora da edição de um anúncio já enviado, só o rascunho pode ser gravado.
        await updateAd(draftIdRef.current || ((initialData?.id) as string), payload, !isEditMode || initialData?.status === 'draft')
      } else {
        await createAd(payload)
      }

      // fotos/vídeo removidos ou substituídos nunca eram limpos do Storage — só desapareciam do array
      // `images`/campo `video_url`, ficando órfãos pra sempre. Mesmo helper que o autosave de rascunho
      // já usa (ver cleanupRemovedMedia acima) — compara contra o que estava DE FATO persistido,
      // cobrindo tanto editar um anúncio publicado de uma vez quanto remover algo entre dois autosaves
      // de um mesmo rascunho.
      await cleanupRemovedMedia(payload.images, payload.video_url ?? null)

      localStorage.removeItem('tc_draft_ad')
      enviadoRef.current = true
      showToast(tr.submitSuccess, 'success')
      router.push('/painel?success=1')
    } catch (err) {
      // err.message cru (pode ser um erro do Postgrest/Supabase, ex. violação de RLS ou de constraint)
      // ia direto pra tela — mesma classe de vazamento já fechada em várias rotas de API deste projeto
      // (ver ERRORS em app/api/checkout/route.ts), nunca replicada aqui no submit final do wizard.
      // Loga o detalhe só no console; mostra sempre a mensagem genérica traduzida pro usuário.
      console.error('[AnunciarWizard] Erro ao publicar anúncio:', (err as Error).message)
      // Limites do plano (gatilho enforce_ad_media_plan_limits): dizer o que fazer.
      const limiteFotos = /permite ate (\d+) fotos/.exec((err as Error)?.message || '')
      showToast(
        err instanceof RascunhoDeOutraConta ? tr.otherAccount
          : err instanceof RascunhoJaEnviado ? tr.alreadySent
          : semConexao(err) ? TEXTO_SEM_CONEXAO[lang]
          : /anuncios em analise atingido/.test((err as Error)?.message || '') ? tr.pendingLimitError
          : /novos por dia atingido/.test((err as Error)?.message || '') ? tr.dailyLimitError
          : limiteFotos ? tr.photoLimitError(limiteFotos[1])
          : /video no anuncio nao esta incluido/.test((err as Error)?.message || '') ? tr.videoPlanError
          : tr.submitError,
        'error')
      submittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const stepVariants = {
    initial: (direction: number) => ({ opacity: 0, x: direction > 0 ? 20 : -20 }),
    in: { opacity: 1, x: 0 },
    out: (direction: number) => ({ opacity: 0, x: direction > 0 ? -20 : 20 })
  }

  // Cada etapa vira uma entrada no histórico: o voltar do celular volta uma
  // etapa em vez de sair da página.
  const etapaRef = useRef(1)
  const maiorEtapaRef = useRef(1)
  const irParaEtapa = useCallback((etapa: number) => {
    setDirection(etapa > etapaRef.current ? 1 : -1)
    etapaRef.current = etapa
    setCurrentStep(etapa)
  }, [])

  const navigateToStep = (newStep: number) => {
    const passos = newStep - etapaRef.current
    if (passos === 0) return
    maiorEtapaRef.current = Math.max(maiorEtapaRef.current, newStep)
    irParaEtapa(newStep)
    if (passos > 0) window.history.pushState(null, '', `#etapa-${newStep}`)
    else window.history.go(passos)
  }

  useEffect(() => {
    const pagina = window.location.pathname
    // Recarregar volta à primeira etapa: o endereço acompanha.
    if (window.location.hash.startsWith('#etapa-')) {
      window.history.replaceState(null, '', pagina + window.location.search)
    }
    const aoVoltar = () => {
      if (window.location.pathname !== pagina) return
      const pedida = Number(/^#etapa-(\d)$/.exec(window.location.hash)?.[1] || 1)
      irParaEtapa(Math.min(pedida, maiorEtapaRef.current))
    }
    // Sem isto, o "voltar" recoloca a tela no fim da etapa anterior.
    window.history.scrollRestoration = 'manual'
    window.addEventListener('popstate', aoVoltar)
    return () => {
      window.history.scrollRestoration = 'auto'
      window.removeEventListener('popstate', aoVoltar)
    }
  }, [irParaEtapa])

  // Etapa nova começa do topo: no celular a tela ficava na altura do botão
  // "Próximo Passo", e a pessoa caía no fim da etapa seguinte.
  const topoRef = useRef<HTMLDivElement>(null)
  const etapaVistaRef = useRef(1)
  useEffect(() => {
    if (etapaVistaRef.current === currentStep) return
    etapaVistaRef.current = currentStep
    const topo = topoRef.current
    if (topo && topo.getBoundingClientRect().top < 0) topo.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [currentStep])

  // Enter ou "Ir" no teclado antes da última etapa avança; só a etapa das
  // fotos, com o aceite, envia o anúncio.
  const aoEnviarFormulario = (e: React.FormEvent<HTMLFormElement>) => {
    if (currentStep < 3) {
      e.preventDefault()
      e.currentTarget.querySelector<HTMLButtonElement>('[data-proxima-etapa]')?.click()
      return
    }
    void handleSubmit(onSubmit)(e)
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
                <span>{isEditMode ? tr.titleEdit : tr.breadcrumbCreate}</span>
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
        <div ref={topoRef} className={styles.anunciarLayout} style={{ scrollMarginTop: 'var(--header-h, 70px)' }}>
          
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

          {convidarParaEntrar && currentStep < 3 && <ConviteParaEntrar etapa="dados" aoIr={irParaConta} />}

          {avisoRascunho && (
            <div role="status" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.5rem 1rem', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', borderRadius: '.75rem', padding: '.85rem 1rem', marginBottom: '1rem', fontSize: '.92rem' }}>
              <span style={{ flex: '1 1 240px', overflowWrap: 'anywhere' }}><strong>{tr.draftNotice(initialData?.title_pt || '')}</strong> {tr.startOverHint}</span>
              <button type="button" className={styles.btnOutline} style={{ padding: '.6rem 1rem' }} onClick={comecarDoZero}>{tr.startOver}</button>
            </div>
          )}

          <FormProvider {...methods}>
            <form onSubmit={aoEnviarFormulario}>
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
                    <StepPhotos envio={envio} aoPedirConta={convidarParaEntrar ? irParaConta : undefined} onPrev={() => navigateToStep(2)} isSubmitting={isSubmitting} jaNoAr={isEditMode && initialData?.status === 'active'} />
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
