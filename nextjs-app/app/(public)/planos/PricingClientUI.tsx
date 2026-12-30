'use client'

import React, { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getSupabase } from '@/lib/supabase'
import { useAuth } from '@/components/AuthProvider'
import { useLang } from '@/lib/idioma/lang-context'
import type { Lang } from '@/lib/constants'
import { getCurrencySymbol as sharedGetCurrencySymbol, formatCurrencyAmount } from '@/lib/currency'
import dynamic from 'next/dynamic'
// BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24): import
// estático antes trazia @stripe/stripe-js + @mercadopago/sdk-react pro
// bundle inicial de /planos mesmo pra quem só compara planos sem clicar em
// assinar — {selectedPlan && <CheckoutModal/>} só ESCONDE, não faz
// code-splitting. dynamic(..., {ssr:false}) baixa o módulo (e os 2 SDKs de
// pagamento) só quando o modal realmente abre, mesmo padrão já usado em
// components/RichTextEditor.tsx pro react-quill-new.
const carregarCheckout = () => import('@/components/ui/CheckoutModal')
const CheckoutModal = dynamic(carregarCheckout, { ssr: false })
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { showToast } from '@/lib/toast'
import { escapeJsonLd } from '@/lib/seguranca/json-ld'
import { planElegivelParaPromo } from '@/lib/pricing/first-cycle-promo'
import styles from './page.module.css'

export interface Plan {
  id: string
  name: string
  name_pt?: string
  name_es?: string
  description?: string
  description_es?: string
  price: number
  promotional_price?: number | null
  // GAP CORRIGIDO (RESOLVER PROBLEMA GEO-LOCALIZAÇÃO): já vinham do banco via
  // `...p` (app/(public)/planos/page.tsx faz um select sem `select=`
  // explícito, então toda coluna de plans volta, incluindo estas), só não
  // estavam tipadas nem usadas aqui — a página sempre mostrava R$,
  // independente de onde o visitante está.
  price_usd?: number | null
  promotional_price_usd?: number | null
  currency: string
  max_ads: number
  max_photos: number
  has_video: boolean
  has_banner: boolean
  highlight_count: number
  sort_order: number
  featuresList: string[]
  featuresListEs?: string[]
  tier: 'free' | 'pro' | 'premium' | string
}

