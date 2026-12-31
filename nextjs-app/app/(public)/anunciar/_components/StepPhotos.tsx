'use client'

import React, { useRef, useState, useEffect } from 'react'
import { useFormContext } from 'react-hook-form'
import { ImagePlus, X, Loader2, Video, Lock } from 'lucide-react'
import styles from '../page.module.css'
import { AnuncioFormValues } from './schema'
import type { useEnvioDeMidia } from './useEnvioDeMidia'
import { ConviteParaEntrar } from './ConviteParaEntrar'
import { uploadAdImage, uploadAdVideo, getSupabase, getSession } from '@/lib/supabase'
import { showToast } from '@/lib/toast'
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import { useLang } from '@/lib/idioma/lang-context'
import type { Lang } from '@/lib/constants'

interface StepPhotosProps {
  envio: ReturnType<typeof useEnvioDeMidia>;
  /** Editando um anúncio que está publicado: salvar tira ele do ar até a revisão. */
  jaNoAr?: boolean
  /** Presente só para quem está sem conta: a foto se perderia, então convida a entrar. */
  aoPedirConta?: (destino: 'entrar' | 'criar') => void
  onPrev: () => void;
  isSubmitting: boolean;
}

// Strings exclusivas deste passo do wizard — padrão local de TRANSLATIONS,
// igual components/ads/AdsSidebar.tsx.
const TRANSLATIONS = {
  pt: {
    header: 'Fotos do Anúncio',
    headerDesc: (max: number) => `Adicione até ${max} fotos.`,
    declaration: 'Declaro que posso anunciar este item, que as informações são verdadeiras, que ele não é proibido e que sou o único responsável pelo anúncio e pela negociação, conforme os',
    terms: 'Termos de Uso',
    declarationError: 'Marque a declaração para publicar.',
    dropZoneAria: 'Clique ou arraste fotos aqui',
    uploadingPhotos: (n: number) => n === 1 ? 'Enviando 1 foto' : `Enviando ${n} fotos`,
    photoPreparing: 'preparando a foto',
    slowHint: 'Pode demorar em internet lenta. Não feche esta página.',
    clickToSelect: 'Clique para selecionar',
    orDrag: 'ou arraste fotos aqui',
    formatsInfo: (max: number) => `JPEG, PNG, WebP — Máximo de ${max} imagens, 10 MB cada`,
    addedCount: (n: number, max: number) => `${n} de ${max} adicionadas`,
    cover: 'CAPA',
    makeCover: 'Tornar Capa',
    removePhotoAria: 'Remover foto',
    previewAlt: 'Prévia',
    videoSection: 'Vídeo do anúncio (opcional)',
    videoLocked: 'Vídeo no anúncio é um recurso dos planos PRO e Premium.',
    upgrade: 'Fazer upgrade',
    removeVideo: 'Remover vídeo',
    chooseVideoAria: 'Clique para escolher um vídeo',
    uploadingVideo: 'Enviando vídeo...',
    clickChooseVideo: 'Clique para escolher um vídeo',
    videoFormats: 'MP4 ou WebM, máximo 50 MB',
    editNote: 'Ao salvar, o anúncio sai do ar e volta depois de uma nova revisão, em até 24h.',
    reviewNote: 'Seu anúncio ficará disponível após revisão em até 24h.',
    back: 'Voltar',
    publishing: 'Publicando...',
    publish: 'Publicar Anúncio',
    videoTypeError: 'Este formato de vídeo não é aceito. Envie em MP4 ou WebM. Vídeo do iPhone em .MOV precisa ser convertido para MP4 antes.',
    videoSizeError: 'O vídeo deve ter no máximo 50 MB.',
    photoLimitError: (max: number, n: number) => `Seu plano permite ${max} ${max === 1 ? 'foto' : 'fotos'} por anúncio: ${n === 1 ? '1 ficou de fora' : `${n} ficaram de fora`}.`,
    photoTypeError: (n: number) => `${n === 1 ? 'Um arquivo não foi aceito' : `${n} arquivos não foram aceitos`}. Use fotos JPG, PNG ou WebP.`,
    photoSizeError: (name: string) => `A imagem ${name} deve ter no máximo 10 MB.`,
    loginRequiredForMedia: 'Você precisa estar logado para enviar fotos ou vídeo. Faça login e continue de onde parou.',
    photoUnreadable: (name: string) => `Não conseguimos abrir ${name}. O arquivo não é uma foto ou está com defeito. Escolha outra.`,
    storageFull: 'Sua conta chegou ao limite de fotos guardadas. Exclua anúncios antigos para enviar novas.',
    photoUploadError: (name: string) => `Erro ao fazer upload da imagem ${name}. Tente novamente.`,
    videoUploadError: 'Erro ao fazer upload do vídeo. Tente novamente.',
    planLimitsWarning: 'Não foi possível confirmar os limites do seu plano agora. Os valores exibidos podem estar incorretos — recarregue a página.',
  },
  es: {
    header: 'Fotos del Anuncio',
    headerDesc: (max: number) => `Agrega hasta ${max} fotos.`,
    declaration: 'Declaro que puedo anunciar este artículo, que la información es verdadera, que no está prohibido y que soy el único responsable del anuncio y de la negociación, según los',
    terms: 'Términos de Uso',
    declarationError: 'Marca la declaración para publicar.',
    dropZoneAria: 'Haz clic o arrastra fotos aquí',
    uploadingPhotos: (n: number) => n === 1 ? 'Subiendo 1 foto' : `Subiendo ${n} fotos`,
    photoPreparing: 'preparando la foto',
    slowHint: 'Puede demorar con internet lento. No cierres esta página.',
    clickToSelect: 'Haz clic para seleccionar',
    orDrag: 'o arrastra fotos aquí',
    formatsInfo: (max: number) => `JPEG, PNG, WebP — Máximo de ${max} imágenes, 10 MB cada una`,
    addedCount: (n: number, max: number) => `${n} de ${max} agregadas`,
    cover: 'PORTADA',
    makeCover: 'Hacer Portada',
    removePhotoAria: 'Eliminar foto',
    previewAlt: 'Vista previa',
    videoSection: 'Video del anuncio (opcional)',
    videoLocked: 'El video en el anuncio es una función de los planes PRO y Premium.',
    upgrade: 'Mejorar plan',
    removeVideo: 'Eliminar video',
    chooseVideoAria: 'Haz clic para elegir un video',
    uploadingVideo: 'Subiendo video...',
    clickChooseVideo: 'Haz clic para elegir un video',
    videoFormats: 'MP4 o WebM, máximo 50 MB',
    editNote: 'Al guardar, el anuncio sale del aire y vuelve después de una nueva revisión, en hasta 24h.',
    reviewNote: 'Tu anuncio estará disponible después de la revisión en hasta 24h.',
    back: 'Volver',
    publishing: 'Publicando...',
    publish: 'Publicar Anuncio',
    videoTypeError: 'Este formato de video no se acepta. Envíalo en MP4 o WebM. Los videos .MOV del iPhone deben convertirse antes a MP4.',
    videoSizeError: 'El video debe tener un máximo de 50 MB.',
    photoLimitError: (max: number, n: number) => `Tu plan permite ${max} ${max === 1 ? 'foto' : 'fotos'} por anuncio: ${n === 1 ? '1 quedó fuera' : `${n} quedaron fuera`}.`,
    photoTypeError: (n: number) => `${n === 1 ? 'Un archivo no fue aceptado' : `${n} archivos no fueron aceptados`}. Usa fotos JPG, PNG o WebP.`,
    photoSizeError: (name: string) => `La imagen ${name} debe tener un máximo de 10 MB.`,
    loginRequiredForMedia: 'Necesitas iniciar sesión para subir fotos o video. Inicia sesión y continúa donde lo dejaste.',
    photoUnreadable: (name: string) => `No pudimos abrir ${name}. El archivo no es una foto o está dañado. Elige otra.`,
    storageFull: 'Tu cuenta llegó al límite de fotos guardadas. Elimina anuncios antiguos para enviar nuevas.',
    photoUploadError: (name: string) => `Error al subir la imagen ${name}. Inténtalo de nuevo.`,
    videoUploadError: 'Error al subir el video. Inténtalo de nuevo.',
    planLimitsWarning: 'No fue posible confirmar los límites de tu plan ahora. Los valores mostrados pueden ser incorrectos — recarga la página.',
  },
} as const

