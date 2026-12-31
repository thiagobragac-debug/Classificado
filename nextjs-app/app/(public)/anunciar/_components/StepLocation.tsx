'use client'

import React, { useState, useEffect, useRef } from 'react'
import { useFormContext } from 'react-hook-form'
import { MapPin, Target } from 'lucide-react'
import styles from '../page.module.css'
import { AnuncioFormValues } from './schema'
import { useLang } from '@/lib/idioma/lang-context'
import { showToast } from '@/lib/toast'
import { STATE_OPTIONS, acharEstado } from '@/lib/local/estados'
import { normalizeCountry } from '@/lib/local/geo-utils'
import { acharCidade, carregarCidades } from '@/lib/local/cidades-br'

// Strings exclusivas deste passo do wizard — padrão local de TRANSLATIONS,
// igual components/ads/AdsSidebar.tsx. Os `value` dos países permanecem em
// PT (canônicos no banco — ver normalizeCountry abaixo); só o texto exibido
// muda com o idioma, mesmo padrão já usado em components/home/MercosulSection.tsx.
const TRANSLATIONS = {
  pt: {
    header: 'Localização',
    headerDesc: 'Onde está o produto ou serviço anunciado?',
    locating: 'Buscando...',
    useLocation: 'Usar minha localização',
    countryLabel: 'País',
    selectPlaceholder: 'Selecione...',
    brasil: 'Brasil',
    argentina: 'Argentina',
    uruguai: 'Uruguai',
    paraguai: 'Paraguai',
    bolivia: 'Bolívia',
    stateLabel: 'Estado',
    selectCountryFirst: 'Selecione o país primeiro',
    cityLabel: 'Cidade',
    cityPh: 'Ex: Campo Grande',
    cityNotInState: (cidade: string, estado: string) => `"${cidade}" não está na lista de cidades de ${estado}. Confira a cidade ou troque o estado.`,
    back: 'Voltar',
    nextStep: 'Próximo Passo',
    locationError: 'Não foi possível detectar sua localização automaticamente. Preencha os campos manualmente.',
  },
  es: {
    header: 'Ubicación',
    headerDesc: '¿Dónde está el producto o servicio anunciado?',
    locating: 'Buscando...',
    useLocation: 'Usar mi ubicación',
    countryLabel: 'País',
    selectPlaceholder: 'Seleccionar...',
    brasil: 'Brasil',
    argentina: 'Argentina',
    uruguai: 'Uruguay',
    paraguai: 'Paraguay',
    bolivia: 'Bolivia',
    stateLabel: 'Estado / Provincia',
    selectCountryFirst: 'Selecciona el país primero',
    cityLabel: 'Ciudad',
    cityPh: 'Ej: Campo Grande',
    cityNotInState: (cidade: string, estado: string) => `"${cidade}" no está en la lista de ciudades de ${estado}. Revisa la ciudad o cambia el estado.`,
    back: 'Volver',
    nextStep: 'Siguiente Paso',
    locationError: 'No se pudo detectar tu ubicación automáticamente. Completa los campos manualmente.',
  },
} as const

interface StepLocationProps {
  onNext: () => void;
  onPrev: () => void;
}