// Strings desta página não existem no dicionário global I18N (lib/constants.ts)
// — seguem o mesmo padrão local já usado em components/ads/AdsSidebar.tsx em
// vez de poluir o dicionário compartilhado.
const TRANSLATIONS = {
  pt: {
    heroTitle: 'Compare e escolha seu plano',
    heroSubtitle: 'Venda mais nos classificados agro do Mercosul. Cancele quando quiser.',
    promoSubtitle: 'Metade do preço no primeiro mês, ou no primeiro ano se você escolher o anual. Uma vez por CPF ou CNPJ.',
    cancelNote: 'Cancele quando quiser, sem multa e sem fidelidade.',
    billingMonthly: 'Mensal',
    billingAnnual: 'Anual, 20% menos',
    billingGroup: 'Forma de cobrança',
    free: 'Grátis',
    forever: 'para sempre',
    perMonth: 'por mês',
    perYear: 'por ano',
    perMonthAnnual: 'por mês, pago por ano',
    firstMonth: 'no 1º mês',
    firstYear: 'por mês, no 1º ano',
    yes: 'Sim',
    no: 'Não',
    currentPlanBtn: 'Plano Atual',
    processing: 'Processando...',
    downgradeBtn: 'Voltar ao Grátis',
    startFreeBtn: 'Começar Grátis',
    subscribeBtn: 'Assinar',
    resubscribeBtn: 'Assinar de novo',
    descerMsg: (atual: string, novo: string) => `Ao trocar ${atual} por ${novo}, os limites do plano menor passam a valer na hora. Nada é cobrado agora e o preço menor vale a partir da próxima renovação.`,
    descerMsgComCobranca: (atual: string, novo: string) => `Ao trocar ${atual} por ${novo}, os limites do plano menor passam a valer na hora. Na próxima tela você vê o valor a pagar antes de confirmar.`,
    semInternet: 'Sem conexão com a internet. Confira o sinal e toque de novo.',
    freeAtEndBtn: 'Seu próximo plano',
    toAnnualBtn: 'Mudar para o anual',
    currentAnnualBtn: 'Seu plano é anual',
    cancelledBadge: 'Cancelado: ativo até o fim do período',
    compareTitle: 'Comparação Completa',
    colFeature: 'O que você recebe',
    rowAfter: 'Preço depois da oferta',
    rowFirstYearTotal: 'Total do 1º ano',
    rowYearTotal: 'Total do ano',
    rowActiveAds: 'Anúncios ativos',
    rowActiveAdsDesc: 'Quantos ficam no ar ao mesmo tempo',
    rowPhotos: 'Fotos por anúncio',
    rowVideo: 'Vídeo no anúncio',
    rowHighlights: 'Destaques',
    rowHighlightsDesc: 'Anúncios que aparecem antes dos outros',
    rowBanner: 'Banner no perfil',
    rowBannerDesc: 'Sua marca no topo da sua página',
    rowSupport: 'Suporte',
    rowAuction: 'Leilões',
    unlimited: 'Ilimitado',
    supportEmail: 'e-mail',
    plansLoadError: 'Não foi possível carregar os planos agora. Tente novamente em instantes.',
    plansEmpty: 'Nenhum plano disponível no momento.',
    faqTitle: 'Perguntas Frequentes',
    faqCancelQ: 'Como faço para cancelar minha assinatura?',
    faqCancelA: "Você pode cancelar a qualquer momento pelo seu painel, na aba 'Assinatura'. O acesso ao plano continua até o fim do período pago. Não há multa ou fidelidade.",
    faqChangeQ: 'Posso mudar de plano no meio do mês?',
    faqChangeA: 'Sim! Você pode mudar de plano a qualquer momento — a troca é aplicada imediatamente. Ao subir de plano, você não perde o que já pagou: conforme o meio de pagamento, você paga só a diferença agora ou o valor que resta do plano atual vira dias no plano novo, com a primeira cobrança quando eles acabarem. Ao descer para um plano menor, nada é cobrado agora e o preço menor vale a partir da próxima renovação, mas os limites do plano menor passam a valer na hora. Se você cancelar e assinar de novo antes do fim do período pago, os dias restantes também são aproveitados. Antes de confirmar, a tela mostra o valor e a data da cobrança.',
    faqPaymentQ: 'Quais formas de pagamento são aceitas?',
    faqPaymentA: 'Aceitamos cartão de crédito.',
    faqAdsQ: 'Meus anúncios somem se eu cancelar?',
    faqAdsA: 'Não. Seus anúncios continuam visíveis, mas o limite volta ao do plano Grátis (3 ativos). Os que excederem esse limite ficam pausados depois de um prazo de 7 dias, para você escolher quais manter.',
    confirmTitle: 'Confirmação',
    confirmDowngradeMsg: 'Tem certeza que deseja voltar para o plano Grátis? Você continua com acesso ao plano atual até o fim do período já pago.',
    sessionExpired: 'Sessão expirada. Faça login novamente.',
    downgradeErrorGeneric: 'Erro ao processar downgrade',
    downgradeSuccessDefault: 'Downgrade agendado — seu plano volta pro Grátis no fim do período já pago.',
    downgradeErrorUnexpected: 'Erro inesperado ao processar downgrade',
  },
  es: {
    heroTitle: 'Compara y elige tu plan',
    heroSubtitle: 'Vende más en los clasificados agro del Mercosur. Cancela cuando quieras.',
    promoSubtitle: 'Mitad de precio el primer mes, o el primer año si eliges el anual. Una vez por CPF o CNPJ.',
    cancelNote: 'Cancela cuando quieras, sin multa ni permanencia.',
    billingMonthly: 'Mensual',
    billingAnnual: 'Anual, 20% menos',
    billingGroup: 'Forma de cobro',
    free: 'Gratis',
    forever: 'para siempre',
    perMonth: 'por mes',
    perYear: 'por año',
    perMonthAnnual: 'por mes, pago anual',
    firstMonth: 'el 1.er mes',
    firstYear: 'por mes, el 1.er año',
    yes: 'Sí',
    no: 'No',
    currentPlanBtn: 'Plan Actual',
    processing: 'Procesando...',
    downgradeBtn: 'Volver al Gratis',
    startFreeBtn: 'Empezar Gratis',
    subscribeBtn: 'Elegir',
    resubscribeBtn: 'Elegir de nuevo',
    descerMsg: (atual: string, novo: string) => `Al cambiar ${atual} por ${novo}, los límites del plan menor rigen de inmediato. No se cobra nada ahora y el precio menor vale a partir de la próxima renovación.`,
    descerMsgComCobranca: (atual: string, novo: string) => `Al cambiar ${atual} por ${novo}, los límites del plan menor valen de inmediato. En la próxima pantalla ves el valor a pagar antes de confirmar.`,
    semInternet: 'Sin conexión a internet. Revisa la señal y toca de nuevo.',
    freeAtEndBtn: 'Tu próximo plan',
    toAnnualBtn: 'Cambiar al anual',
    currentAnnualBtn: 'Tu plan es anual',
    cancelledBadge: 'Cancelado: activo hasta el fin del período',
    compareTitle: 'Comparación Completa',
    colFeature: 'Lo que recibes',
    rowAfter: 'Precio después de la oferta',
    rowFirstYearTotal: 'Total del 1.er año',
    rowYearTotal: 'Total del año',
    rowActiveAds: 'Anuncios activos',
    rowActiveAdsDesc: 'Cuántos están publicados a la vez',
    rowPhotos: 'Fotos por anuncio',
    rowVideo: 'Video en el anuncio',
    rowHighlights: 'Destacados',
    rowHighlightsDesc: 'Anuncios que aparecen antes que los demás',
    rowBanner: 'Banner en el perfil',
    rowBannerDesc: 'Tu marca arriba de tu página',
    rowSupport: 'Soporte',
    rowAuction: 'Remates',
    unlimited: 'Ilimitado',
    supportEmail: 'email',
    plansLoadError: 'No fue posible cargar los planes ahora. Intentá de nuevo en unos instantes.',
    plansEmpty: 'Ningún plan disponible en este momento.',
    faqTitle: 'Preguntas Frecuentes',
    faqCancelQ: '¿Cómo hago para cancelar mi suscripción?',
    faqCancelA: "Puedes cancelar en cualquier momento desde tu panel, en la pestaña 'Suscripción'. El acceso al plan continúa hasta el final del período ya pagado. No hay multa ni permanencia.",
    faqChangeQ: '¿Puedo cambiar de plan a mitad de mes?',
    faqChangeA: '¡Sí! Puedes cambiar de plan en cualquier momento — el cambio se aplica de inmediato. Al subir de plan, no pierdes lo que ya pagaste: según el medio de pago, pagas solo la diferencia ahora o el valor que queda de tu plan actual se convierte en días del plan nuevo, con el primer cobro cuando se terminen. Al bajar a un plan menor, no se cobra nada ahora y el precio menor vale a partir de la próxima renovación, pero los límites del plan menor rigen de inmediato. Si cancelas y te suscribes de nuevo antes del fin del período pagado, los días restantes también se aprovechan. Antes de confirmar, la pantalla muestra el valor y la fecha del cobro.',
    faqPaymentQ: '¿Qué formas de pago se aceptan?',
    faqPaymentA: 'Aceptamos tarjeta de crédito.',
    faqAdsQ: '¿Mis anuncios desaparecen si cancelo?',
    faqAdsA: 'No. Tus anuncios siguen visibles, pero el límite vuelve al del plan Gratis (3 activos). Los que excedan ese límite quedan pausados después de un plazo de 7 días, para que elijas cuáles mantener.',
    confirmTitle: 'Confirmación',
    confirmDowngradeMsg: '¿Estás seguro de que deseas volver al plan Gratis? Seguirás con acceso a tu plan actual hasta el final del período ya pagado.',
    sessionExpired: 'Sesión expirada. Inicia sesión nuevamente.',
    downgradeErrorGeneric: 'Error al procesar el cambio de plan',
    downgradeSuccessDefault: 'Cambio de plan programado — tu plan vuelve a Gratis al final del período ya pagado.',
    downgradeErrorUnexpected: 'Error inesperado al procesar el cambio de plan',
  },
} as const

