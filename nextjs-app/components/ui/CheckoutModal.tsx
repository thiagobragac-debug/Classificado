'use client'

import { erroNoCartao } from './checkout-modal/validar-cartao'
import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { documentoValido } from '@/lib/contas/documento'
import { useAuth } from '@/components/AuthProvider'
import { useLang } from '@/lib/idioma/lang-context'
import { localizedPath } from '@/lib/idioma/locale'

import { loadStripe, type Stripe } from '@stripe/stripe-js'
import { Elements } from '@stripe/react-stripe-js'
import { StripeCartaoForm } from './StripeCartaoForm'
import TrocarCartaoModal from './TrocarCartaoModal'
import { initMercadoPago, CardPayment } from '@mercadopago/sdk-react'
import { TRANSLATIONS } from './checkout-textos'
import type { ConfigDoGateway, CupomAplicado, PlanoCheckout } from './checkout-modal/tipos'
import { montarResumo } from './checkout-modal/resumo'
import { tokenizarAsaas, tokenizarPagarme } from './checkout-modal/tokenizar'
import { useJanela, usePreencherDoCadastro } from './checkout-modal/hooks'
import ResumoDoPlano from './checkout-modal/ResumoDoPlano'
import CampoCupom from './checkout-modal/CampoCupom'
import DadosDeCobranca from './checkout-modal/DadosDeCobranca'
import FormularioCartao from './checkout-modal/FormularioCartao'

// BUG CORRIGIDO (validação de 2026-08-26): o tipo tinha 'pix'/'boleto',
// e existia um METHOD_LABELS (⚡ PIX / 🧾 Boleto) nunca renderizado em
// lugar nenhum — nenhum dos 4 gateways aceita esses métodos
// (TOKENIZED_GATEWAYS abaixo só cobre cartão), e não há setter pra
// paymentMethod mudar de 'card'. Código morto de uma seleção de método
// que nunca chegou a existir na UI — removido, junto do FAQ que prometia
// Pix/boleto em /planos.
type PaymentMethod = 'card'

// Gateways que tokenizam o cartão no browser, com o próprio SDK do provedor
// (iframe do Stripe Elements / Brick do MP) — nosso servidor nunca vê número
// nem CVV pra estes dois.
//
// Pagar.me e Asaas ficam de fora desta lista de propósito: nenhum dos dois
// tem um SDK com iframe pronto — cada um usa seu próprio formulário HTML
// simples mais abaixo (blocos `gatewayConfig?.gateway === 'pagarme'` /
// `=== 'asaas'`), tratado à parte tanto no aviso de "indisponível" quanto no
// botão padrão escondido logo abaixo desta constante.
//
// Diferença entre os dois: Asaas NÃO tem tokenização client-side (a chamada
// exige a access_token secreta, que não pode ir pro browser) — o cartão
// passa em claro só até /api/checkout/tokenize-card, a ÚNICA rota que recebe
// PAN/CVV, e só repassa à Asaas, nunca grava nem loga. Pagar.me tokeniza com
// a public_key (pagarme_pub_key), então o POST vai DIRETO do navegador pra
// api.pagar.me/core/v5/tokens (ver handlePagarmeCardSubmit) — nosso servidor
// nunca vê PAN/CVV nesse caminho, igual Stripe/MP.
const TOKENIZED_GATEWAYS = ['stripe', 'mercadopago']
const CUSTOM_FORM_GATEWAYS = ['pagarme', 'asaas']