export function StepLocation({ onNext, onPrev }: StepLocationProps) {
  const methods = useFormContext<AnuncioFormValues>()
  const { register, trigger, setValue, getValues, setFocus, setError, clearErrors, watch, formState: { errors } } = methods
  const { lang } = useLang()
  const tr = TRANSLATIONS[lang]
  const [isLocating, setIsLocating] = useState(false)

  const pais = watch('pais') as string | undefined
  const stateOptions = (pais && STATE_OPTIONS[pais]) || []
  const estado = watch('estado') as string | undefined

  // Só o Brasil tem lista de cidades; se ela não carregar, o campo segue livre.
  const [cidades, setCidades] = useState<string[]>([])
  useEffect(() => {
    let vivo = true
    setCidades([])
    if (pais === 'Brasil' && estado) void carregarCidades(estado).then(lista => { if (vivo) setCidades(lista ?? []) })
    return () => { vivo = false }
  }, [pais, estado])

  const cidadeConfere = async () => {
    const [p, uf, cidade] = getValues(['pais', 'estado', 'cidade'])
    const lista = p === 'Brasil' ? await carregarCidades(uf) : null
    // O Distrito Federal tem só Brasília na lista, e as cidades-satélite são usadas no dia a dia.
    if (!lista || lista.length === 1) return true
    const oficial = acharCidade(lista, cidade)
    if (!oficial) {
      setError('cidade', { type: 'lista', message: tr.cityNotInState(cidade.trim(), uf) })
      return false
    }
    if (oficial !== cidade) setValue('cidade', oficial)
    return true
  }

  // Zera o estado (e a cidade, que depende dele) quando o país muda DEPOIS
  // do mount — mesmo padrão do efeito de categoria em StepData.tsx. No
  // mount, `pais` pode já vir de um rascunho/anúncio existente (com estado
  // correspondente), que não pode ser apagado.
  // As coordenadas são da cidade detectada: trocar o lugar à mão e mantê-las
  // fazia o anúncio aparecer na busca por raio da cidade antiga.
  const limparCoordenadas = () => {
    setValue('lat', null, { shouldValidate: false })
    setValue('lng', null, { shouldValidate: false })
  }
  const prevPaisRef = useRef<string | undefined>(undefined)
  const estadoPendenteRef = useRef<string | null>(null)
  useEffect(() => {
    // 'Usar minha localização' trocou o país: o estado só pode ser aplicado
    // agora, com as opções do novo país já na tela. Gravado antes, o <select>
    // ainda não tinha a opção e aparecia vazio.
    if (estadoPendenteRef.current !== null) {
      setValue('estado', estadoPendenteRef.current, { shouldValidate: !!estadoPendenteRef.current })
      estadoPendenteRef.current = null
    } else if (prevPaisRef.current !== undefined && prevPaisRef.current !== pais) {
      setValue('estado', '', { shouldValidate: false })
      setValue('cidade', '', { shouldValidate: false })
      limparCoordenadas()
    }
    prevPaisRef.current = pais
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito: não repetir quando só a função ou o texto muda
  }, [pais, setValue])

  const fetchLocation = async () => {
    setIsLocating(true)
    const lerCampos = () => getValues(['pais', 'estado', 'cidade']).join('|')
    const camposNoClique = lerCampos()
    // pos.coords.latitude/longitude (e o par lat/long que ipapi.co também devolve) eram lidos só pra
    // montar a URL do Nominatim e depois descartados — nunca chegavam a ser gravados no anúncio. Sem
    // coordenada nenhuma, a busca por raio em KM (lib/services/ads.service.ts) não tem como incluir
    // este anúncio, mesmo o vendedor tendo usado "Usar minha localização". Best-effort: se o provedor
    // não devolver lat/lng válidos, o anúncio publica normalmente do mesmo jeito.
    const setLocationData = (country: string, state: string, city: string, lat?: number, lng?: number) => {
      // BUGS CORRIGIDOS:
      //  - quando o país detectado era diferente do que estava no formulário
      //    (vendedor na Argentina/Uruguai/Paraguai, padrão = Brasil), o efeito
      //    de troca de país logo acima zerava o estado e a cidade que este
      //    botão tinha acabado de preencher — só funcionava no 2º clique.
      //    prevPaisRef é atualizado aqui pra esse efeito não disparar;
      //  - país fora dos atendidos (VPN, viagem) ou estado fora da lista do
      //    país ainda gravavam estado/cidade: o select ficava em 'Selecione...'
      //    mas a validação passava, e o anúncio saía com um estado que nenhum
      //    filtro encontra. Agora só preenche o que bate com as opções.
      setIsLocating(false)
      // A resposta pode demorar (GPS mudo -> IP): se a pessoa já preencheu à mão
      // nesse meio-tempo, o que ela digitou vale.
      if (lerCampos() !== camposNoClique) return
      const paisNormalizado = country ? normalizeCountry(country) : null
      if (!paisNormalizado) {
        showToast(tr.locationError, 'error')
        return
      }
      // Sem correspondência o estado fica em branco, para a pessoa escolher.
      const estado = acharEstado(STATE_OPTIONS[paisNormalizado] || [], state) || ''
      if (paisNormalizado !== pais) {
        estadoPendenteRef.current = estado
        setValue('pais', paisNormalizado, { shouldValidate: true })
      } else {
        setValue('estado', estado, { shouldValidate: !!estado })
      }
      if (city) setValue('cidade', city, { shouldValidate: true })
      if (typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)) {
        // Localização aproximada (cerca de 11 km): o anúncio é público e o ponto
        // exato podia ser a casa da pessoa. O banco arredonda de novo.
        setValue('lat', Math.round(lat * 10) / 10, { shouldValidate: false })
        setValue('lng', Math.round(lng * 10) / 10, { shouldValidate: false })
      }
    }

    const fetchViaIP = async () => {
      try {
        const res = await fetch('https://ipapi.co/json/')
        const data = await res.json()
        setLocationData(data.country_name, data.region, data.city, data.latitude, data.longitude)
      } catch(e) {
        console.warn("Could not fetch location via IP", e)
        setIsLocating(false)
        // Esta é a última tentativa da cascata (GPS -> OSM -> IP) — se ela falhar, nenhuma localização
        // foi preenchida e o usuário não tinha nenhum feedback, além do console.warn invisível pra
        // ele.
        showToast(tr.locationError, 'error')
      }
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(async pos => {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${pos.coords.latitude.toFixed(2)}&lon=${pos.coords.longitude.toFixed(2)}`)
          const data = await res.json()
          setLocationData(data.address.country, data.address.state, data.address.city || data.address.town || data.address.village, pos.coords.latitude, pos.coords.longitude)
        } catch (e) {
          console.warn("Could not fetch location via OSM, falling back to IP", e)
          fetchViaIP()
        }
      }, () => {
        console.warn("Geolocation denied or failed, falling back to IP")
        fetchViaIP()
      }, { timeout: 8000, maximumAge: 300000 }) // sem limite, um GPS mudo deixava o botão girando para sempre
    } else {
      fetchViaIP()
    }
  }

  const handleNext = async () => {
    const fields = ['pais', 'estado', 'cidade'] as const
    const isStepValid = await trigger(fields) && await cidadeConfere()
    if (isStepValid) {
      onNext()
    } else {
      // Rolar só até o topo do form não ajuda quando o campo inválido já está visível mas sem foco (ou
      // quando o form é mais alto que a viewport) — o usuário não sabia qual campo corrigir. Foca o
      // primeiro campo com erro.
      const firstInvalid = fields.find((f) => methods.getFieldState(f).invalid)
      if (firstInvalid) {
        setFocus(firstInvalid)
      } else {
        document.querySelector('form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
  }

  return (
    <div className={styles.formSection}>
      <div className={styles.formSectionHeader} style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '1rem' }}>
          <div className={styles.sectionIcon}>
            <MapPin size={24} />
          </div>
          <div>
            <h2>{tr.header}</h2>
            <p>{tr.headerDesc}</p>
          </div>
        </div>
        <button
          type="button"
          className={styles.btnOutline}
          style={{ padding: '0.5rem 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          onClick={fetchLocation}
          disabled={isLocating}
        >
          <Target size={16} />
          {isLocating ? tr.locating : tr.useLocation}
        </button>
      </div>

      <div className={styles.formGrid3}>
        <div>
          <label htmlFor="step-pais" className={styles.inputLabel}>{tr.countryLabel} <span>*</span></label>
          <select id="step-pais" className={styles.formInput} {...register('pais')}>
            <option value="">{tr.selectPlaceholder}</option>
            <option value="Brasil">{tr.brasil}</option>
            <option value="Argentina">{tr.argentina}</option>
            <option value="Uruguai">{tr.uruguai}</option>
            <option value="Paraguai">{tr.paraguai}</option>
            <option value="Bolívia">{tr.bolivia}</option>
          </select>
          {errors.pais && <span className={styles.errorText}>{errors.pais.message}</span>}
        </div>
        <div>
          <label htmlFor="step-estado" className={styles.inputLabel}>{tr.stateLabel} <span>*</span></label>
          <select id="step-estado" className={styles.formInput} disabled={!pais} {...register('estado', { onChange: () => { limparCoordenadas(); clearErrors('cidade') } })}>
            <option value="">{pais ? tr.selectPlaceholder : tr.selectCountryFirst}</option>
            {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {errors.estado && <span className={styles.errorText}>{errors.estado.message}</span>}
        </div>
        <div>
          <label htmlFor="step-cidade" className={styles.inputLabel}>{tr.cityLabel} <span>*</span></label>
          <input id="step-cidade" type="text" list="step-cidades" autoComplete="off" className={styles.formInput} placeholder={tr.cityPh} {...register('cidade', { onChange: limparCoordenadas })} />
          <datalist id="step-cidades">{cidades.map(c => <option key={c} value={c} />)}</datalist>
          {errors.cidade && <span role="alert" className={styles.errorText}>{errors.cidade.message}</span>}
        </div>
      </div>

      <div className={styles.wizardActions}>
        <button type="button" className={`${styles.btnOutline} btn--lg`} onClick={onPrev} style={{ padding: '0.8rem 2rem' }}>{tr.back}</button>
        <button type="button" data-proxima-etapa className="btn btn--accent btn--lg" onClick={handleNext}>{tr.nextStep}</button>
      </div>
    </div>
  )
}