// BUG CORRIGIDO (validação do zero, rodada 6): variar o símbolo de moeda por
// locale via Intl.NumberFormat mostrava "BRL 160,00" em vez de "R$ 160,00"
// pra usuários em espanhol (es-AR não tem símbolo de BRL no CLDR) — ver
// lib/currency.ts para a explicação completa. Símbolo agora vem de mapa
// fixo; só o NÚMERO (separador decimal/milhar) varia por idioma.
function getCurrencySymbol(currency: string) {
  return sharedGetCurrencySymbol(currency)
}

function formatAmount(amount: number, lang: Lang) {
  return formatCurrencyAmount(amount, lang)
}

function FAQItem({ question, answer, id }: { question: string, answer: string, id: string }) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <div className={`${styles.faqItem} ${isOpen ? styles.faqItemOpen : ''}`}>
      <button
        className={styles.faqQ}
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-controls={`faq-answer-${id}`}
      >
        {question} <svg className={styles.faqArrow} viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" /></svg>
      </button>
      <div id={`faq-answer-${id}`} className={styles.faqA}>
        <div className={styles.faqAInner}>
          <p>{answer}</p>
        </div>
      </div>
    </div>
  )
}

export default function PricingClientUI({ initialPlans, plansError = false, promoPrimeiroCicloAtivo = false }: { initialPlans: Plan[]; plansError?: boolean; promoPrimeiroCicloAtivo?: boolean }) {
  const { confirm } = useConfirm()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { session } = useAuth()
  const { lang } = useLang()
  const t = TRANSLATIONS[lang]

  // F28 (auditoria 12/out/2026): a promoção é de aquisição (uma vez por usuário).
  // A vitrine é pública e igual para todos, mas quem já teve assinatura paga (ou já
  // é assinante) não a recebe no checkout -- anunciar "50% OFF" a essa pessoa era
  // promessa que o servidor não cumpre. Visitante anônimo continua vendo a promo.
  // Falha na consulta = mantém como estava (o checkout é a autoridade final).
  const [promoElegivel, setPromoElegivel] = useState(true)
  useEffect(() => {
    if (!session?.access_token) { setPromoElegivel(true); return }
    let cancelado = false
    fetch('/api/promo/elegibilidade', { headers: { Authorization: `Bearer ${session.access_token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelado && d && typeof d.elegivel === 'boolean') setPromoElegivel(d.elegivel) })
      .catch(() => {})
    return () => { cancelado = true }
  }, [session?.access_token])
  const promoVisivel = promoPrimeiroCicloAtivo && promoElegivel

  // BUG CORRIGIDO (auditoria de SEO, 2ª rodada — cobertura de dados
  // estruturados): esta página já tem 4 perguntas/respostas reais e
  // traduzidas (a seção FAQ mais abaixo), candidata óbvia a FAQPage —
  // nenhuma página do site tinha esse schema. Rich result de FAQ no
  // Google (quando elegível) ocupa mais espaço visual no resultado de
  // busca, aumentando CTR justo na página que fecha a assinatura.
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      { '@type': 'Question', name: t.faqCancelQ, acceptedAnswer: { '@type': 'Answer', text: t.faqCancelA } },
      { '@type': 'Question', name: t.faqChangeQ, acceptedAnswer: { '@type': 'Answer', text: t.faqChangeA } },
      { '@type': 'Question', name: t.faqPaymentQ, acceptedAnswer: { '@type': 'Answer', text: t.faqPaymentA } },
      { '@type': 'Question', name: t.faqAdsQ, acceptedAnswer: { '@type': 'Answer', text: t.faqAdsA } },
    ],
  }

  const [userPlanId, setUserPlanId] = useState<string | null>(null)
  // Assinatura que ainda renova (ativa ou em atraso). Sem ela, quem tem plano pago
  // cancelou e está usando os dias que restam: pode assinar de novo.
  const [assinaturaViva, setAssinaturaViva] = useState<{ ciclo: 'monthly' | 'annual'; emAtraso: boolean } | null>(null)
  const [assinaturaLida, setAssinaturaLida] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null)
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly')

  // GAP CORRIGIDO (RESOLVER PROBLEMA GEO-LOCALIZAÇÃO): a página é SSR/ISR
  // (page.tsx: `revalidate = 3600`) — o HTML é o MESMO pra todo visitante
  // dentro da janela de cache, então a moeda não pode ser decidida no
  // servidor sem desligar o cache. Detecção client-side, só por IP (sem
  // pedir permissão de GPS — preço não precisa de precisão de metros,
  // /api/geoip já é o mesmo provedor usado em outros pontos do app via
  // lib/hooks/useGeoLocation.ts). Default BRL: mesma regra seria usada mesmo que
  // o geoip falhasse (ver isNational em app/api/checkout/route.ts, que
  // também assume nacional quando o país não é conhecido) — visitante
  // brasileiro (a maioria) nunca vê flash de preço.
  const [displayCurrency, setDisplayCurrency] = useState<'BRL' | 'USD'>('BRL')

  useEffect(() => {
    let cancelled = false
    fetch(`/api/geoip?lang=${lang}`, { signal: AbortSignal.timeout(6000) })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (cancelled || !data?.countryCode) return
        if (data.countryCode.toUpperCase() !== 'BR') setDisplayCurrency('USD')
      })
      .catch(() => { /* mantém BRL — mesmo fallback seguro do checkout */ })
    return () => { cancelled = true }
  }, [lang])

  // Preço/moeda por plano pra exibição — mesma regra de useUsd em
  // app/api/checkout/init/route.ts (Stripe é o único gateway internacional,
  // mas aqui ainda nem se sabe o gateway; plan.price_usd cadastrado é o
  // sinal de que o plano TEM preço internacional definido pelo admin). Sem
  // price_usd, continua em BRL mesmo pra visitante fora do Brasil — igual ao
  // fallback já usado no checkout real.
  const priceFor = (p: Plan) => {
    const useUsd = displayCurrency === 'USD' && p.price_usd !== null && p.price_usd !== undefined
    return {
      currency: useUsd ? 'USD' : 'BRL',
      price: useUsd ? Number(p.price_usd) : Number(p.price),
      promo: useUsd
        ? (p.promotional_price_usd !== null && p.promotional_price_usd !== undefined ? Number(p.promotional_price_usd) : null)
        : (p.promotional_price !== null && p.promotional_price !== undefined ? Number(p.promotional_price) : null),
    }
  }

  useEffect(() => {
    async function fetchUserPlan() {
      if (session) {
        const sb = getSupabase()
        try {
          // BUG CRÍTICO CORRIGIDO (teste completo do site, 2026-08-24): o
          // badge "Plano Atual" nunca aparecia pra nenhum assinante real
          // porque lia profiles.plan_id — coluna que nenhum fluxo real de
          // ativação toca. O único lugar que grava plan_id de verdade
          // (app/api/webhooks/payments/route.ts, evento subscription.
          // activated/renewed) escreve em user_secrets.plan_id.
          const [{ data: secrets }, { data: viva, error: vivaErr }] = await Promise.all([
            sb.from('user_secrets').select('plan_id').eq('id', session.user.id).single(),
            sb.from('subscriptions').select('status, billing_cycle').eq('user_id', session.user.id)
              .in('status', ['active', 'past_due']).order('created_at', { ascending: false }).limit(1).maybeSingle(),
          ])
          if (secrets?.plan_id) {
            setUserPlanId(secrets.plan_id)
          }
          setAssinaturaViva(viva ? { ciclo: viva.billing_cycle === 'annual' ? 'annual' : 'monthly', emAtraso: viva.status === 'past_due' } : null)
          setAssinaturaLida(!vivaErr)
        } catch (err) {
          console.error('Erro ao buscar plano do usuário:', err)
        }
      }
    }
    fetchUserPlan()
  }, [session])

  useEffect(() => {
    // If redirected back from login with a plan intent
    const intentPlanId = searchParams?.get('plan_id')
    if (session && intentPlanId) {
      const planToResume = initialPlans.find(p => p.id === intentPlanId)
      if (planToResume && planToResume.price > 0) {
        if (searchParams?.get('ciclo') === 'annual') setBillingCycle('annual')
        carregarCheckout().then(() => setSelectedPlan(planToResume), () => showToast(TRANSLATIONS[lang].semInternet, 'error'))
      }
    }
  }, [session, searchParams, initialPlans])

  const [downgrading, setDowngrading] = useState(false)

  // A tela de pagamento é baixada só aqui. Sem internet ela não chega, e abrir
  // mesmo assim derrubava a página inteira.
  const abrirCheckout = async (plan: Plan) => {
    try {
      if (!navigator.onLine) throw new Error('offline')
      await carregarCheckout()
      setSelectedPlan(plan)
    } catch {
      showToast(t.semInternet, 'error')
    }
  }

  const handlePlanClick = async (plan: Plan) => {
    if (!navigator.onLine) { showToast(t.semInternet, 'error'); return }
    if (!session) {
      // BUG CORRIGIDO (varredura cruzada de cenários): LoginForm.tsx só lê
      // (e propaga de volta) o parâmetro redirect/next/redirectTo em si —
      // um plan_id como parâmetro IRMÃO (?redirect=/planos&plan_id=X) era
      // descartado no round-trip do login, então o efeito que reabre o
      // CheckoutModal automaticamente (searchParams.get('plan_id') acima)
      // nunca disparava: usuário deslogado clicava em "Assinar", logava, e
      // caía numa /planos pelada, precisando escolher o plano de novo.
      // Embutindo plan_id DENTRO do próprio valor de redirect (que
      // sobrevive ao round-trip) resolve sem precisar mudar LoginForm.tsx.
      router.push(`/login?redirect=${encodeURIComponent(`/planos?plan_id=${plan.id}${billingCycle === 'annual' ? '&ciclo=annual' : ''}`)}`)
      return
    }

    if (plan.price <= 0) {
      // BUG CORRIGIDO (revisão de regras de negócio, 2026-08-25): este botão
      // era um alert() dizendo "simulação" — nenhuma chamada de API, nada
      // persistido. "Fazer Downgrade" só aparece quando o usuário já tem
      // plan_id (assinatura paga real), e downgrade pro Grátis é
      // exatamente a mesma regra que já vale pra cancelar: acesso ao plano
      // pago continua até o fim do período já pago (cancel_at_period_end),
      // não perde na hora. Reaproveita a MESMA rota de cancelamento já
      // validada, em vez de duplicar a lógica.
      if (!(await confirm(t.confirmDowngradeMsg, t.confirmTitle))) return
      setDowngrading(true)
      try {
        const sb = getSupabase()
        const { data: { session: freshSession } } = await sb.auth.getSession()
        if (!freshSession?.access_token) throw new Error(t.sessionExpired)
        const res = await fetch('/api/subscriptions/cancel', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${freshSession.access_token}` },
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || t.downgradeErrorGeneric)
        alert(data.message || t.downgradeSuccessDefault)
        router.refresh()
      } catch (err: any) {
        alert(err.message || t.downgradeErrorUnexpected)
      } finally {
        setDowngrading(false)
      }
    } else {
      const atual = initialPlans.find(p => p.id === userPlanId)
      // Em atraso ou mudando de ciclo, o servidor cobra na hora (api/checkout).
      const semCobrancaAgora = assinaturaViva && !assinaturaViva.emAtraso && assinaturaViva.ciclo === billingCycle
      if (assinaturaViva && atual && atual.price > plan.price
        && !(await confirm((semCobrancaAgora ? t.descerMsg : t.descerMsgComCobranca)(atual.name, plan.name), t.confirmTitle))) return
      await abrirCheckout(plan)
    }
  }

  // GAP CORRIGIDO (auditoria completa de i18n, 2026-08-26/27): nome/descrição/
  // features vinham só da coluna _pt, mesmo com lang="es" — plans.name_es/
  // description_es/features_es já foram traduzidas e populadas pros 3 planos
  // reais (migration + script). Mesmo padrão de fallback já usado em `ads`
  // (lang === 'es' && ad.title_es ? ad.title_es : ad.title_pt).
  const planName = (p: Plan) => (lang === 'es' && p.name_es) ? p.name_es : (p.name_pt || p.name)
  const planFeatures = (p: Plan) => (lang === 'es' && p.featuresListEs && p.featuresListEs.length > 0) ? p.featuresListEs : p.featuresList

  const getSuporte = (p: Plan) => {
    const feats = planFeatures(p)
    if (!feats) return t.supportEmail
    const sup = feats.find(feat => feat.toLowerCase().includes('suporte') || feat.toLowerCase().includes('soporte'))
    // BUG CORRIGIDO (teste ao vivo em ES, auditoria completa de i18n): a
    // frase em espanhol popularizada por migration é "Soporte prioritario
    // POR WhatsApp" (com "por"), diferente do PT "Suporte prioritário
    // WhatsApp" (sem "por") — removendo só "Soporte prioritario" sobrava
    // "por WhatsApp" na coluna PRO da tabela. Padrões mais específicos
    // (com "por") precisam vir antes dos mais genéricos na cadeia.
    return sup ? sup
      .replace('Suporte prioritário por', '').replace('Suporte prioritário', '').replace('Suporte por', '').replace('Suporte', '')
      .replace('Soporte prioritario por', '').replace('Soporte prioritario', '').replace('Soporte por', '').replace('Soporte', '')
      .replace(/correo electr[oó]nico/i, 'email').trim() : t.supportEmail
  }

  // Preço de cada plano, já com o maior desconto entre o promocional do admin
  // (permanente) e os 50% do 1º ciclo (nunca somam). Arredonda a centavos como o servidor.
  const anual = billingCycle === 'annual'
  const centavos = (v: number) => Math.round(v * 100) / 100
  const precoDe = (p: Plan) => {
    const { currency, price, promo } = priceFor(p)
    const cadastrado = promo != null && promo > 0 && promo < price ? promo : price
    const metade = price > 0 && promoVisivel && planElegivelParaPromo(p.name) ? centavos(price * 0.5) : null
    const primeiroCiclo = metade != null && metade <= cadastrado
    const agora = primeiroCiclo ? metade : cadastrado
    const depois = primeiroCiclo ? price : cadastrado
    const doMes = (v: number) => (anual ? v * 0.8 : v)
    const dinheiro = (v: number) => `${getCurrencySymbol(currency)} ${formatAmount(v, lang)}`
    return {
      simbolo: getCurrencySymbol(currency),
      agora: formatAmount(doMes(agora), lang),
      riscado: !primeiroCiclo && cadastrado < price ? dinheiro(doMes(price)) : null,
      prazo: primeiroCiclo ? (anual ? t.firstYear : t.firstMonth) : (anual ? t.perMonthAnnual : t.perMonth),
      totalAno: dinheiro(agora * 0.8 * 12),
      depois: dinheiro(anual ? depois * 0.8 * 12 : depois),
    }
  }

  // Situação do plano para quem está vendo: decide o texto e se o botão fica ativo.
  const situacaoDe = (plan: Plan) => {
    const isFree = plan.price <= 0
    // user_secrets.plan_id só é gravado por pagamento: sem ele, a pessoa está no Grátis.
    const isCurrent = !!session && (userPlanId ? userPlanId === plan.id : isFree)
    const cancelado = isCurrent && !isFree && assinaturaLida && !assinaturaViva
    const mudarParaAnual = isCurrent && !isFree && assinaturaViva?.ciclo === 'monthly' && anual
    const pagarAtraso = isCurrent && !isFree && !!assinaturaViva?.emAtraso
    // Quem já cancelou vai para o Grátis no fim do período: não há o que pedir.
    const gratisAgendado = isFree && !!userPlanId && !isCurrent && assinaturaLida && !assinaturaViva
    const travado = gratisAgendado || (isCurrent && !cancelado && !mudarParaAnual && !pagarAtraso)
    const texto = gratisAgendado ? t.freeAtEndBtn
      : travado ? (!isFree && assinaturaViva?.ciclo === 'annual' && !anual ? t.currentAnnualBtn : t.currentPlanBtn)
      : (cancelado || pagarAtraso) ? t.resubscribeBtn
      : mudarParaAnual ? t.toAnnualBtn
      : isFree ? (userPlanId ? (downgrading ? t.processing : t.downgradeBtn) : t.startFreeBtn)
      : t.subscribeBtn
    return { cancelado, travado, texto }
  }

  const sim = <svg role="img" aria-label={t.yes} className={styles.sim} viewBox="0 0 18 18"><path d="M3.5 9.5 7.2 13 14.5 5" /></svg>
  const nao = <span className={styles.nao}>{t.no}</span>
  const temPromo = promoVisivel && initialPlans.some(p => p.price > 0 && planElegivelParaPromo(p.name))
  const cancelado = initialPlans.find(p => situacaoDe(p).cancelado)

  // O nome da coluna já é "Grátis": o preço mostra zero para não repetir a palavra.
  const zero = (p: Plan) => <span className={styles.dinheiro}>{precoDe(p).simbolo} 0</span>
  const linhas: { nome: string; explica?: string; valor: (p: Plan) => React.ReactNode }[] = [
    ...(anual ? [{ nome: temPromo ? t.rowFirstYearTotal : t.rowYearTotal, valor: (p: Plan) => p.price > 0 ? <span className={styles.dinheiro}>{precoDe(p).totalAno}</span> : zero(p) }] : []),
    ...(temPromo ? [{ nome: t.rowAfter, valor: (p: Plan) => p.price > 0 ? <><span className={styles.dinheiro}>{precoDe(p).depois}</span><span className={styles.unidade}>{anual ? t.perYear : t.perMonth}</span></> : zero(p) }] : []),
    { nome: t.rowActiveAds, explica: t.rowActiveAdsDesc, valor: p => p.max_ads >= 9999 ? t.unlimited : p.max_ads },
    { nome: t.rowPhotos, valor: p => p.max_photos },
    { nome: t.rowHighlights, explica: t.rowHighlightsDesc, valor: p => p.highlight_count > 0 ? p.highlight_count : nao },
    { nome: t.rowVideo, valor: p => p.has_video ? sim : nao },
    { nome: t.rowBanner, explica: t.rowBannerDesc, valor: p => p.has_banner ? sim : nao },
    // Item cadastrado no admin que nenhuma linha acima cobre ganha a sua.
    ...[...new Set(initialPlans.flatMap(p => planFeatures(p) || []))]
      .filter(f => !/v[ií]deo|banner|suporte|soporte/i.test(f))
      .map(f => ({ nome: f, valor: (p: Plan) => (planFeatures(p) || []).includes(f) ? sim : nao })),
    { nome: t.rowAuction, valor: () => sim },
    { nome: t.rowSupport, valor: p => <span className={styles.suporte}>{getSuporte(p)}</span> },
  ]

  return (
    <>
      <div className={`container ${styles.pagina}`}>
        <div className={styles.topo}>
          <div className={styles.titulo}>
            <h1>{t.heroTitle}</h1>
            <p>{temPromo ? t.promoSubtitle : t.heroSubtitle}</p>
          </div>
          <div role="group" aria-label={t.billingGroup} className={styles.ciclo}>
            <button type="button" aria-pressed={!anual} onClick={() => setBillingCycle('monthly')}>{t.billingMonthly}</button>
            <button type="button" aria-pressed={anual} onClick={() => setBillingCycle('annual')}>{t.billingAnnual}</button>
          </div>
        </div>

        {/* Falha na busca e tabela vazia precisam de explicação, não de um quadro em branco. */}
        {plansError ? (
          <p className={styles.aviso}>{t.plansLoadError}</p>
        ) : initialPlans.length === 0 ? (
          <p className={styles.aviso}>{t.plansEmpty}</p>
        ) : (
          <>
            {cancelado && <p className={styles.cancelado}><strong>{planName(cancelado)}.</strong> {t.cancelledBadge}</p>}
            <div className={styles.rolagem}>
              <table className={styles.quadro} style={initialPlans.length > 3 ? { minWidth: `${12 + initialPlans.length * 7}rem` } : undefined}>
                <caption className={styles.oculto}>{t.compareTitle}</caption>
                <thead>
                  <tr>
                    <th scope="col" className={styles.canto}>{t.colFeature}</th>
                    {initialPlans.map(plan => {
                      const { travado, texto } = situacaoDe(plan)
                      const preco = plan.price > 0 ? precoDe(plan) : null
                      return (
                        <th key={plan.id} scope="col" className={plan.sort_order === 2 ? styles.realce : undefined}>
                          <div className={styles.plano}>
                            <span className={styles.nome}>{planName(plan)}</span>
                            <span className={styles.preco}>
                              {preco?.riscado && <s>{preco.riscado}</s>}
                              {preco ? <><small>{preco.simbolo}</small> {preco.agora}</> : <><small>{precoDe(plan).simbolo}</small> 0</>}
                            </span>
                            <span className={styles.prazo}>{preco ? preco.prazo : t.forever}</span>
                            <button type="button" aria-label={`${texto}: ${planName(plan)}`} disabled={travado || downgrading} onClick={() => handlePlanClick(plan)}>
                              {texto}
                            </button>
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map(l => (
                    <tr key={l.nome}>
                      <th scope="row">{l.nome}{l.explica && <span className={styles.explica}>{l.explica}</span>}</th>
                      {initialPlans.map(p => <td key={p.id} className={p.sort_order === 2 ? styles.realce : undefined}>{l.valor(p)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.rodape}>{t.cancelNote}</p>
          </>
        )}

        <section className={styles.faqSection}>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: escapeJsonLd(faqJsonLd) }}
          />
          <h2>{t.faqTitle}</h2>
          <div>
            <FAQItem id="cancelamento" question={t.faqCancelQ} answer={t.faqCancelA} />
            <FAQItem id="mudanca-plano" question={t.faqChangeQ} answer={t.faqChangeA} />
            <FAQItem id="pagamento" question={t.faqPaymentQ} answer={t.faqPaymentA} />
            <FAQItem id="anuncios-cancelamento" question={t.faqAdsQ} answer={t.faqAdsA} />
          </div>
        </section>
      </div>

      {selectedPlan && (
        <CheckoutModal
          plan={selectedPlan}
          billingCycle={billingCycle}
          onClose={() => setSelectedPlan(null)}
        />
      )}
    </>
  )
}
