import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { desceDeNivel, fracaoRestante, renovacaoEmCurso, sobeDeNivel, voltaAoPlanoEmUso } from '@/lib/pricing/diferenca-de-plano'
import { NextResponse } from 'next/server'
import { esperaLiberacao } from '@/lib/contas/desistencias-repetidas'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { selectGateway, isNativePlanSwitchEligible } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { resolveCountryCode } from '@/lib/local/geoip'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { planElegivelParaPromo, promoValeNaSubida } from '@/lib/pricing/first-cycle-promo'
import { renovacaoJaCobrada } from '@/lib/gateways/renovacao-ja-cobrada'
import { buscarCredito, emCredito, gratisPorCupom } from '@/lib/gateways/credito'
import { moedaDaCompra } from '@/lib/gateways/moeda-da-assinatura'
import { documentoJaConsumiuPromo, impressaoDoDocumento, usuarioJaConsumiuPromo } from '@/lib/pricing/promo-elegibilidade'
import { documentoValido } from '@/lib/contas/documento'

// Toda mensagem de erro desta rota voltava em português (ou em inglês, no caso da auth) regardless do
// idioma ativo — `country`, que decide se o fluxo Stripe é alcançado, é editável pelo próprio usuário
// no perfil, então isto é facilmente alcançável por qualquer usuário em espanhol.
const ERRORS = {
  pt: {
    missingAuth: 'Cabeçalho de autorização ausente.',
    desistenciaEmAnalise: 'Você desistiu de duas ou mais assinaturas nos últimos 12 meses. Para assinar de novo, nossa equipe precisa aprovar. Já recebemos o seu pedido e avisaremos por e-mail. Nada foi cobrado.',
    semPrecoNaMoeda: 'Sua assinatura atual foi paga em dólar e este plano não tem preço em dólar. Para não perder o tempo já pago, troque quando ela terminar ou escreva para contato@tauzeclass.com.br.',
    unauthorized: 'Não autorizado.',
    tooManyAttempts: 'Muitas tentativas. Aguarde um momento.',
    stripeNotConfigured: 'Stripe não configurado.',
    mpNotConfigured: 'Mercado Pago não configurado.',
    pagarmeNotConfigured: 'Pagar.me não configurado.',
    stripeInitFailed: 'Não foi possível iniciar o checkout no momento. Tente novamente ou contate o suporte.',
    internal: 'Erro interno. Tente novamente.',
    renewalInProgress: 'A renovação do seu plano está sendo processada agora. Aguarde alguns minutos e tente trocar de novo. Nada foi cobrado por esta troca.',
    annualToMonthlyBlocked: 'Para mudar de plano anual para mensal, cancele a assinatura atual e contrate novamente quando o período anual terminar. Assim você não perde o período já pago.',
  },
  es: {
    missingAuth: 'Falta el encabezado de autorización.',
    desistenciaEmAnalise: 'Desististe de dos o más suscripciones en los últimos 12 meses. Para suscribirte de nuevo, nuestro equipo debe aprobarlo. Ya recibimos tu pedido y te avisaremos por correo. No se cobró nada.',
    semPrecoNaMoeda: 'Tu suscripción actual se pagó en dólares y este plan no tiene precio en dólares. Para no perder el tiempo ya pagado, cambia cuando termine o escribe a contato@tauzeclass.com.br.',
    unauthorized: 'No autorizado.',
    tooManyAttempts: 'Demasiados intentos. Espera un momento.',
    stripeNotConfigured: 'Stripe no está configurado.',
    mpNotConfigured: 'Mercado Pago no está configurado.',
    pagarmeNotConfigured: 'Pagar.me no está configurado.',
    stripeInitFailed: 'No se pudo iniciar el checkout en este momento. Inténtalo de nuevo o contacta al soporte.',
    internal: 'Error interno. Inténtalo de nuevo.',
    renewalInProgress: 'La renovación de tu plan se está procesando ahora. Espera unos minutos e intenta cambiar de nuevo. No se cobró nada por este cambio.',
    annualToMonthlyBlocked: 'Para cambiar de un plan anual a uno mensual, cancela la suscripción actual y contrata de nuevo cuando termine el período anual. Así no pierdes el período ya pagado.',
  },
} as const