// O limite de fotos era um "6" fixo no código, igual pra todo mundo — Grátis (vendido como 5) ganhava
// 1 a mais, PRO (15) e Premium (30) recebiam bem menos do que pagavam. Busca o valor real do plano do
// usuário, mesma fonte que o trigger enforce_ad_media_plan_limits usa no banco (o teto real).
function usePlanMediaLimits(lang: Lang) {
  const [limits, setLimits] = useState<{ maxPhotos: number; hasVideo: boolean; loaded: boolean }>({ maxPhotos: 5, hasVideo: false, loaded: false })

  useEffect(() => {
    let cancelled = false
    async function load() {
      const session = await getSession()
      if (!session) return
      const sb = getSupabase()
      const { data: secrets, error: secretsErr } = await sb.from('user_secrets').select('plan_id').eq('id', session.user.id).maybeSingle()
      let planRow: { max_photos: number; has_video: boolean } | null = null
      let lookupErr = secretsErr
      if (secrets?.plan_id) {
        const { data, error } = await sb.from('plans').select('max_photos, has_video').eq('id', secrets.plan_id).maybeSingle()
        planRow = data
        lookupErr = lookupErr || error
      }
      if (!planRow) {
        const { data, error } = await sb.from('plans').select('max_photos, has_video').eq('is_active', true).eq('price', 0).order('sort_order').limit(1).maybeSingle()
        planRow = data
        lookupErr = lookupErr || error
      }
      if (cancelled) return
      if (planRow) {
        setLimits({ maxPhotos: planRow.max_photos, hasVideo: planRow.has_video, loaded: true })
      } else {
        // Se as duas consultas falhassem (rede/RLS/timeout), `loaded` nunca virava true e o componente
        // travava pra sempre no fallback do plano Grátis (5 fotos, sem vídeo) — um usuário PRO/Premium
        // via os limites errados sem nenhum aviso. Se o usuário TEM plano pago (secrets.plan_id
        // preenchido) e mesmo assim a busca falhou, avisa explicitamente em vez de mentir com o valor
        // do Grátis.
        console.error('[StepPhotos] Falha ao buscar limites do plano:', lookupErr?.message)
        if (secrets?.plan_id) {
          showToast(TRANSLATIONS[lang].planLimitsWarning, 'warning')
        }
        setLimits({ maxPhotos: 5, hasVideo: false, loaded: true })
      }
    }
    load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito: não repetir quando só a função ou o texto muda
  }, [])

  return limits
}