export default function CheckoutModal({ plan, billingCycle = 'monthly', onClose }: { plan: PlanoCheckout, billingCycle?: 'monthly' | 'annual', onClose: () => void }) {
  const { session } = useAuth()
  const { lang } = useLang()
  const t = TRANSLATIONS[lang]
  const [step, setStep] = useState(1)
  const [paymentMethod] = useState<PaymentMethod>('card')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [gatewayConfig, setGatewayConfig] = useState<ConfigDoGateway | null>(null)
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null)
  // BUG CORRIGIDO (feature aprovada pelo usuário): trocar entre dois planos
  // PAGOS (ex. Pro→Premium) mandava o usuário preencher endereço/dados de
  // cobrança e às vezes até cartão de novo — dados que o caminho nativo de
  // troca (updateSubscriptionPlan, que opera na assinatura já existente no
  // gateway) simplesmente descarta, nunca usa. `/api/checkout/init` agora
  // prevê isso ANTES do formulário aparecer (mesma condição exata que
  // /api/checkout aplica de verdade — ver isNativePlanSwitchEligible em
  // lib/gateways/index.ts), então o check acontece no mount do modal, não
  // no submit do Step 1.
  const [initializing, setInitializing] = useState(true)
  const [isNativePlanSwitch, setIsNativePlanSwitch] = useState(false)
  const [trocandoCartao, setTrocandoCartao] = useState(false)
  // Quem paga do exterior não informa CPF/CNPJ, CEP nem UF (decidido no servidor,
  // em /api/checkout/init). Sem resposta clara, mantém o formulário completo.
  const exigeDadosBrasil = gatewayConfig?.exigeDadosBrasil !== false

  // Billing data (step 1)
  const [name, setName] = useState(session?.user?.user_metadata?.full_name || '')
  const [doc, setDoc] = useState('')
  const [phone, setPhone] = useState('')

  // Billing Address
  const [cep, setCep] = useState('')
  const [street, setStreet] = useState('')
  const [addressNumber, setAddressNumber] = useState('')
  const [neighborhood, setNeighborhood] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')

  // Cartão da Asaas (step 2, só quando gatewayConfig.gateway === 'asaas') —
  // fica isolado do resto do state de billing acima de propósito: vai
  // direto pro fetch de /api/checkout/tokenize-card em handleAsaasCardSubmit,
  // nunca entra no payload de /api/checkout (ver TOKENIZED_GATEWAYS).
  const [cardHolderName, setCardHolderName] = useState('')
  const [cardNumber, setCardNumber] = useState('')
  const [cardExpMonth, setCardExpMonth] = useState('')
  const [cardExpYear, setCardExpYear] = useState('')
  const [cardCvv, setCardCvv] = useState('')
  const cartao = { cardHolderName, cardNumber, cardExpMonth, cardExpYear, cardCvv }
  const [tokenizing, setTokenizing] = useState(false)

  // Coupons
  const [couponCode, setCouponCode] = useState('')
  const [coupon, setCoupon] = useState<CupomAplicado | null>(null)
  const [couponError, setCouponError] = useState('')
  const [loadingCoupon, setLoadingCoupon] = useState(false)

  // Nome do plano localizado — mesmo padrão de fallback já usado em `ads`
  // (lang === 'es' && ad.title_es ? ad.title_es : ad.title_pt).
  const planName = (lang === 'es' && plan.name_es) ? plan.name_es : (plan.name_pt || plan.name)

  const resumo = montarResumo({ plan, planName, billingCycle, gatewayConfig, coupon, isNativePlanSwitch, lang, t })
  const { finalPrice, promoVenceu, displayCurrency, couponFixedUsdAmount, couponInapplicable, currencySymbol, credito, diferenca } = resumo

  // --- Idempotency nonce ---
  // BUG CORRIGIDO (validação do zero, 3ª rodada): antes era gerado dentro
  // do efeito que reage a `gatewayConfig`, que muda de referência sempre
  // que handleBillingSubmit roda de novo — inclusive num "← Voltar" +
  // reenviar dentro da MESMA sessão de checkout. Isso trocava o nonce de
  // idempotência no meio de um retry genuíno (ex.: resposta do servidor
  // perdida por timeout após já ter tido sucesso), abrindo uma janela
  // estreita pra aplicar a mesma troca de plano/proração duas vezes. Um
  // checkoutId por ABERTURA do modal (gerado uma vez, na montagem) é o
  // nonce certo — mesmo valor em qualquer retry dentro da mesma tentativa,
  // valor novo só quando o modal reabre de verdade.
  //
  // EXCEÇÃO (achado ao vivo no Pagar.me/Stripe, 03/out/2026): o servidor usa
  // este id como chave de idempotência do gateway (e da trava do checkout).
  // Depois de uma RECUSA DEFINITIVA (HTTP 402 — cartão recusado), repetir o
  // mesmo id devolve a mesma resposta em cache/lock e o usuário nunca
  // conseguiria tentar outro cartão sem fechar e reabrir o modal. Por isso o
  // 402 (e só ele) rotaciona o id; erros ambíguos (timeout/502) mantêm o
  // mesmo id de propósito, pra o retry ser deduplicado.
  const [checkoutId, setCheckoutId] = useState(() => crypto.randomUUID())

  // --- Checa de saída se esta troca vai cair no caminho nativo (sem
  // recoletar cartão/endereço) — precisa acontecer ANTES do usuário ver o
  // Step 1, não no submit dele, senão o formulário já teria aparecido. ---
  useEffect(() => {
    if (!session?.access_token) return
    let cancelled = false
    setInitializing(true)
    fetch('/api/checkout/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
      body: JSON.stringify({ planId: plan.id, billingCycle }),
    })
      .then(res => res.json().then(data => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return
        if (ok) {
          setGatewayConfig(data)
          setIsNativePlanSwitch(!!data.isNativePlanSwitch)
        } else {
          setError(data.error || t.errCheckoutInit)
        }
      })
      .catch(() => { if (!cancelled) setError(t.errUnexpected) })
      .finally(() => { if (!cancelled) setInitializing(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.access_token])

  // Depois de uma recusa, o SetupIntent da Stripe já está confirmado (e não
  // pode ser confirmado de novo com outro cartão): busca um novo no init,
  // silenciosamente (sem voltar ao estado "initializing"). Só o clientSecret
  // muda — o <Elements> remonta pela `key` e o SDK não é reinicializado.
  const renovarSetupIntent = async () => {
    if (!session?.access_token) return
    try {
      const res = await fetch('/api/checkout/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({ planId: plan.id, billingCycle }),
      })
      const data = await res.json()
      if (res.ok && data.clientSecret) setGatewayConfig(data)
    } catch {
      // sem rede: o usuário vê a mensagem de recusa e pode reabrir o modal
    }
  }

  // F06: relê o preço/moeda/promoção atuais do servidor (mesma rota do preview) e
  // atualiza o resumo, sem mexer em cartão/endereço já digitados.
  const atualizarPreco = async () => {
    if (!session?.access_token) return
    try {
      const res = await fetch('/api/checkout/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify({ planId: plan.id, billingCycle, ...(exigeDadosBrasil && documentoValido(doc) ? { doc } : {}) }),
      })
      const data = await res.json()
      if (res.ok) setGatewayConfig(data)
    } catch {
      // sem rede: o usuário já viu a mensagem com o novo valor
    }
  }

  const ocupado = loading || tokenizing
  const [trocaOcupada, setTrocaOcupada] = useState(false)
  const dialogRef = useJanela({ loading: ocupado, trocandoCartao, trocaOcupada, fecharTroca: () => setTrocandoCartao(false), onClose })
  usePreencherDoCadastro(session?.user?.id, { setName, setCity, setState, setDoc, setPhone, setCep, setStreet, setAddressNumber, setNeighborhood })

  // --- Initialize Gateway SDK ---
  // Depende só de gateway/chave (não do objeto inteiro): renovar o
  // clientSecret não pode recriar a instância do Stripe (o <Elements> avisa
  // e ignora troca da prop `stripe`).
  const gatewayName = gatewayConfig?.gateway
  const gatewayPublicKey = gatewayConfig?.publicKey
  useEffect(() => {
    if (gatewayName === 'stripe' && gatewayPublicKey) {
      setStripePromise(loadStripe(gatewayPublicKey))
    } else if (gatewayName === 'mercadopago' && gatewayPublicKey) {
      // GAP CORRIGIDO (auditoria completa de i18n, 2026-08-26/27): locale do
      // Brick do Mercado Pago vinha fixo em 'pt-BR' mesmo com tc_lang=es. O
      // SDK (@mercadopago/sdk-react) só aceita um conjunto fechado de
      // variantes regionais — es-AR é a mais comum pro público platino
      // (Argentina/Uruguai/Paraguai), mesma convenção já usada em
      // components/ads/AdCard.tsx pra Intl.NumberFormat/toLocaleDateString.
      initMercadoPago(gatewayPublicKey, { locale: lang === 'es' ? 'es-AR' : 'pt-BR' })
    }
  }, [gatewayName, gatewayPublicKey, lang])

  // --- Coupon ---
  // BUG CORRIGIDO (revisão de regras de negócio, 2026-08-25): lia a tabela
  // `coupons` direto com a anon key — parou de ser possível quando a RLS
  // virou admin-only (a policy antiga permitia qualquer autenticado
  // listar/criar cupom, inclusive de 100% off). O preview agora passa por
  // uma rota de servidor que faz a mesma checagem sem expor a tabela.
  const handleApplyCoupon = async () => {
    if (!couponCode) return
    setLoadingCoupon(true)
    setCouponError('')
    try {
      const res = await fetch('/api/checkout/validate-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: couponCode, billingCycle }),
      })
      const data = await res.json()
      if (!data.valid) {
        setCouponError(data.error || t.couponInvalid)
        setCoupon(null)
      } else {
        setCoupon({ code: couponCode.toUpperCase(), discount_type: data.discount_type, discount_value: data.discount_value, discount_value_usd: data.discount_value_usd })
      }
    } catch {
      setCouponError(t.couponError)
      setCoupon(null)
    }
    setLoadingCoupon(false)
  }

  // Código digitado sem tocar em "Aplicar" era ignorado e a pessoa pagava cheio.
  const cupomSemAplicar = () => {
    if (coupon || !couponCode.trim()) return false
    setCouponError(t.couponPending)
    document.getElementById('coupon')?.focus()
    return true
  }

  // --- Step 1: billing data ---
  // BUG CORRIGIDO (feature aprovada pelo usuário): chamava /api/checkout/init
  // aqui, no submit — agora essa chamada acontece no mount do modal (ver
  // useEffect acima), porque a decisão de MOSTRAR este formulário ou não já
  // depende do resultado dela (isNativePlanSwitch). Aqui só valida e avança.
  const handleBillingSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!gatewayConfig) {
      setError(t.errCheckoutInit)
      return
    }
    // Aviso do próprio site (o do navegador muda de aparelho para aparelho).
    const vazios = !exigeDadosBrasil ? [] : ([
      ['name', name, t.fullName], ['doc', doc, t.doc], ['phone', phone, t.phone], ['cep', cep, t.cep], ['street', street, t.street],
      ['num', addressNumber, t.number], ['neigh', neighborhood, t.neighborhood], ['city', city, t.city], ['state', state, t.state],
    ] as const).filter(([, valor]) => !valor.trim())
    if (vazios.length) {
      setError(`${t.errRequired} ${vazios.map(([, , rotulo]) => rotulo.replace(/ \(.*/, '')).join(', ')}.`)
      document.getElementById(`checkout-${vazios[0][0]}`)?.focus()
      return
    }
    if (exigeDadosBrasil && !documentoValido(doc)) {
      setError(t.errDocInvalid)
      return
    }
    if (exigeDadosBrasil && phone.replace(/\D/g, '').length < 10) {
      setError(t.errPhoneInvalid)
      return
    }
    if (cupomSemAplicar()) return
    setError('')
    // A promoção vale uma vez por CPF/CNPJ: confere antes de mostrar a tela do cartão.
    // Voltou e trocou o documento? Confere de novo, para o desconto poder reaparecer.
    if (exigeDadosBrasil && (gatewayConfig.promoAtiva || gatewayConfig.promoUsadaNoDocumento)) {
      setLoading(true)
      await atualizarPreco()
      setLoading(false)
    }
    setStep(2)
  }

  // --- Step 2: Unified checkout API caller ---
  const handleServerCheckout = async (paymentData: { gatewayToken?: string }) => {
    if (!session?.access_token) {
      setError(t.errNotLoggedIn)
      return
    }
    if (isNativePlanSwitch && cupomSemAplicar()) return
    setLoading(true)
    setError('')
    try {
      // BUG CORRIGIDO (feature aprovada pelo usuário): doc/phone/endereço
      // nunca são preenchidos na troca nativa entre planos pagos (o
      // formulário de cobrança é pulado de propósito — ver isNativePlanSwitch
      // acima) — validar como se fossem obrigatórios aqui travava a única
      // ação disponível nessa tela com "CPF ou CNPJ inválido" sempre.
      // /api/checkout já trata billingData/billingAddress como opcionais
      // (só usados pra criar uma assinatura NOVA, não pro caminho nativo).
      let docClean = ''
      let phoneClean = ''
      let billingAddress: Record<string, string> | undefined
      if (!isNativePlanSwitch && exigeDadosBrasil) {
        docClean = doc.replace(/\D/g, '')
        if (!documentoValido(docClean)) {
          throw new Error(t.errDocInvalid)
        }

        phoneClean = phone.replace(/\D/g, '')
        if (phoneClean.length < 10) {
          throw new Error(t.errPhoneInvalid)
        }

        billingAddress = {
          cep: cep.replace(/\D/g, ''),
          street,
          number: addressNumber,
          neighborhood,
          city,
          state
        }
      }

      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          checkoutId,
          planId: plan.id,
          billingCycle,
          paymentMethod,
          couponCode: coupon?.code || null,
          finalPrice,
          displayCurrency,
          primeiraCobranca: credito?.primeiraCobranca,
          ...(diferenca != null ? { diferenca } : {}),
          billingData: isNativePlanSwitch || !exigeDadosBrasil ? undefined : { name, doc: docClean, phone: phoneClean },
          billingAddress,
          ...paymentData
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        // 402 = recusa definitiva do gateway: id novo pro próximo cartão e,
        // na Stripe, um SetupIntent novo (o atual já foi confirmado).
        if (res.status === 402) {
          setCheckoutId(crypto.randomUUID())
          if (gatewayConfig?.gateway === 'stripe') await renovarSetupIntent()
        }
        // F06: o servidor cobraria MAIS do que esta tela mostrou (promoção
        // desligada, preço editado, moeda trocada...). Nada foi cobrado: recarrega o
        // preço atual do servidor para o resumo mostrar o valor novo e deixa o
        // usuário confirmar de novo (a mensagem do servidor já traz o novo valor).
        if (res.status === 409 && data.code === 'price_changed') {
          await atualizarPreco()
        }
        throw new Error(data.error || t.errCheckoutInit)
      }

      if (data.success) {
        if (data.checkoutUrl) {
          window.location.href = data.checkoutUrl
        } else {
          window.location.assign(localizedPath('/painel?subscribed=1', lang as 'pt' | 'es'))
        }
      } else {
        throw new Error(t.errSubscriptionFail)
      }
    } catch (err) {
      // Sem resposta não dá para saber se cobrou: manda conferir antes de repetir.
      setError(semConexao(err) ? t.errSemResposta : (err as Error).message || t.errUnexpected)
    } finally {
      setLoading(false)
    }
  }

  // Asaas: única gateway sem tokenização client-side (ver comentário em
  // TOKENIZED_GATEWAYS) — o cartão passa em claro só até
  // /api/checkout/tokenize-card, que devolve um token opaco e nunca
  // grava/loga PAN/CVV. Daqui em diante segue o mesmo caminho de
  // Stripe/MP: só o token chega em handleServerCheckout, nunca o cartão.
  const handleAsaasCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!session?.access_token) {
      setError(t.errNotLoggedIn)
      return
    }
    if (!cardHolderName || !cardNumber || !cardExpMonth || !cardExpYear || !cardCvv) {
      setError(t.errCardIncomplete)
      return
    }
    const errado = erroNoCartao({ numero: cardNumber, mes: cardExpMonth, ano: cardExpYear, cvv: cardCvv }, lang)
    if (errado) {
      setError(errado)
      return
    }
    setTokenizing(true)
    setError('')
    try {
      const endereco = { cep: cep.replace(/\D/g, ''), street, number: addressNumber, neighborhood, city, state }
      await handleServerCheckout({ gatewayToken: await tokenizarAsaas({ accessToken: session.access_token, cartao, endereco, doc, phone, erro: t.errCheckoutInit }) })
    } catch (err) {
      setError(semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : (err as Error).message || t.errUnexpected)
    } finally {
      setTokenizing(false)
    }
  }

  // Pagar.me: tokeniza DIRETO contra a API deles (só a public_key,
  // pagarme_pub_key em gatewayConfig.publicKey — mesmo par pub/secret do
  // fluxo já validado ao vivo em lib/gateways/pagarme.ts::createSubscription).
  // Igual ao Stripe/MP, nenhum dado de cartão passa pelo nosso servidor.
  const handlePagarmeCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!gatewayConfig?.publicKey) {
      setError(t.errCheckoutInit)
      return
    }
    if (!cardHolderName || !cardNumber || !cardExpMonth || !cardExpYear || !cardCvv) {
      setError(t.errCardIncomplete)
      return
    }
    const errado = erroNoCartao({ numero: cardNumber, mes: cardExpMonth, ano: cardExpYear, cvv: cardCvv }, lang)
    if (errado) {
      setError(errado)
      return
    }
    setTokenizing(true)
    setError('')
    try {
      await handleServerCheckout({ gatewayToken: await tokenizarPagarme(gatewayConfig.publicKey, cartao, t.pagarmeCardError) })
    } catch (err) {
      setError(semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : (err as Error).message || t.errUnexpected)
    } finally {
      setTokenizing(false)
    }
  }

  // BUG CORRIGIDO (validação do zero, 3ª rodada): o Brick de cartão do
  // Mercado Pago (CardPayment) recebia `initialization`/`onSubmit` como
  // literais inline — recriados em TODA re-renderização do modal. O SDK
  // (@mercadopago/sdk-react) usa esses props como dependência de efeito
  // por IDENTIDADE: uma re-renderização enquanto o Brick ainda está
  // inicializando (initBrick é assíncrono) podia disparar duas chamadas a
  // create() pro mesmo container, produzindo "Bricks.create: initialization
  // failed" de forma repetida — reproduzido de forma independente por 2
  // rodadas de validação. handleServerCheckout muda de identidade a cada
  // render (fecha sobre vários estados do formulário), então o callback do
  // Brick usa uma ref pra sempre chamar a versão mais recente sem forçar
  // o Brick a remontar.
  const handleServerCheckoutRef = useRef(handleServerCheckout)
  useEffect(() => { handleServerCheckoutRef.current = handleServerCheckout })

  const mpInitialization = useMemo(
    () => ({ amount: finalPrice, payer: { email: session?.user?.email } }),
    [finalPrice, session?.user?.email]
  )

  const handleMpSubmit = useCallback(async (formData: { token: string }) => {
    await handleServerCheckoutRef.current({ gatewayToken: formData.token })
  }, [])

  // Submissão para os métodos que não têm UI própria do gateway (PIX, Boleto).
  // Cartão em Stripe/Mercado Pago é enviado pelos componentes deles, que
  // devolvem um token — nenhum dado de cartão passa por aqui.
  const handleNativeCheckout = () => {
    if (paymentMethod === 'card' && !TOKENIZED_GATEWAYS.includes(gatewayConfig?.gateway || '') && !CUSTOM_FORM_GATEWAYS.includes(gatewayConfig?.gateway || '')) {
      setError(t.errCardUnavailable)
      return
    }
    if (paymentMethod === 'card') {
      // UI conduzida pelo Elements (Stripe) ou pelo Brick (Mercado Pago)
      return
    }
    handleServerCheckout({})
  }

  // Troca o cartão da assinatura atual e volta para a confirmação do plano.
  if (trocandoCartao) return <TrocarCartaoModal onClose={() => setTrocandoCartao(false)} onTrocado={() => setError('')} onOcupado={setTrocaOcupada} />

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
      background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(8px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 9999
    }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-modal-title"
        tabIndex={-1}
        style={{
        outline: 'none',
        background: '#ffffff', width: '100%', maxWidth: '500px',
        borderRadius: '20px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
        overflow: 'hidden', border: '1px solid rgba(0,0,0,0.1)', color: '#1e293b',
        maxHeight: '90vh', overflowY: 'auto'
      }}>
        {/* Header */}
        <div style={{
          padding: '1.5rem 2rem', borderBottom: '1px solid rgba(0,0,0,0.05)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: '#f8fafc', position: 'sticky', top: 0, zIndex: 1
        }}>
          <h3 id="checkout-modal-title" style={{ fontSize: '1.25rem', margin: 0, fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>💳</span> {t.title}
          </h3>
          <button onClick={onClose} disabled={ocupado} aria-label={t.close} style={{
            background: 'none', border: 'none', fontSize: '1.5rem', color: '#64748b',
            cursor: ocupado ? 'not-allowed' : 'pointer', width: '32px', height: '32px', display: 'flex',
            alignItems: 'center', justifyContent: 'center', borderRadius: '50%',
            opacity: ocupado ? 0.4 : 1
          }}>&times;</button>
        </div>

        <div style={{ padding: '2rem' }}>
          <ResumoDoPlano resumo={resumo} gatewayConfig={gatewayConfig} planName={planName} billingCycle={billingCycle} comDesconto={(!!coupon && !couponInapplicable) || promoVenceu} initializing={initializing} isNativePlanSwitch={isNativePlanSwitch} step={step} lang={lang} t={t} />

          {/* Coupon (step 1 normal, ou na confirmação de troca nativa) */}
          {!initializing && (isNativePlanSwitch || step === 1) && (
            <CampoCupom
              couponCode={couponCode} setCouponCode={setCouponCode} couponError={couponError} loadingCoupon={loadingCoupon} coupon={coupon} setCoupon={setCoupon} handleApplyCoupon={handleApplyCoupon} couponInapplicable={couponInapplicable} promoVenceu={promoVenceu} displayCurrency={displayCurrency} couponFixedUsdAmount={couponFixedUsdAmount} currencySymbol={currencySymbol} recorrente={finalPrice > 0 && !promoVenceu} lang={lang} t={t}
            />
          )}

          {/* Verificação inicial (prevê se esta troca vai cair no caminho
              nativo, antes de decidir mostrar o formulário de cobrança) */}
          {initializing ? (
            <div style={{ textAlign: 'center', padding: '2rem 0', color: '#64748b' }}>{t.checkingSwitch}</div>
          ) : isNativePlanSwitch ? (
            /* Troca nativa entre dois planos pagos: a forma de pagamento já
               cadastrada na assinatura atual é reaproveitada de verdade
               (updateSubscriptionPlan) — nem cartão nem endereço são
               recoletados. */
            <div>
              <p style={{ marginBottom: '1.5rem', fontSize: '0.9rem', color: '#475569' }}>
                {t.confirmSwitchDesc}
              </p>
              {error && (
                <div role="alert" style={{ color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px', fontSize: '0.875rem', marginBottom: '1rem' }}>
                  ⚠️ {error}
                </div>
              )}
              <button
                type="button"
                onClick={() => handleServerCheckout({})}
                disabled={loading}
                style={{
                  width: '100%', padding: '1rem', background: loading ? '#cbd5e1' : '#047857', color: '#ffffff',
                  border: 'none', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer'
                }}
              >
                {loading ? t.processing : t.confirmSwitchBtn}
              </button>
              <button
                type="button"
                onClick={() => setTrocandoCartao(true)}
                disabled={loading}
                style={{
                  width: '100%', marginTop: '.75rem', padding: '.85rem', background: '#fff', color: '#065f46',
                  border: '1px solid #065f46', borderRadius: '10px', fontSize: '1rem', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer'
                }}
              >
                {t.outroCartao}
              </button>
            </div>
          ) : step === 1 ? (
            <form onSubmit={handleBillingSubmit} noValidate>
              {exigeDadosBrasil && (
                <DadosDeCobranca
                  name={name} setName={setName} doc={doc} setDoc={setDoc} phone={phone} setPhone={setPhone} cep={cep} setCep={setCep} street={street} setStreet={setStreet} addressNumber={addressNumber} setAddressNumber={setAddressNumber} neighborhood={neighborhood} setNeighborhood={setNeighborhood} city={city} setCity={setCity} state={state} setState={setState} t={t}
                />
              )}

              {error && (
                <div role="alert" style={{ color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px', fontSize: '0.875rem', marginBottom: '1rem' }}>
                  ⚠️ {error}
                </div>
              )}

              <button type="submit" disabled={loading} style={{
                width: '100%', padding: '1rem', background: loading ? '#cbd5e1' : '#047857', color: '#ffffff',
                border: 'none', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer'
              }}>
                {loading ? t.initializing : t.continueToPayment}
              </button>
            </form>
          ) : (
            /* Step 2: Payment method & checkout */
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.75rem', marginBottom: '1.5rem' }}>
                <button
                  type="button"
                  style={{
                    padding: '0.85rem', borderRadius: '10px',
                    border: `2px solid #047857`,
                    background: '#f0fdf4',
                    color: '#065f46',
                    fontWeight: 700, fontSize: '0.85rem', cursor: 'default'
                  }}
                >
                  {t.cardOption}
                </button>
              </div>

              {paymentMethod === 'card' && gatewayConfig?.gateway === 'stripe' && stripePromise && gatewayConfig.clientSecret && (
                <div style={{ marginBottom: '1.5rem' }}>
                  {/* GAP CORRIGIDO (auditoria completa de i18n, 2026-08-26/27):
                      o SDK do Stripe (@stripe/stripe-js) aceita `locale` nas
                      options do Elements — sem ele, o PaymentElement usava
                      auto-detect do navegador, inconsistente com o idioma
                      escolhido no site (tc_lang). 'es-419' é a variante de
                      espanhol latino-americano do Stripe — mais adequada pro
                      público do Mercosul do que o 'es' genérico (Espanha). */}
                  <Elements key={gatewayConfig.clientSecret} stripe={stripePromise} options={{ clientSecret: gatewayConfig.clientSecret, locale: lang === 'es' ? 'es-419' : 'pt-BR' }}>
                    <StripeCartaoForm
                      lang={lang}
                      rotulo={credito ? t.creditConfirm : undefined}
                      onSuccess={(paymentMethodId) => handleServerCheckout({ gatewayToken: paymentMethodId })}
                      onError={setError}
                    />
                  </Elements>
                </div>
              )}

              {paymentMethod === 'card' && gatewayConfig?.gateway === 'mercadopago' && (
                <div style={{ marginBottom: '1.5rem' }}>
                  <CardPayment
                    initialization={mpInitialization}
                    onSubmit={handleMpSubmit}
                  />
                </div>
              )}

              {paymentMethod === 'card' && gatewayConfig?.gateway === 'asaas' && (
                <FormularioCartao
                  cardHolderName={cardHolderName} setCardHolderName={setCardHolderName} cardNumber={cardNumber} setCardNumber={setCardNumber} cardExpMonth={cardExpMonth} setCardExpMonth={setCardExpMonth} cardExpYear={cardExpYear} setCardExpYear={setCardExpYear} cardCvv={cardCvv} setCardCvv={setCardCvv} tokenizing={tokenizing} loading={loading} prefixo={''} credito={!!credito} onSubmit={handleAsaasCardSubmit} t={t}
                />
              )}

              {paymentMethod === 'card' && gatewayConfig?.gateway === 'pagarme' && (
                <FormularioCartao
                  cardHolderName={cardHolderName} setCardHolderName={setCardHolderName} cardNumber={cardNumber} setCardNumber={setCardNumber} cardExpMonth={cardExpMonth} setCardExpMonth={setCardExpMonth} cardExpYear={cardExpYear} setCardExpYear={setCardExpYear} cardCvv={cardCvv} setCardCvv={setCardCvv} tokenizing={tokenizing} loading={loading} prefixo={'pg-'} credito={!!credito} onSubmit={handlePagarmeCardSubmit} t={t}
                />
              )}

              {paymentMethod === 'card' && gatewayConfig && !TOKENIZED_GATEWAYS.includes(gatewayConfig.gateway) && !CUSTOM_FORM_GATEWAYS.includes(gatewayConfig.gateway) && (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '1.25rem', marginBottom: '1.5rem' }}>
                  <p style={{ fontWeight: 700, color: '#92400e', marginBottom: '0.5rem' }}>{t.cardUnavailableTitle}</p>
                  <p style={{ fontSize: '0.875rem', color: '#78350f', margin: 0 }}>
                    {t.cardUnavailableBody}
                  </p>
                </div>
              )}

              {error && (
                <div role="alert" style={{
                  color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca',
                  borderRadius: '10px', padding: '12px 16px', fontSize: '0.875rem', marginBottom: '1rem'
                }}>
                  ⚠️ {error}
                </div>
              )}

              {/* Botão padrão, escondido se for Stripe/MP (têm o próprio botão) ou Asaas (botão dentro do form de cartão acima) */}
              {!(paymentMethod === 'card' && (gatewayConfig?.gateway === 'stripe' || gatewayConfig?.gateway === 'mercadopago' || CUSTOM_FORM_GATEWAYS.includes(gatewayConfig?.gateway || ''))) && (
                <button
                  type="button"
                  onClick={handleNativeCheckout}
                  disabled={loading}
                  style={{
                    width: '100%', padding: '1rem',
                    background: loading ? '#cbd5e1' : '#047857', color: '#ffffff',
                    border: 'none', borderRadius: '10px', fontSize: '1.1rem', fontWeight: 600,
                    cursor: loading ? 'not-allowed' : 'pointer', transition: 'background 200ms'
                  }}
                >
                  {loading ? t.processing : t.goToCheckout}
                </button>
              )}

              <button type="button" onClick={() => setStep(1)} disabled={loading} style={{
                width: '100%', padding: '0.5rem', background: 'transparent', color: '#64748b',
                border: 'none', fontSize: '0.9rem', cursor: loading ? 'not-allowed' : 'pointer', marginTop: '0.5rem'
              }}>
                {t.back}
              </button>
            </div>
          )}

          {/* Security badges */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid rgba(0,0,0,0.05)' }}>
            {[t.sslBadge, t.pciBadge, t.secureBadge].map(badge => (
              <span key={badge} style={{ fontSize: '0.75rem', color: '#475569', fontWeight: 600 }}>{badge}</span>
            ))}
          </div>
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )
}