export async function POST(req: Request) {
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return NextResponse.json({ error: tx.missingAuth }, { status: 401 })
    }
    const token = authHeader.replace('Bearer ', '')

    // planId/billingCycle são opcionais — CheckoutModal os envia pra esta rota poder prever se a troca
    // vai cair no caminho nativo (updateSubscriptionPlan, sem coletar cartão/endereço de novo) antes
    // mesmo do usuário ver o formulário. Corpo vazio (chamador antigo, ou assinatura nova sem plano
    // ainda selecionado) mantém o comportamento de sempre.
    let planId: string | undefined
    let billingCycle: 'monthly' | 'annual' | undefined
    let doc = ''
    try {
      const body = await lerJsonLimitado(req)
      planId = body?.planId
      billingCycle = body?.billingCycle === 'annual' ? 'annual' : 'monthly'
      if (typeof body?.doc === 'string') doc = body.doc.slice(0, 30)
    } catch {
      // sem corpo — segue sem previsão de troca nativa
    }

    const supabase = createAdminClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) {
      return NextResponse.json({ error: tx.unauthorized }, { status: 401 })
    }

    // Esta rota não tinha rate limit, diferente de TODOS os irmãos da família checkout — explorável de
    // forma concreta: `country` é auto-editável pelo usuário (allowlist de self-update de profiles), e
    // setar `country='US'` faz o branch Stripe criar um SetupIntent real na API deles a cada chamada,
    // sem teto.
    const permitido = await dentroDoLimiteFallback({
      bucket: `checkout_init_${user.id}`,
      limit: 10,
      logPrefix: 'checkout-init',
    })
    if (!permitido) {
      return NextResponse.json({ error: tx.tooManyAttempts }, { status: 429 })
    }

    const { data: profile } = await supabase.from('profiles').select('country').eq('id', user.id).single()
    // Mesma correção de app/api/checkout/route.ts — precisa ser EXATAMENTE a mesma fonte de país que a
    // cobrança real usa, senão esta pré-visualização mostra um valor que /api/checkout não vai honrar.
    // profiles.country (auto-editável) só entra como fallback se os 2 provedores de geoip falharem
    // juntos.
    const ipCountryCode = await resolveCountryCode(req.headers)
    const userCountry = ipCountryCode || profile?.country || undefined

    const settings = await getSettings(supabase)
    const nationalDefault = settings['gateway_nacional_padrao'] || 'mercadopago'
    const internationalDefault = settings['gateway_internacional_padrao'] || 'stripe'

    let gatewayName = selectGateway(userCountry, nationalDefault, internationalDefault)

    // --- Preço/moeda de exibição — precisa ser EXATAMENTE o que
    // /api/checkout vai cobrar de verdade, senão o modal mostra um valor e
    // cobra outro. Mesma regra de app/api/checkout/route.ts: Stripe +
    // usuário internacional + price_usd cadastrado (admin → Planos) usa
    // USD; qualquer outro caso usa BRL (comportamento anterior).
    let isNational = !userCountry || userCountry.toUpperCase() === 'BR' || userCountry.toUpperCase() === 'BRASIL'
    let displayCurrency = 'BRL'
    let unitPrice: number | null = null
    // CheckoutModal. tsx chama a MESMA calcularPrecoComMaiorDesconto (ver comentário abaixo) usando
    // `unitPrice` como basePrice -- só que unitPrice já reflete promotional_price quando configurado,
    // o que reproduziria no preview do cliente o EXATO bug de composição corrigido em
    // /api/checkout/route.ts (os 50% da promo automática têm que competir com promotional_price via
    // Math.min, nunca somar). fullPrice é o preço cheio do plano (mensal, sem ajuste de ciclo -- o
    // mesmo ajuste ×0.8×12 que o cliente já aplica em unitPrice é aplicado a este valor também, do
    // lado do cliente).
    let fullPrice: number | null = null

    // --- Previsão de troca nativa de plano (sem coupon — ver comentário em
    // isNativePlanSwitchEligible: ignorar coupon aqui é seguro nas duas
    // direções, só pode fazer a previsão ser conservadora demais, nunca
    // prometer um "pula o formulário" que /api/checkout não vai honrar). ---
    let isNativePlanSwitch = false
    // Promoção "50% OFF no primeiro ciclo": exposta aqui só como um booleano
    // (ativa E o plano é elegível) — o cálculo do preço final com maior
    // desconto (cupom vs. promo) é feito pela MESMA função pura em
    // CheckoutModal.tsx (lib/pricing/first-cycle-promo.ts), pra nunca
    // divergir do que /api/checkout realmente cobra. Só vale pra assinatura
    // nova (mesma regra do servidor); troca de plano nunca ativa a promo.
    let promoAtiva = false
    let promoUsadaNoDocumento = false
    let promoNaSubida = false
    let planoMenor = false
    let descidaEm: string | null = null
    let pagoNoCiclo = 0
    let fracao = 0
    let cobraDiferenca = false
    // Stripe: ela mesma cobra a diferença; aqui só se avisa. valor null = não deu para prever.
    let cobrancaHoje: { valor: number | null; preco: number; precoAtual: number } | null = null
    let credito: { dias: number; planoOrigem: string; primeiraCobranca: string } | null = null
    // Os mesmos dias, sem a promoção: valem quando um cupom toma o lugar dela.
    let creditoComCupom: { dias: number; planoOrigem: string; primeiraCobranca: string } | null = null
    if (planId) {
      const { data: plan } = await supabase.from('plans').select('id, name, price, promotional_price, price_usd, promotional_price_usd').eq('id', planId).eq('is_active', true).single()

      if (plan) {
        // Mesma regra de /api/checkout: quem tem tempo pago fica na moeda em que pagou.
        const moeda = await moedaDaCompra(supabase, user.id, { gatewayName, isNational, plan })
        if (moeda.semPrecoNaMoeda) return NextResponse.json({ error: tx.semPrecoNaMoeda }, { status: 409 })
        const useUsd = moeda.useUsd
        gatewayName = moeda.gatewayName
        isNational = moeda.isNational
        displayCurrency = useUsd ? 'USD' : 'BRL'
        unitPrice = useUsd
          ? (plan.promotional_price_usd !== null && plan.promotional_price_usd !== undefined ? Number(plan.promotional_price_usd) : Number(plan.price_usd))
          : (plan.promotional_price !== null && plan.promotional_price !== undefined ? Number(plan.promotional_price) : Number(plan.price))
        fullPrice = useUsd ? Number(plan.price_usd) : Number(plan.price)

        // Esta query só olhava status='active', diferente de /api/checkout (que usa
        // ['active','past_due'] desde 2026-09-24, mesmo motivo já documentado lá) — uma assinatura
        // past_due fazia esta preview tratar erroneamente como "assinatura nova" (isPlanSwitch=false)
        // quando o checkout real trataria como troca de plano, incluindo divergir se a promoção
        // automática se aplicaria ou não.
        const { data: existingActiveSub } = await supabase
          .from('subscriptions')
          .select('status, gateway, id, gateway_subscription_id, plan, price, paid_price, promo_full_price, currency, billing_cycle, current_period_end, credit_until')
          .eq('user_id', user.id)
          .in('status', ['active', 'past_due'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (!existingActiveSub && await esperaLiberacao(supabase, user.id, documentoValido(doc) ? impressaoDoDocumento(doc, settings) : null)) {
          return NextResponse.json({ error: tx.desistenciaEmAnalise }, { status: 409 })
        }

        const isPlanSwitch = !!(existingActiveSub && (existingActiveSub.plan !== plan.name || existingActiveSub.billing_cycle !== billingCycle))

        // F101: /api/checkout bloqueia anual -> mensal no Pagar.me e no Mercado Pago (409), mas o
        // preview não avisava: o usuário preenchia cartão, CPF e endereço para só então receber o
        // erro. Mesma regra, agora antes do formulário.
        if (isPlanSwitch && existingActiveSub!.billing_cycle === 'annual' && billingCycle === 'monthly') {
          return NextResponse.json({ error: tx.annualToMonthlyBlocked }, { status: 409 })
        }
        if (isPlanSwitch && (renovacaoEmCurso(existingActiveSub) || await renovacaoJaCobrada(settings, existingActiveSub))) return NextResponse.json({ error: tx.renewalInProgress }, { status: 409 })

        // Pelo preço de tabela: o da assinatura pode estar com a promoção do 1º ciclo.
        if (isPlanSwitch && existingActiveSub!.plan !== plan.name) {
          const { data: atual } = await supabase.from('plans').select('price').eq('name', existingActiveSub!.plan).limit(1).maybeSingle()
          planoMenor = !!atual && Number(plan.price) < Number(atual.price)
        }

        promoNaSubida = isPlanSwitch && promoValeNaSubida(existingActiveSub, { plano: plan.name, ciclo: billingCycle === 'annual' ? 'annual' : 'monthly', moeda: displayCurrency, promoLigada: settings['promo_primeiro_ciclo_ativo'] === '1' })

        if (isPlanSwitch) {
          let finalPrice = unitPrice
          if (billingCycle === 'annual') finalPrice = (finalPrice * 0.8) * 12
          const { data: acesso, error: acessoErr } = await supabase.from('user_secrets').select('plan').eq('id', user.id).maybeSingle()
          if (acessoErr) throw new Error(`falha ao ler o plano em uso: ${acessoErr.message}`)
          const volta = existingActiveSub!.billing_cycle === billingCycle && voltaAoPlanoEmUso(plan.name, existingActiveSub!.plan, acesso?.plan)
          const desce = desceDeNivel(plan.name, existingActiveSub!.plan)

          // Em atraso, o checkout cria uma assinatura nova e precisa de outro cartão.
          isNativePlanSwitch = existingActiveSub!.status !== 'past_due' && isNativePlanSwitchEligible({
            existingSubGateway: existingActiveSub!.gateway,
            existingSubGatewayId: existingActiveSub!.gateway_subscription_id,
            existingSubPrice: existingActiveSub!.price,
            existingSubCurrency: existingActiveSub!.currency,
            existingSubEmCredito: emCredito(existingActiveSub),
            existingSubPaidPrice: existingActiveSub!.paid_price,
            existingSubBillingCycle: existingActiveSub!.billing_cycle,
            targetBillingCycle: billingCycle,
            targetGatewayName: gatewayName,
            targetCurrency: displayCurrency,
            finalPrice,
            planoMenor: desce || volta,
          }) && (!promoNaSubida || gatewayName === 'pagarme')
          if (isNativePlanSwitch && desce) descidaEm = existingActiveSub!.current_period_end
          // Nada a cobrar hoje: a tela mostra diferença zero e o preço das próximas cobranças.
          if (isNativePlanSwitch && volta) cobraDiferenca = true
          if (isNativePlanSwitch && !desce && !volta) {
            // A tela faz a mesma conta de /api/checkout, porque o cupom só existe lá.
            pagoNoCiclo = Number(existingActiveSub!.paid_price ?? existingActiveSub!.price ?? 0)
            fracao = fracaoRestante(existingActiveSub!.current_period_end, billingCycle === 'annual' ? 'annual' : 'monthly')
            cobraDiferenca = gatewayName === 'pagarme'
            const precoAtual = Number(existingActiveSub!.price ?? 0)
            if (gatewayName === 'stripe' && finalPrice > precoAtual) {
              const adapter = montarAdapter(settings, 'stripe')
              const valor = await adapter?.previsaoDaTroca?.(existingActiveSub!.gateway_subscription_id!, { price: finalPrice, billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly', currency: displayCurrency }) ?? null
              cobrancaHoje = { valor, preco: finalPrice, precoAtual }
            }
          }
        }

        // Mesma conta de /api/checkout: dias já pagos do plano anterior viram dias
        // deste, e a primeira cobrança fica para quando acabarem.
        if (!isNativePlanSwitch && (gatewayName === 'stripe' || gatewayName === 'pagarme')) {
          const { data: acesso, error: acessoErr } = await supabase.from('user_secrets').select('plan').eq('id', user.id).maybeSingle()
          if (acessoErr) throw new Error(`falha ao ler o plano em uso: ${acessoErr.message}`)
          const menor = desceDeNivel(plan.name, acesso?.plan)
          const buscar = (comPromo: boolean) => buscarCredito(supabase, user.id, {
            nome: plan.name, ciclo: billingCycle === 'annual' ? 'annual' : 'monthly', moeda: displayCurrency,
            preco: (comPromo ? Math.min(unitPrice!, fullPrice! * 0.5) : unitPrice!) * (billingCycle === 'annual' ? 0.8 * 12 : 1),
            semSubir: !sobeDeNivel(plan.name, acesso?.plan),
            continuaGratis: gratisPorCupom(existingActiveSub, plan.name),
          }, existingActiveSub?.id)
          const c = await buscar(promoNaSubida)
          const paraTela = (x: typeof c) => x && { dias: x.dias, planoOrigem: x.planoOrigem, primeiraCobranca: x.ate.toISOString() }
          credito = paraTela(c)
          creditoComCupom = promoNaSubida ? paraTela(await buscar(false)) : credito
          if (c && menor) descidaEm = c.ate.toISOString()
        }

        promoAtiva = !existingActiveSub && settings['promo_primeiro_ciclo_ativo'] === '1' && planElegivelParaPromo(plan.name)
        // F01: a promoção vale uma vez por usuário (mesma regra de /api/checkout) --
        // o preview não pode prometer 50% a quem o checkout vai cobrar cheio.
        if (promoAtiva && await usuarioJaConsumiuPromo(supabase, user.id)) promoAtiva = false
        // A tela manda o CPF/CNPJ assim que ele é digitado, para mostrar já o valor certo.
        if (promoAtiva && documentoValido(doc) && await documentoJaConsumiuPromo(supabase, impressaoDoDocumento(doc, settings))) {
          promoAtiva = false
          promoUsadaNoDocumento = true
        }
      }
    }

    let publicKey = ''
    let clientSecret = ''

    // Troca nativa não precisa de cartão novo (updateSubscriptionPlan opera
    // na assinatura já existente no gateway) — pula o SetupIntent/chave
    // pública por completo. Evita uma chamada à Stripe à toa e, mais
    // importante, evita bloquear uma troca elegível por um erro transitório
    // de configuração de cartão que nem seria usado.
    if (!isNativePlanSwitch && gatewayName === 'stripe') {
      const secretKey = settings['stripe_secret_key']
      // A página de admin (app/(admin)/admin/configuracoes) salva a chave publicável em
      // 'stripe_pub_key' — era essa a linha que já existia preenchida em produção. Esta rota lia
      // 'stripe_public_key', um nome diferente, sempre undefined. Resultado: secretKey vinha certo mas
      // publicKey ficava sempre vazio, e a condição abaixo devolvia 503 em toda tentativa de checkout
      // via Stripe — mesmo com as duas chaves corretamente configuradas no admin. Mercado Pago
      // (mp_public_key) e Pagar.me (pagarme_pub_key) não tinham essa divergência entre o nome salvo e
      // o nome lido.
      publicKey = settings['stripe_pub_key'] || ''
      if (!secretKey || !publicKey) {
        return NextResponse.json({ error: tx.stripeNotConfigured }, { status: 503 })
      }
      
      // Create SetupIntent for Stripe Elements
      const siParams = new URLSearchParams()
      siParams.append('usage', 'off_session')
      
      const siRes = await fetch('https://api.stripe.com/v1/setup_intents', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: siParams.toString()
      })

      if (!siRes.ok) {
        // O corpo cru da resposta de erro da Stripe (pode incluir request_log_url e detalhe interno)
        // ia direto pro client via err.message no catch externo — pior ainda, `country` (que decide se
        // cai neste branch Stripe) é editável pelo próprio usuário no perfil, então não precisa nem
        // forjar requisição pra alcançar esse caminho. Loga o detalhe completo só no servidor; devolve
        // mensagem genérica.
        console.error('[Checkout Init] Stripe setup_intents falhou:', await siRes.text())
        return NextResponse.json({ error: tx.stripeInitFailed }, { status: 502 })
      }
      const setupIntent = await siRes.json()
      clientSecret = setupIntent.client_secret
    } else if (!isNativePlanSwitch && gatewayName === 'mercadopago') {
      publicKey = settings['mp_public_key'] || ''
      if (!publicKey) {
        return NextResponse.json({ error: tx.mpNotConfigured }, { status: 503 })
      }
    } else if (!isNativePlanSwitch && gatewayName === 'pagarme') {
      // Sem SDK client-side com iframe (como Stripe Elements/MP Bricks) — o
      // CheckoutModal usa esta chave pública pra chamar POST
      // core/v5/tokens?appId=... direto do navegador (ver pagarme.ts::
      // createSubscription). Nenhum dado de cartão passa por este servidor.
      publicKey = settings['pagarme_pub_key'] || ''
      if (!publicKey) {
        return NextResponse.json({ error: tx.pagarmeNotConfigured }, { status: 503 })
      }
    }

    return NextResponse.json({
      gateway: gatewayName,
      publicKey,
      clientSecret,
      isNativePlanSwitch,
      // CPF/CNPJ, CEP e UF só são usados pelos gateways nacionais; quem paga do
      // exterior (Stripe/Mercado Pago) não tem esses dados e não pode ser barrado.
      exigeDadosBrasil: isNational,
      // currency/unitPrice: preço mensal (sem ciclo anual nem cupom) na
      // moeda que /api/checkout vai cobrar de verdade — CheckoutModal usa
      // isto pra exibir o valor certo em vez de sempre assumir BRL.
      currency: displayCurrency,
      unitPrice,
      fullPrice,
      promoAtiva,
      promoUsadaNoDocumento,
      promoNaSubida,
      credito,
      creditoComCupom,
      planoMenor,
      descidaEm,
      diferenca: cobraDiferenca ? { pagoNoCiclo, fracao } : null,
      cobrancaHoje,
    })
  } catch (err) {
    // err.message cru (pode conter detalhe interno de gateway/banco) ia direto pro cliente aqui —
    // mesma classe de vazamento já corrigida no ponto específico da Stripe acima, endurecida aqui
    // também como rede de segurança final.
    console.error('[Checkout Init] Error:', err)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }
}