// SVG é vetor e pode conter <script>/handlers embutidos (XSS armazenado se
// servido inline) — allowlist explícita de tipos raster em vez do antigo
// `file.type.startsWith('image/')`, que também deixava passar image/svg+xml.
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const MAX_PHOTO_SIZE = 10 * 1024 * 1024 // 10 MB, antes da compressão

export function StepPhotos({ onPrev, isSubmitting, jaNoAr, envio, aoPedirConta }: StepPhotosProps) {
  const { setValue, watch, getValues, formState: { errors } } = useFormContext<AnuncioFormValues>()
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]
  const fileInputRef = useRef<HTMLInputElement>(null)
  const aceiteRef = useRef<HTMLInputElement>(null)
  const [faltaAceite, setFaltaAceite] = useState(false)
  const videoInputRef = useRef<HTMLInputElement>(null)

  const fotos = watch('fotos') || []
  const video = watch('video')
  const { uploadingCount, setUploadingCount, porcento, setPorcento, uploadingVideo, setUploadingVideo } = envio
  const [isDragging, setIsDragging] = useState(false)
  const { maxPhotos, hasVideo } = usePlanMediaLimits(lang)

  const compressImage = (file: File, maxPx = 1280, quality = 0.82): Promise<File> => {
    return new Promise((resolve, reject) => {
      // Se a compressão falhar por qualquer motivo (canvas indisponível,
      // imagem corrompida, FileReader falhando), caímos de volta pro
      // arquivo original — mas sem pular a checagem de tamanho que
      // handleFiles já fez antes de chamar compressImage. Isso cobre
      // também qualquer chamador futuro que não faça essa checagem antes.
      const fallbackToOriginal = () => {
        if (file.size > MAX_PHOTO_SIZE) {
          reject(new Error('PHOTO_TOO_LARGE'))
        } else {
          resolve(file)
        }
      }
      const reader = new FileReader()
      reader.onload = (ev) => {
        const img = new Image()
        img.onload = () => {
          let w = img.width, h = img.height
          if (w > maxPx || h > maxPx) {
            if (w >= h) { h = Math.round(h * (maxPx / w)); w = maxPx }
            else { w = Math.round(w * (maxPx / h)); h = maxPx }
          }
          const canvas = document.createElement('canvas')
          canvas.width = w; canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) return fallbackToOriginal()

          const isPng = file.type === 'image/png'
          if (!isPng) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, w, h) }
          ctx.drawImage(img, 0, 0, w, h)

          // A marca d'água é aplicada no servidor (app/api/upload-ad-image).
          const mime = isPng ? 'image/png' : 'image/jpeg'
          canvas.toBlob((blob) => {
            if (!blob || blob.size >= file.size) return fallbackToOriginal()
            resolve(new File([blob], file.name, { type: mime, lastModified: Date.now() }))
          }, mime, quality)
        }
        // O navegador não abriu: não é foto (ou está corrompida), e o servidor recusaria.
        img.onerror = () => reject(new Error('PHOTO_UNREADABLE'))
        if (ev.target?.result) img.src = ev.target.result as string
        else fallbackToOriginal()
      }
      reader.onerror = () => fallbackToOriginal()
      reader.readAsDataURL(file)
    })
  }

  // Recebe uma CÓPIA (File[]) quando vem do <input>: o input é limpo logo após
  // a escolha (pra permitir escolher o mesmo arquivo de novo depois de uma
  // falha ou remoção) e limpar o input esvazia o FileList original.
  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files) return
    // "Progressive Profiling" deixa visitante deslogado chegar até o Passo 3 (Fotos), mas o upload não
    // tinha guarda de sessão — uploadAdImage() lança um Error cru em inglês ("Not authenticated") que
    // o catch abaixo concatenava direto no toast localizado, misturando idiomas. Checa a sessão ANTES
    // de tentar qualquer upload, com um aviso traduzido em vez de deixar a chamada de rede falhar.
    const session = await getSession()
    if (!session) {
      showToast(tr.loginRequiredForMedia, 'error')
      return
    }
    const valid = Array.from(files).filter(f => ACCEPTED_IMAGE_TYPES.includes(f.type))

    // HEIC do iPhone, PDF etc. sumiam sem explicação.
    const recusados = files.length - valid.length
    if (recusados > 0) showToast(tr.photoTypeError(recusados), 'error')

    const oversized = valid.filter(f => f.size > MAX_PHOTO_SIZE)
    oversized.forEach(f => showToast(tr.photoSizeError(f.name), 'error'))
    const withinSize = valid.filter(f => f.size <= MAX_PHOTO_SIZE)

    const availableSlots = Math.max(0, maxPhotos - fotos.length)
    const toProcess = withinSize.slice(0, availableSlots)
    const semVaga = withinSize.length - toProcess.length
    if (semVaga > 0) showToast(tr.photoLimitError(maxPhotos, semVaga), 'warning')

    if (toProcess.length > 0) {
      setUploadingCount(prev => prev + toProcess.length)
      
      for (const file of toProcess) {
        try {
          const compressed = await compressImage(file)
          setPorcento(0)
          const url = await uploadAdImage(compressed, 'draft', setPorcento)
          if (url) {
            // Get latest fotos from form state to avoid race conditions in loop
            const prev = getValues('fotos') || [];
            if (prev.length < maxPhotos) {
               setValue('fotos', [...prev, url], { shouldValidate: true })
            }
          }
        } catch (err) {
          // A sessão só era checada UMA VEZ antes do loop — se expirasse no meio de um lote grande,
          // uploadAdImage() lança "Not authenticated" (cru, em inglês) pra cada arquivo restante,
          // concatenado direto num toast localizado. Detecta esse caso específico e para o lote
          // (tentar os arquivos restantes só geraria a mesma falha em sequência); qualquer outro erro
          // usa mensagem genérica traduzida, sem vazar o texto técnico.
          if ((err as Error)?.message === 'Not authenticated') {
            showToast(tr.loginRequiredForMedia, 'error')
            setUploadingCount(0)
            break
          }
          if ((err as Error)?.message === 'Storage full') {
            showToast(tr.storageFull, 'error')
            setUploadingCount(0)
            break
          }
          if ((err as Error)?.message === 'PHOTO_TOO_LARGE') {
            showToast(tr.photoSizeError(file.name), 'error')
            continue
          }
          if ((err as Error)?.message === 'PHOTO_UNREADABLE') {
            showToast(tr.photoUnreadable(file.name), 'error')
            continue
          }
          if (semConexao(err)) {
            // As que faltam dariam o mesmo erro: um aviso só.
            showToast(TEXTO_SEM_CONEXAO[lang], 'error')
            setUploadingCount(0)
            break
          }
          console.error('[StepPhotos] Falha ao enviar imagem:', (err as Error).message)
          showToast(tr.photoUploadError(file.name), 'error')
        } finally {
          setUploadingCount(prev => Math.max(0, prev - 1))
        }
      }
    }
  }

  const handleVideoFile = async (files: FileList | File[] | null) => {
    const file = files?.[0]
    if (!file) return
    const session = await getSession()
    if (!session) {
      showToast(tr.loginRequiredForMedia, 'error')
      return
    }
    if (!['video/mp4', 'video/webm'].includes(file.type)) {
      showToast(tr.videoTypeError, 'error')
      return
    }
    if (file.size > 50 * 1024 * 1024) {
      showToast(tr.videoSizeError, 'error')
      return
    }
    setUploadingVideo(true)
    try {
      const url = await uploadAdVideo(file, 'draft')
      if (url) setValue('video', url, { shouldValidate: true })
    } catch (err) {
      if ((err as Error)?.message === 'Not authenticated') {
        showToast(tr.loginRequiredForMedia, 'error')
      } else {
        console.error('[StepPhotos] Falha ao enviar vídeo:', (err as Error).message)
        showToast(semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : tr.videoUploadError, 'error')
      }
    } finally {
      setUploadingVideo(false)
    }
  }

  const removeVideo = () => setValue('video', '', { shouldValidate: true })

  const removeFile = (index: number) => {
    const newFotos = [...fotos]
    newFotos.splice(index, 1)
    setValue('fotos', newFotos, { shouldValidate: true })
  }

  const makeCover = (index: number) => {
    if (index === 0) return
    const newFotos = [...fotos]
    const [selected] = newFotos.splice(index, 1)
    newFotos.unshift(selected)
    setValue('fotos', newFotos, { shouldValidate: true })
  }

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (!isBusy && e.dataTransfer.files) {
      handleFiles(e.dataTransfer.files)
    }
  }

  // uploadingVideo nunca entrava em isBusy — clicar em "Publicar Anúncio" enquanto um vídeo ainda
  // estava subindo submetia o formulário com o valor ANTERIOR (quase sempre vazio) do campo video,
  // perdendo o upload em andamento sem nenhum aviso.
  const isBusy = uploadingCount > 0 || uploadingVideo || isSubmitting;

  if (aoPedirConta) return (
    <div className={styles.formSection}>
      <div className={styles.formSectionHeader}>
        <div className={styles.sectionIcon}><ImagePlus size={24} /></div>
        <div><h2>{tr.header}</h2></div>
      </div>
      <ConviteParaEntrar etapa="fotos" aoIr={aoPedirConta} />
      <div className={styles.wizardActions}>
        <button type="button" className={`${styles.btnOutline} btn--lg`} onClick={onPrev}>{tr.back}</button>
      </div>
    </div>
  )

  return (
    <div className={styles.formSection}>
      <div className={styles.formSectionHeader}>
        <div className={styles.sectionIcon}>
          <ImagePlus size={24} />
        </div>
        <div>
          <h2>{tr.header}</h2>
          <p>{tr.headerDesc(maxPhotos)}</p>
        </div>
      </div>

      <div
        className={`${styles.photoUploadZone} ${isBusy ? styles.disabled : ''} ${isDragging ? styles.dragOver : ''}`}
        role="button"
        tabIndex={0}
        aria-label={tr.dropZoneAria}
        onClick={() => !isBusy && fileInputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !isBusy && fileInputRef.current?.click()}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <input type="file" ref={fileInputRef} accept="image/jpeg,image/png,image/webp" multiple onChange={e => { const escolhidos = Array.from(e.target.files || []); e.target.value = ''; handleFiles(escolhidos) }} style={{ display: 'none' }} />
        <div className={styles.uploadIcon}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>
        </div>
        <div>
          {uploadingCount > 0 ? (
            <>
              <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                <Loader2 className="animate-spin" size={20} />
                <strong style={{ color: 'var(--clr-primary)', fontSize: '1.1rem' }}>{tr.uploadingPhotos(uploadingCount)}: {porcento < 100 ? `${porcento}%` : tr.photoPreparing}</strong>
              </div>
              <p style={{ color: 'var(--clr-text-muted)', fontSize: '0.88rem', margin: '0.5rem 0 0' }}>{tr.slowHint}</p>
            </>
          ) : (
            <>
              <strong style={{ color: 'var(--clr-primary)', fontSize: '1.1rem' }}>{tr.clickToSelect}</strong> {tr.orDrag}
              <p style={{ color: 'var(--clr-muted)', fontSize: '0.88rem', margin: '0.5rem 0' }}>{tr.formatsInfo(maxPhotos)}</p>
              <p style={{ color: 'var(--clr-muted)', fontSize: '0.8rem', margin: 0, fontWeight: 700 }}>{tr.addedCount(fotos.length, maxPhotos)}</p>
            </>
          )}
        </div>
      </div>
      
      {fotos.length > 0 && (
        <div className={styles.photoPreviews}>
          {fotos.map((url, idx) => (
            <div key={idx} className={styles.photoThumb}>
              <img src={url} alt={tr.previewAlt} />
              {idx === 0 && (
                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'var(--clr-primary)', color: '#fff', fontSize: '0.7rem', fontWeight: 700, textAlign: 'center', padding: '0.25rem' }}>
                  {tr.cover}
                </div>
              )}
              {idx > 0 && (
                <button type="button" className={styles.coverBtn} onClick={(e) => { e.stopPropagation(); makeCover(idx); }} style={{ position: 'absolute', bottom: 6, left: 6, right: 6, background: 'rgba(255,255,255,0.9)', color: 'var(--clr-text)', fontSize: '0.75rem', fontWeight: 700, border: 'none', padding: '0.2rem', borderRadius: '4px', cursor: 'pointer', boxShadow: '0 2px 5px rgba(0,0,0,0.2)' }}>
                  {tr.makeCover}
                </button>
              )}
              <button type="button" className={styles.removeBtn} onClick={(e) => { e.stopPropagation(); removeFile(idx); }} aria-label={tr.removePhotoAria}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      
      {errors.fotos && <span className={styles.errorText} style={{ marginTop: '1rem', fontWeight: 500 }}>{errors.fotos.message}</span>}

      <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--clr-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem' }}>
          <Video size={20} />
          <strong>{tr.videoSection}</strong>
        </div>
        {!hasVideo ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.9rem 1rem', background: 'var(--clr-surface-alt, #f8fafc)', borderRadius: '0.6rem', color: 'var(--clr-muted)', fontSize: '0.88rem' }}>
            <Lock size={16} />
            {tr.videoLocked} <a href="/planos" target="_blank" rel="noopener" style={{ color: 'var(--clr-primary)', fontWeight: 600 }}>{tr.upgrade}</a>
          </div>
        ) : video ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '1rem' }}>
            <video src={video} controls style={{ width: 220, maxWidth: '100%', borderRadius: '0.6rem' }} />
            <button type="button" className={styles.btnOutline} onClick={removeVideo} style={{ padding: '0.5rem 1rem' }}>{tr.removeVideo}</button>
          </div>
        ) : (
          <div
            className={styles.photoUploadZone}
            role="button"
            tabIndex={0}
            aria-label={tr.chooseVideoAria}
            onClick={() => !uploadingVideo && videoInputRef.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !uploadingVideo && videoInputRef.current?.click()}
          >
            <input type="file" ref={videoInputRef} accept="video/mp4,video/webm" onChange={e => { const escolhidos = Array.from(e.target.files || []); e.target.value = ''; handleVideoFile(escolhidos) }} style={{ display: 'none' }} />
            {uploadingVideo ? (
              <>
                <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}>
                  <Loader2 className="animate-spin" size={20} />
                  <strong>{tr.uploadingVideo}</strong>
                </div>
                <p style={{ color: 'var(--clr-text-muted)', fontSize: '0.88rem', margin: '0.5rem 0 0' }}>{tr.slowHint}</p>
              </>
            ) : (
              <p style={{ margin: 0, color: 'var(--clr-muted)', fontSize: '0.9rem' }}>
                <strong style={{ color: 'var(--clr-primary)' }}>{tr.clickChooseVideo}</strong> — {tr.videoFormats}
              </p>
            )}
          </div>
        )}
      </div>

      <div style={{ marginTop: '1.5rem' }}>
        <label style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', cursor: 'pointer', fontSize: '0.9rem', lineHeight: 1.5 }}>
          <input
            ref={aceiteRef}
            type="checkbox"
            aria-invalid={faltaAceite}
            aria-describedby={faltaAceite ? 'erro-declaracao' : undefined}
            onChange={e => { if (e.target.checked) setFaltaAceite(false) }}
            style={{ width: 20, height: 20, marginTop: 2, flexShrink: 0 }}
          />
          <span>
            {tr.declaration}{' '}
            <a href="/institucional?page=termos" target="_blank" rel="noopener" style={{ color: 'var(--clr-primary)', textDecoration: 'underline' }}>{tr.terms}</a>.
          </span>
        </label>
        {faltaAceite && <span id="erro-declaracao" role="alert" className={styles.errorText}>{tr.declarationError}</span>}
      </div>

      <div className={styles.wizardActions}>
        <button type="button" className={`${styles.btnOutline} btn--lg`} onClick={onPrev} disabled={isBusy}>{tr.back}</button>
        <button
          type="submit"
          className="btn btn--accent btn--lg"
          disabled={isBusy}
          onClick={e => {
            if (aceiteRef.current?.checked) return
            e.preventDefault()
            setFaltaAceite(true)
            // A barra das etapas fica fixa no topo e cobria a caixa em tela pequena.
            aceiteRef.current?.scrollIntoView({ block: 'center' })
            aceiteRef.current?.focus({ preventScroll: true })
          }}
        >
          {isSubmitting ? tr.publishing : tr.publish}
        </button>
      </div>
      <p style={{ textAlign: 'right', fontSize: '.82rem', color: 'var(--clr-muted)', margin: 0, paddingTop: '1rem' }}>
        {jaNoAr ? tr.editNote : tr.reviewNote}
      </p>
    </div>
  )
}
