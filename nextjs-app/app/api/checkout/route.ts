import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { NextResponse } from 'next/server'
import { documentoValido } from '@/lib/contas/documento'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { resolveCountryCode } from '@/lib/local/geoip'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import {
  selectGateway,
  isNativePlanSwitchEligible,
  stripeAdapter,
  mercadoPagoAdapter,
  pagarmeAdapter,
  asaasAdapter,
  GatewayAdapter,
  GatewayPlan,
  GatewayUser,
} from '@/lib/gateways'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { calcularPrecoComMaiorDesconto, planElegivelParaPromo } from '@/lib/pricing/first-cycle-promo'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { resolverComprasAnteriores } from '@/lib/gateways/compra-anterior'
import { devolverCuponsSemPagamento } from '@/lib/gateways/cupom-devolucao'
import { documentoJaConsumiuPromo, impressaoDoDocumento, usuarioJaConsumiuPromo } from '@/lib/pricing/promo-elegibilidade'
import { reavaliarCotaAnuncios } from '@/lib/gateways/ad-quota-grace'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { somarCiclo } from '@/lib/datas/somar-meses'
import { ativarPorCredito, buscarCredito, emCredito, liberarCreditoDeTentativa, type Credito } from '@/lib/gateways/credito'

// Tolerância de centavo entre o valor que o cliente exibiu e o que o servidor
// calcula (a conta do cliente usa float; a do servidor arredonda a centavos).
const TOLERANCIA_PRECO = 0.011

function formatarValor(valor: number, currency: string, lang: 'pt' | 'es'): string {
  try {
    return new Intl.NumberFormat(lang === 'es' ? 'es-AR' : 'pt-BR', { style: 'currency', currency }).format(valor)
  } catch {
    return `${currency} ${valor.toFixed(2)}`
  }
}

// BUG CORRIGIDO (validação do zero, rodada 6): toda mensagem de erro desta
// rota (cupom, "já tem este plano", gateway não configurado, falha de
// pagamento, etc.) voltava em português regardless do idioma ativo — e
// CheckoutModal.tsx sempre prefere data.error à sua própria tradução local,
// então o usuário via erro em português no momento mais crítico do checkout.
const ERRORS = {
  pt: {
    checkoutIdRequired: 'checkoutId é obrigatório',
    cardDataNotAccepted: 'Dados de cartão não são aceitos neste endpoint. Use o formulário do gateway, que devolve um token.',
    missingAuth: 'Cabeçalho de autorização ausente.',
    unauthorized: 'Não autorizado.',
    tooManyAttempts: 'Muitas tentativas. Aguarde um momento.',
    planIdRequired: 'planId é obrigatório',
    planNotFound: 'Plano não encontrado ou inativo',
    docInvalid: 'CPF ou CNPJ inválido. Confira os números.',
    freePlanNotPurchasable: 'O plano Grátis não é contratado pelo checkout.',
    belowMinimumCharge: 'O valor final desta assinatura ficou abaixo do mínimo que o meio de pagamento aceita. Use um cupom de menor desconto ou contate o suporte.',
    paymentDeclined: 'Pagamento recusado pelo emissor. Verifique os dados do cartão ou use outro cartão.',
    annualToMonthlyBlocked: 'Para mudar de plano anual para mensal, cancele a assinatura atual e contrate novamente quando o período anual terminar. Assim você não perde o período já pago.',
    alreadyHasPlan: 'Você já tem este plano ativo.',
    previousPaid: (plano: string) => `Seu pagamento anterior foi confirmado e o plano ${plano} já está ativo. Nada foi cobrado agora. Abra o seu painel para conferir.`,
    previousChecking: 'Ainda estamos confirmando o seu pagamento anterior. Para não cobrar duas vezes, aguarde alguns minutos e confira o seu painel antes de tentar de novo.',
    stripeNotConfigured: 'Stripe não configurado. Contate o suporte.',
    mpNotConfigured: 'Mercado Pago não configurado. Contate o suporte.',
    pagarmeNotConfigured: 'Pagar.me não configurado. Contate o suporte.',
    asaasNotConfigured: 'Asaas não configurado. Contate o suporte.',
    invalidGateway: 'Gateway inválido.',
    gatewayNotReady: 'Este método de pagamento está temporariamente indisponível para novas assinaturas. Tente novamente mais tarde ou contate o suporte.',
    couponInvalid: 'Cupom inválido, expirado ou com limite de usos esgotado.',
    couponAlreadyUsed: 'Você já usou este cupom. Cada cupom vale uma única vez por conta.',
    couponFullAnnual: 'Cupom de 100% de desconto não vale para o plano anual. Escolha o plano mensal.',
    couponPlanSwitch: 'Este cupom não pode ser usado nesta troca de plano. Remova o cupom para continuar.',
    processingInProgress: 'Processamento em andamento. Aguarde alguns segundos.',
    priceChanged: (valor: string) => `O valor da assinatura mudou e agora é ${valor}. Confira o novo valor na tela e confirme novamente — nenhuma cobrança foi feita.`,
    promoUsedByDoc: (valor: string) => `Este CPF ou CNPJ já usou a promoção de 50%. O valor é ${valor}. Confira na tela e confirme novamente — nenhuma cobrança foi feita.`,
    creditChanged: 'Os dias que restam do seu plano atual mudaram. Confira a nova data da primeira cobrança na tela e confirme novamente — nenhuma cobrança foi feita.',
    couponLimitReachedRace: 'O limite de uso deste cupom acabou de ser atingido por outro usuário.',
    planSwitchFailed: 'Não foi possível trocar de plano no momento. Tente novamente ou contate o suporte.',
    planSwitchDeclined: 'A cobrança da diferença do upgrade foi recusada pelo emissor do cartão da assinatura. Seu plano atual continua ativo; verifique o cartão ou tente novamente mais tarde.',
    cannotVerifyCurrentSub: 'Não foi possível verificar sua assinatura atual. Contate o suporte antes de trocar de plano.',
    couponApplyError: 'Erro ao aplicar cupom (limite atingido ou falha interna).',
    paymentProcessingFailed: 'Não foi possível processar o pagamento no momento. Verifique os dados do cartão ou tente novamente.',
    internal: 'Erro interno. Tente novamente.',
  },
  es: {
    checkoutIdRequired: 'checkoutId es obligatorio',
    cardDataNotAccepted: 'No se aceptan datos de tarjeta en este endpoint. Usa el formulario del gateway, que devuelve un token.',
    missingAuth: 'Falta el encabezado de autorización.',
    unauthorized: 'No autorizado.',
    tooManyAttempts: 'Demasiados intentos. Espera un momento.',
    planIdRequired: 'planId es obligatorio',
    planNotFound: 'Plan no encontrado o inactivo',
    docInvalid: 'CPF o CNPJ inválido. Revisa los números.',
    freePlanNotPurchasable: 'El plan Gratis no se contrata en el checkout.',
    belowMinimumCharge: 'El valor final de esta suscripción quedó por debajo del mínimo que acepta el medio de pago. Usa un cupón con menor descuento o contacta al soporte.',
    paymentDeclined: 'Pago rechazado por el emisor. Verifica los datos de la tarjeta o usa otra tarjeta.',
    annualToMonthlyBlocked: 'Para cambiar de un plan anual a uno mensual, cancela la suscripción actual y contrata de nuevo cuando termine el período anual. Así no pierdes el período ya pagado.',
    alreadyHasPlan: 'Ya tienes este plan activo.',
    previousPaid: (plano: string) => `Tu pago anterior fue confirmado y el plan ${plano} ya está activo. No se cobró nada ahora. Abre tu panel para verificarlo.`,
    previousChecking: 'Todavía estamos confirmando tu pago anterior. Para no cobrarte dos veces, espera unos minutos y revisa tu panel antes de intentarlo de nuevo.',
    stripeNotConfigured: 'Stripe no está configurado. Contacta al soporte.',
    mpNotConfigured: 'Mercado Pago no está configurado. Contacta al soporte.',
    pagarmeNotConfigured: 'Pagar.me no está configurado. Contacta al soporte.',
    asaasNotConfigured: 'Asaas no está configurado. Contacta al soporte.',
    invalidGateway: 'Gateway inválido.',
    gatewayNotReady: 'Este método de pago está temporalmente no disponible para nuevas suscripciones. Inténtalo de nuevo más tarde o contacta al soporte.',
    couponInvalid: 'Cupón inválido, vencido o con límite de usos agotado.',
    couponAlreadyUsed: 'Ya usaste este cupón. Cada cupón vale una sola vez por cuenta.',
    couponFullAnnual: 'El cupón de 100% de descuento no vale para el plan anual. Elige el plan mensual.',
    couponPlanSwitch: 'Este cupón no se puede usar en este cambio de plan. Quita el cupón para continuar.',
    processingInProgress: 'Procesamiento en curso. Espera unos segundos.',
    priceChanged: (valor: string) => `El valor de la suscripción cambió y ahora es ${valor}. Revisa el nuevo valor en pantalla y confirma de nuevo — no se realizó ningún cobro.`,
    promoUsedByDoc: (valor: string) => `Este CPF o CNPJ ya usó la promoción del 50%. El valor es ${valor}. Revísalo en pantalla y confirma de nuevo — no se realizó ningún cobro.`,
    creditChanged: 'Los días que quedan de tu plan actual cambiaron. Revisa la nueva fecha del primer cobro en pantalla y confirma de nuevo — no se realizó ningún cobro.',
    couponLimitReachedRace: 'El límite de uso de este cupón acaba de ser alcanzado por otro usuario.',
    planSwitchFailed: 'No se pudo cambiar de plan en este momento. Inténtalo de nuevo o contacta al soporte.',
    planSwitchDeclined: 'El cobro de la diferencia del upgrade fue rechazado por el emisor de la tarjeta de la suscripción. Tu plan actual sigue activo; verifica la tarjeta o inténtalo de nuevo más tarde.',
    cannotVerifyCurrentSub: 'No se pudo verificar tu suscripción actual. Contacta al soporte antes de cambiar de plan.',
    couponApplyError: 'Error al aplicar el cupón (límite alcanzado o fallo interno).',
    paymentProcessingFailed: 'No se pudo procesar el pago en este momento. Verifica los datos de la tarjeta o inténtalo de nuevo.',
    internal: 'Error interno. Inténtalo de nuevo.',
  },
} as const

export async function POST(req: Request) {
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  try {
    const body = await lerJsonLimitado(req)
    // finalPrice = valor que o CLIENTE exibiu (CheckoutModal envia). Nunca é usado
    // para cobrar -- o servidor recalcula tudo --, só para detectar divergência
    // (guard "price_changed" abaixo). Ausente (app antigo/Android) = sem guard.
    const { checkoutId, planId, billingCycle, billingData, paymentMethod, creditCard, billingAddress, gatewayToken, couponCode, finalPrice: precoExibidoCliente, displayCurrency: moedaExibidaCliente, primeiraCobranca: primeiraCobrancaExibida } = body

    if (!checkoutId) {
      return NextResponse.json({ error: tx.checkoutIdRequired }, { status: 400 })
    }

    // Dados de cartão em claro não entram mais aqui. O CheckoutModal deixou de
    // coletá-los; esta guarda cobre cliente em cache, integração de terceiro ou
    // requisição forjada. Receber PAN/CVV colocaria a aplicação no escopo
    // PCI-DSS SAQ-D — cartão só entra tokenizado, via `gatewayToken`.
    if (creditCard) {
      console.warn('[checkout] payload com creditCard recusado — cartao deve vir tokenizado')
      return NextResponse.json(
        { error: tx.cardDataNotAccepted },
        { status: 400 }
      )
    }

    // --- Auth ---
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return NextResponse.json({ error: tx.missingAuth }, { status: 401 })
    }
    const token = authHeader.replace('Bearer ', '')

    const supabase = createAdminClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) {
      return NextResponse.json({ error: tx.unauthorized }, { status: 401 })
    }

    // GAP CORRIGIDO (revisão de regras de negócio, 2026-08-25): /api/* fica
    // de fora do rate limit de proxy.ts (só cobre /login e /auth) — esta
    // rota nunca teve nenhum freio de taxa, diferente de /api/contact-seller
    // (Upstash). Reaproveita check_rate_limit, o mesmo RPC com janela no
    // Postgres que /login já usa como rede de segurança sem Upstash.
    const permitido = await dentroDoLimiteFallback({
      bucket: `checkout_${user.id}`,
      limit: 10,
      logPrefix: 'checkout',
    })
    if (!permitido) {
      return NextResponse.json({ error: tx.tooManyAttempts }, { status: 429 })
    }

    // --- Validate inputs ---
    if (!planId) {
      return NextResponse.json({ error: tx.planIdRequired }, { status: 400 })
    }

    // Só vem preenchido para quem paga no Brasil (ver exigeDadosBrasil no modal).
    if (billingData?.doc && !documentoValido(billingData.doc)) {
      return NextResponse.json({ error: tx.docInvalid }, { status: 400 })
    }

    // --- Fetch plan (real table name: 'plans') ---
    const { data: plan, error: planError } = await supabase
      .from('plans')
      .select('id, name, price, promotional_price, price_usd, promotional_price_usd, max_ads')
      .eq('id', planId)
      .eq('is_active', true)
      .single()
    if (planError || !plan) {
      return NextResponse.json({ error: tx.planNotFound }, { status: 404 })
    }
    // BUG CORRIGIDO (achado ao vivo, 03/out/2026): sem esta guarda o id do
    // plano Grátis caía no bypass de preço zero -- via API direta, criava uma
    // assinatura 'ativa' do Grátis e CANCELAVA NA HORA a assinatura paga do
    // cliente no gateway, perdendo o período já pago. A UI nunca oferece
    // isso; descer pro Grátis é cancelar (acesso até o fim do período).
    if (Number(plan.price) <= 0) {
      return NextResponse.json({ error: tx.freePlanNotPurchasable }, { status: 400 })
    }

    // --- Fetch user profile (real columns: 'name', 'country' — no full_name) ---
    const { data: profile } = await supabase
      .from('profiles')
      .select('country, name, display_name')
      .eq('id', user.id)
      .single()

    // BUG CORRIGIDO (achado ao vivo, "burlar localização", 2026-09-01):
    // profiles.country é auto-editável pelo próprio usuário (grant de UPDATE
    // em profiles pra 'authenticated' inclui 'country' — legítimo pra
    // exibição/preferência, nunca deveria ter sido a fonte de qual
    // MOEDA/GATEWAY cobra a assinatura). Sem checagem nenhuma, um usuário no
    // Brasil setando country="US" no próprio perfil bastava pra ser cobrado
    // em USD (ou o oposto) — confirmado explorável, sem nenhuma corroboração
    // contra o IP real da requisição em lugar nenhum do fluxo de checkout.
    // resolveCountryCode() (lib/local/geoip.ts, mesma cascata de 2 provedores já
    // usada pela pré-visualização pública de preços em /planos) agora é a
    // fonte AUTORITATIVA — profiles.country só entra como fallback se os 3
    // provedores de geoip falharem ao mesmo tempo (degradação, não normal),
    // preservando o checkout funcionando numa instabilidade transitória em
    // vez de bloquear todo mundo.
    const ipCountryCode = await resolveCountryCode(req.headers)
    const userCountry: string | undefined = ipCountryCode || profile?.country || undefined

    // --- Fetch ALL platform settings (key-value table) ---
    const settings = await getSettings(supabase)

    const nationalDefault = settings['gateway_nacional_padrao'] || 'mercadopago'
    const internationalDefault = settings['gateway_internacional_padrao'] || 'stripe'

    // --- Select gateway based on country rule ---
    // Brasil → qualquer gateway configurado
    // Internacional → apenas Stripe ou Mercado Pago
    const gatewayName = selectGateway(userCountry, nationalDefault, internationalDefault)

    // O aviso de uma compra paga pode ter se perdido: sem conferir no gateway, o
    // cliente que tenta de novo paga duas vezes.
    const anterior = await resolverComprasAnteriores(supabase, settings, user.id, checkoutId)
    if (anterior?.resultado === 'ativada') {
      return NextResponse.json({ error: tx.previousPaid(anterior.plano), code: 'previous_payment_confirmed' }, { status: 409 })
    }
    if (anterior) {
      return NextResponse.json({ error: tx.previousChecking, code: 'previous_payment_checking' }, { status: 409 })
    }

    // --- Existing active subscription (read-only — a mutação real só
    // acontece depois do lock de idempotência, mais abaixo) ---
    // BUG CORRIGIDO (achado ao vivo, varredura de seguranca/confiabilidade,
    // 2026-09-24): só considerava status='active'. Uma assinatura
    // 'past_due' (cartão recusado, mas ainda real e em retry automático no
    // gateway) não era encontrada aqui — isPlanSwitch ficava false, o guard
    // de 409 abaixo não disparava, e finalizarCancelamentoAntigo() nunca
    // rodava (ver "if (!isPlanSwitch) return" mais abaixo), criando uma
    // SEGUNDA assinatura paga nova sem cancelar a primeira. Se o retry
    // automático do gateway (comum em Stripe/MP/Asaas) cobrar a antiga com
    // sucesso depois, o cliente é cobrado duas vezes. app/api/subscriptions/
    // cancel/route.ts já trata 'past_due' como assinatura real pelo mesmo
    // motivo — só esta query tinha ficado pra trás.
    const { data: existingActiveSub, error: existingSubErr } = await supabase
      .from('subscriptions')
      .select('id, status, gateway, gateway_subscription_id, plan, price, paid_price, currency, billing_cycle, current_period_end, credit_until')
      .eq('user_id', user.id)
      .in('status', ['active', 'past_due'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    // Sem saber se já existe assinatura, seguir criaria uma segunda cobrança.
    if (existingSubErr) {
      console.error('[Checkout] Falha ao ler a assinatura atual:', existingSubErr.message)
      return NextResponse.json({ error: tx.internal }, { status: 500 })
    }

    // BUG CORRIGIDO (validação de 2026-08-26): só comparava plan.name —
    // trocar SÓ o ciclo de cobrança (mensal↔anual) no mesmo plano tinha
    // isPlanSwitch=false, pulava os dois blocos de troca/cancelamento
    // abaixo e caía direto no fluxo de "assinatura nova", deixando a
    // mensal antiga ativa em paralelo (risco real de cobrança dupla,
    // alcançável só via chamada direta à API, não pela UI normal — que já
    // desabilita o botão do plano atual independente do ciclo).
    const cycleForCompare: 'monthly' | 'annual' = billingCycle === 'annual' ? 'annual' : 'monthly'
    const isPlanSwitch = !!(existingActiveSub && (existingActiveSub.plan !== plan.name || existingActiveSub.billing_cycle !== cycleForCompare))
    // Achado ao vivo + revisão adversarial (03/out/2026): Pagar.me e Mercado Pago
    // só alteram o PREÇO do item (nunca o intervalo) e não creditam o período
    // anual já pago. Premium ANUAL -> PRO MENSAL ficava cobrando R$79 por ANO
    // (troca nativa) e, forçado para cancelar-e-recriar, perderia os meses
    // pagos. Nenhum dos dois é aceitável: bloqueia com instrução clara. Vale para
    // todos (26/dez/2026): Stripe e Asaas trocam o ciclo no lugar, mas sem
    // creditar os meses anuais já pagos.
    if (isPlanSwitch && existingActiveSub!.billing_cycle === 'annual' && cycleForCompare === 'monthly') {
      return NextResponse.json({ error: tx.annualToMonthlyBlocked }, { status: 409 })
    }

    // BUG CORRIGIDO (validação do zero, 4ª rodada): quando o plano+ciclo
    // pedido já é EXATAMENTE o que está ativo (isPlanSwitch=false com
    // existingActiveSub existente — ex.: reabrir o checkout, F5, clique
    // duplo), o código pulava os dois blocos de proteção (troca nativa e
    // cancelar-e-recriar) e caía direto em adapter.createSubscription sem
    // checagem nenhuma. Confirmado ao vivo: cobrança real duplicada, 2ª
    // assinatura Stripe ativa em paralelo à primeira.
    // Em atraso é diferente: o cartão atual falhou, e assinar de novo com outro é a
    // saída. Vira uma assinatura nova, e a atrasada é cancelada no gateway.
    const emAtraso = existingActiveSub?.status === 'past_due'
    const substituiAtual = isPlanSwitch || emAtraso
    if (existingActiveSub && !substituiAtual) {
      return NextResponse.json({ error: tx.alreadyHasPlan }, { status: 409 })
    }

    // --- Build adapter with keys from DB ---
    let adapter: GatewayAdapter
    switch (gatewayName) {
      case 'stripe':
        if (!settings['stripe_secret_key']) {
          return NextResponse.json({ error: tx.stripeNotConfigured }, { status: 503 })
        }
        adapter = stripeAdapter(settings['stripe_secret_key'])
        break
      case 'mercadopago':
        if (!settings['mp_access_token']) {
          return NextResponse.json({ error: tx.mpNotConfigured }, { status: 503 })
        }
        adapter = mercadoPagoAdapter(settings['mp_access_token'])
        break
      case 'pagarme':
        if (!settings['pagarme_api_key']) {
          return NextResponse.json({ error: tx.pagarmeNotConfigured }, { status: 503 })
        }
        adapter = pagarmeAdapter(settings['pagarme_api_key'])
        break
      case 'asaas':
        if (!settings['asaas_api_key']) {
          return NextResponse.json({ error: tx.asaasNotConfigured }, { status: 503 })
        }
        adapter = asaasAdapter(
          settings['asaas_api_key'],
          (settings['asaas_environment'] as 'sandbox' | 'production') || 'sandbox'
        )
        break
      default:
        return NextResponse.json({ error: tx.invalidGateway }, { status: 500 })
    }

    // --- Build plan & user objects for adapter ---
    // BUG CORRIGIDO (achado ao vivo, 2026-09-01): Stripe cobrava sempre em
    // BRL, mesmo pra usuário internacional (currency hardcoded no adapter).
    // Quando o plano tem price_usd cadastrado (admin → Planos) E o gateway
    // resolvido é Stripe E o usuário não é nacional, cobra o preço "de
    // tabela" em USD em vez de BRL — nunca conversão pela cotação do dia
    // (ruim pra assinatura recorrente, o valor mudaria a cada renovação).
    // price_usd nulo preserva o comportamento antigo (cobra em BRL).
    const isNational = !userCountry || userCountry.toUpperCase() === 'BR' || userCountry.toUpperCase() === 'BRASIL'
    const useUsd = gatewayName === 'stripe' && !isNational && plan.price_usd !== null && plan.price_usd !== undefined
    const currency = useUsd ? 'USD' : 'BRL'

    let basePrice = useUsd
      ? (plan.promotional_price_usd !== null && plan.promotional_price_usd !== undefined
          ? Number(plan.promotional_price_usd)
          : Number(plan.price_usd))
      : (plan.promotional_price !== null && plan.promotional_price !== undefined
          ? Number(plan.promotional_price)
          : Number(plan.price))

    // BUG CRÍTICO CORRIGIDO (achado por revisão adversarial, 27/set/2026):
    // fullPrice é o preço CHEIO do plano (sem promotional_price) -- usado
    // pela promoção automática de 50% pra nunca compor com o desconto
    // manual permanente de plans.promotional_price. Antes, a promoção
    // automática calculava 50% sobre `basePrice` (já reduzido por
    // promotional_price quando configurado), compondo os dois descontos
    // (ex.: price=79, promotional_price=59 virava 59*0.5=29.50 no
    // checkout real, enquanto /planos mostrava corretamente
    // Math.min(59, 79*0.5)=39.50 -- cliente via um preço, pagava outro).
    // Também é este o valor correto a gravar em subscriptions.
    // promo_full_price (o preço a restaurar depois do 1o ciclo é o preço
    // CHEIO do plano, nunca o promotional_price).
    let fullPrice = useUsd ? Number(plan.price_usd) : Number(plan.price)

    const cycle: 'monthly' | 'annual' = billingCycle === 'annual' ? 'annual' : 'monthly'

    if (cycle === 'annual') {
      basePrice = (basePrice * 0.8) * 12
      fullPrice = (fullPrice * 0.8) * 12
    }

    // Apply Coupon Logic (read-only lookup — o RPC que efetivamente
    // consome o uso do cupom só roda depois do lock de idempotência)
    let couponData: any = null
    if (couponCode) {
      await devolverCuponsSemPagamento(supabase, user.id)
      const { data } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', String(couponCode).toUpperCase())
        .eq('is_active', true)
        .single()
      couponData = data

      const valido = !!couponData &&
        (!couponData.valid_until || new Date(couponData.valid_until) >= new Date()) &&
        (!couponData.max_uses || couponData.usage_count < couponData.max_uses)

      // BUG CORRIGIDO: quando o cupom deixava de ser válido bem entre o
      // usuário aplicá-lo (checagem client-side em CheckoutModal) e o envio
      // do pagamento — ex.: outra pessoa esgotou o último uso nesse
      // intervalo —, esta rota simplesmente ignorava o cupom em silêncio e
      // cobrava o preço cheio, sem avisar. O usuário via "cupom aplicado"
      // na tela e era cobrado o valor sem desconto, sem nenhum erro.
      if (!valido) {
        return NextResponse.json({ error: tx.couponInvalid }, { status: 400 })
      }

      // Um uso por conta. A garantia contra duas tentativas simultâneas está
      // em try_apply_coupon; aqui é só para responder com a mensagem certa.
      const { data: jaUsou, error: jaUsouErr } = await supabase.rpc('coupon_used_by_user', { p_coupon_id: couponData.id, p_user_id: user.id })
      if (jaUsouErr) {
        console.error('[Checkout] Falha ao conferir uso do cupom:', jaUsouErr.message)
        return NextResponse.json({ error: tx.couponApplyError }, { status: 500 })
      }
      if (jaUsou) {
        return NextResponse.json({ error: tx.couponAlreadyUsed }, { status: 400 })
      }
    }

    // Promoção "50% OFF no primeiro ciclo" (achado ao vivo, 27/set/2026):
    // só se aplica a uma assinatura NOVA (!isPlanSwitch) — quem já é
    // assinante trocando de plano não é o público-alvo de uma promoção de
    // aquisição, e "primeiro ciclo" não faria sentido nesse caso. Cupom
    // manual e promoção automática NUNCA se somam — calcularPrecoComMaior
    // Desconto usa sempre o maior desconto dos dois (ver lib/pricing/
    // first-cycle-promo.ts para a regra de desempate).
    const planElegivelPromo = planElegivelParaPromo(plan.name)
    let promoAtiva = !substituiAtual && settings['promo_primeiro_ciclo_ativo'] === '1'
    // F01 (auditoria 12/out/2026): a promoção é de aquisição -- vale UMA vez por
    // usuário. Quem já teve assinatura paga (mesmo cancelada/expirada) paga o
    // preço cheio. Ver lib/pricing/promo-elegibilidade.ts.
    if (promoAtiva && planElegivelPromo && await usuarioJaConsumiuPromo(supabase, user.id, checkoutId)) {
      promoAtiva = false
    }
    // Uma vez por CPF/CNPJ, mesmo em outra conta. Do exterior não há documento a comparar.
    const docHash = impressaoDoDocumento(billingData?.doc, settings)
    let promoNegadaPeloDocumento = false
    if (promoAtiva && planElegivelPromo && (docHash || isNational) && await documentoJaConsumiuPromo(supabase, docHash, checkoutId)) {
      promoAtiva = false
      promoNegadaPeloDocumento = true
    }
    const { finalPrice: finalPriceCalculado, promoVenceu, cupomTemEfeito } = calcularPrecoComMaiorDesconto({
      basePrice,
      fullPrice,
      promoAtiva,
      planElegivel: planElegivelPromo,
      useUsd,
      coupon: couponData
        ? { discountType: couponData.discount_type, discountValue: couponData.discount_value, discountValueUsd: couponData.discount_value_usd }
        : null,
    })
    let finalPrice = finalPriceCalculado

    // F06 (auditoria 12/out/2026): o servidor sempre recalcula o preço e ignora
    // o que o usuário viu. Se algo mudou entre a tela e o clique em pagar (admin
    // desligou a promoção, editou o preço, o geoip trocou a moeda...), o cliente
    // era cobrado MAIS do que a tela mostrava, sem aviso. Agora: se o servidor
    // cobraria mais do que o cliente exibiu, recusa com 409 price_changed ANTES
    // do lock, do cupom e de qualquer chamada ao gateway -- o modal reexibe o
    // novo valor e pede nova confirmação. Cobrar MENOS que o exibido nunca é
    // bloqueado (o app Android ainda mostra o preço cheio sem a promoção).
    // Cliente que não envia o valor (integrações antigas) fica sem o guard.
    // Moeda diferente da exibida (o país detectado mudou) também conta: US$ 15 é
    // "menor" que R$ 39,50 só no número.
    const moedaMudou = typeof moedaExibidaCliente === 'string' && moedaExibidaCliente !== currency
    if (typeof precoExibidoCliente === 'number' && Number.isFinite(precoExibidoCliente) && (moedaMudou || finalPrice > precoExibidoCliente + TOLERANCIA_PRECO)) {
      return NextResponse.json(
        { error: (promoNegadaPeloDocumento ? tx.promoUsedByDoc : tx.priceChanged)(formatarValor(finalPrice, currency, lang)), code: 'price_changed', finalPrice, currency },
        { status: 409 }
      )
    }
    // appliedCoupon só é consumido (try_apply_coupon) quando o cupom teve
    // efeito real E não foi batido pela promoção automática — senão um
    // cliente gastaria um uso real do cupom sem nenhum benefício prático
    // (mesmo raciocínio do BUG CORRIGIDO de 2026-09-02 logo abaixo, agora
    // estendido a este novo caso).
    let appliedCoupon: any = (couponData && cupomTemEfeito && !promoVenceu) ? couponData : null

    // BUG CORRIGIDO (teste de estresse full-system, 2026-08-31, crítico): os
    // 4 adapters já falham-fechado corretamente quando o webhook secret está
    // vazio (rejeitam o evento) — mas isso só protege DEPOIS da cobrança. Com
    // o secret vazio, NENHUM webhook de confirmação jamais é aceito: o
    // gateway cria e cobra a assinatura de verdade, a linha local fica presa
    // em 'pending', e 15-60 min depois os crons de reconciliação CANCELAM a
    // assinatura no gateway de verdade. Resultado real (confirmado no teste
    // de estresse): cliente pago, nunca recebe o plano, sistema cancela
    // sozinho. Um cupom 100% (finalPrice=0) nunca depende do webhook (bypass
    // local), então só bloqueia cobrança real.
    // Achado pela revisão adversarial (03/out/2026): preço final <= 0 só é
    // legítimo com cupom (bypass de 100%). Sem cupom -- ex.: plano pago com
    // promotional_price=0 ou price_usd=0 por engano do admin -- caía no bypass,
    // ativava o plano de graça e CANCELAVA a assinatura paga no gateway.
    if (finalPrice <= 0 && !appliedCoupon) {
      return NextResponse.json({ error: tx.freePlanNotPurchasable }, { status: 400 })
    }

    // Decisão do dono (2026-12-26): desconto que zera o preço não vale no anual.
    if (finalPrice <= 0 && cycle === 'annual') {
      return NextResponse.json({ error: tx.couponFullAnnual }, { status: 400 })
    }

    // F62 (auditoria 12/out/2026): a Stripe recusa cobrança abaixo de 0,50 (BRL/USD). Um cupom
    // que deixava o valor entre 0,01 e 0,49 só falhava DEPOIS de consumir o cupom, com a
    // mensagem crua do gateway. Recusa antes, com texto claro.
    if (gatewayName === 'stripe' && finalPrice > 0 && finalPrice < 0.5) {
      return NextResponse.json({ error: tx.belowMinimumCharge }, { status: 400 })
    }

    if (finalPrice > 0) {
      const webhookSecretKey: Record<string, string> = {
        stripe: 'stripe_webhook_secret',
        mercadopago: 'mp_webhook_secret',
        pagarme: 'pagarme_webhook_secret',
        asaas: 'asaas_webhook_token',
      }
      const secretKey = webhookSecretKey[gatewayName]
      // Presença não basta: o adapter do Pagar.me exige o formato
      // `usuario:senha` e rejeita TODO webhook se não vier assim -- achado ao
      // vivo (03/out/2026): um secret sem ':' passava aqui, cobrava de
      // verdade e depois nenhum webhook era aceito (cliente pago sem plano).
      // Valor BRUTO: os adapters comparam/assinam com o valor cru, então um
      // secret com espaço ou quebra de linha sobrando (colado do painel) passaria
      // em um trim() e todo webhook seria rejeitado depois.
      const secretValor = String(settings[secretKey] ?? '')
      const secretMalformado = secretValor !== secretValor.trim() || (gatewayName === 'pagarme' && secretValor !== '' && !secretValor.includes(':'))
      if (secretKey && (!secretValor.trim() || secretMalformado)) {
        console.error(`[Checkout] Gateway '${gatewayName}' sem webhook secret configurado (${secretKey}) — bloqueando cobrança real para evitar cliente pago sem receber o plano.`)
        return NextResponse.json({ error: tx.gatewayNotReady }, { status: 503 })
      }
    }

    const gatewayPlan: GatewayPlan = {
      id: String(plan.id),
      name: plan.name,           // real column: 'name' (no name_pt)
      price: finalPrice,         // EXACT amount to be charged for the period
      billingCycle: cycle,
      currency,                  // 'USD' só quando useUsd (Stripe + internacional + price_usd cadastrado), senão 'BRL'
    }

    const gatewayUser: GatewayUser = {
      id: user.id,
      email: user.email!,
      // real column: 'name' (no full_name). billingData.name takes priority if provided
      name: billingData?.name || profile?.display_name || profile?.name || user.email,
      country: userCountry,
    }

    // Mesma função que /api/checkout/init usa para prever: previsão e decisão nunca
    // divergem. Em atraso não troca no lugar: a cobrança iria para o mesmo cartão
    // recusado. Preço zero (cupom de 100%) viraria o preço recorrente no gateway.
    const dadosDaTroca = {
      existingSubGateway: existingActiveSub?.gateway,
      existingSubGatewayId: existingActiveSub?.gateway_subscription_id,
      existingSubPrice: existingActiveSub?.price,
      existingSubCurrency: existingActiveSub?.currency,
      existingSubBillingCycle: existingActiveSub?.billing_cycle,
      existingSubEmCredito: emCredito(existingActiveSub),
      existingSubPaidPrice: existingActiveSub?.paid_price,
      targetBillingCycle: cycle,
      targetGatewayName: gatewayName,
      targetCurrency: currency,
      finalPrice,
      basePrice,
    }
    const podeTrocarNoLugar = isPlanSwitch && !emAtraso && !!adapter.updateSubscriptionPlan
    const trocaNoLugar = podeTrocarNoLugar && isNativePlanSwitchEligible(dadosDaTroca)
    // A tela pula o cartão quando a troca é no lugar. Um cupom que deixa a subida
    // mais barata que o plano atual tira a troca desse caminho: sem cartão não há
    // como cobrar, então avisa em vez de falhar no gateway.
    if (podeTrocarNoLugar && !trocaNoLugar && finalPrice > 0 && !gatewayToken
      && isNativePlanSwitchEligible({ ...dadosDaTroca, finalPrice: basePrice })) {
      return NextResponse.json({ error: tx.couponPlanSwitch }, { status: 400 })
    }

    // Dias já pagos do plano anterior viram dias deste (ver lib/gateways/credito.ts).
    // Um erro aqui interrompe a compra: cobrar sem saber seria tirar os dias do cliente.
    let credito: Credito | null = null
    if (!trocaNoLugar && (adapter.adiaPrimeiraCobranca || finalPrice <= 0)) {
      credito = await buscarCredito(supabase, user.id, { nome: plan.name, ciclo: cycle, moeda: currency, preco: basePrice }, existingActiveSub?.id)
    }
    // A tela prometeu cobrar só numa data; cobrar antes dela exige nova confirmação.
    // Folga de 36 h: a data é arredondada para o dia.
    if (typeof primeiraCobrancaExibida === 'string' && finalPrice > 0 && !trocaNoLugar) {
      const prometida = new Date(primeiraCobrancaExibida).getTime()
      if (prometida > (credito?.ate.getTime() ?? Date.now()) + 36 * 3600 * 1000) {
        return NextResponse.json({ error: tx.creditChanged, code: 'price_changed', finalPrice, currency }, { status: 409 })
      }
    }
    if (credito) await liberarCreditoDeTentativa(supabase, credito.origem)

    // --- Idempotency: prevent double checkout (e.g., double-click or page refresh) ---
    // Strict 15 seconds block for the EXACT SAME PLAN AND CYCLE to prevent double charges on gateway
    //
    // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
    // esta checagem não filtrava por status — uma linha 'cancelled' (deixada
    // por um upgrade/downgrade anterior) ou 'switch_applied' (marcador
    // terminal de uma troca nativa já aplicada, ver comentário mais abaixo)
    // ainda contava, bloqueando com 429 um downgrade legítimo de volta pro
    // MESMO plano que o usuário tinha há poucos segundos — reproduzido ao
    // vivo (upgrade PRO->Premium seguido de downgrade Premium->PRO 9s
    // depois). As duas são estados terminais, nunca vão virar uma cobrança
    // em andamento — só 'pending'/'active'/'past_due' representam de fato
    // "já existe uma tentativa recente pra este plano+ciclo".
    const fifteenSecsAgo = new Date(Date.now() - 15 * 1000).toISOString()
    const { data: existingRecent } = await supabase
      .from('subscriptions')
      .select('id, gateway_subscription_id, status, created_at')
      .eq('user_id', user.id)
      .eq('plan', plan.name)
      .eq('billing_cycle', cycle)
      .not('status', 'in', '(cancelled,switch_applied)')
      .gte('created_at', fifteenSecsAgo)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (existingRecent) {
      return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
    }

    // --- IMMEDIATE LOCK: Insert phantom subscription to block concurrent/retried clicks ---
    // BUG CORRIGIDO (validação do zero, 3ª rodada): este lock (id=checkoutId,
    // PRIMARY KEY) era inserido só depois de ~250 linhas de lógica de
    // negócio — incluindo a troca nativa de plano na Stripe e o
    // cancelamento real da assinatura anterior, ambos COM efeito colateral
    // real no gateway. Reenviar o mesmo checkoutId (retry de rede, duplo
    // clique antes do botão desabilitar, etc.) executava esse cancelamento/
    // troca de novo antes de finalmente esbarrar no 23505 do INSERT. Agora
    // o lock é adquirido ANTES de qualquer ação que mexa no gateway — uma
    // 2ª chamada com o mesmo checkoutId é barrada aqui, sem chegar perto de
    // cancelar ou trocar nada.
    const { data: phantomSub, error: insertError } = await supabase.from('subscriptions').insert({
      id: checkoutId,
      user_id: user.id,
      plan: plan.name,
      gateway: gatewayName,
      billing_cycle: cycle,
      status: 'pending',
      current_period_start: new Date().toISOString(),
      price: finalPrice,
      currency,
      ...(docHash ? { payer_doc_hash: docHash } : {}),
      ...(credito
        ? { credit_from: credito.origem, credit_days: credito.dias, credit_value: credito.valor, credit_until: credito.ate.toISOString() }
        : {}),
      // promoVenceu só é true quando !isPlanSwitch (promoAtiva já exclui
      // troca de plano) -- ver lib/pricing/first-cycle-promo.ts. fullPrice
      // (não basePrice) é o snapshot correto do preço CHEIO a restaurar
      // depois do 1o ciclo -- nunca recalculado a partir de `plans` depois
      // (o plano pode mudar de preço entre isto e a renovação). BUG
      // CORRIGIDO (revisão adversarial, 27/set/2026): gravava `basePrice`
      // aqui, que já podia estar reduzido por promotional_price -- a
      // reconciliação pós-1o-ciclo reverteria pro preço promocional
      // permanente em vez do preço cheio real do plano.
      //
      // F08 (auditoria 12/out/2026): as colunas promo_* só entram no INSERT
      // quando a promoção de fato venceu. Assim um checkout SEM promoção (flag
      // desligada, cupom maior, plano não elegível, troca de plano) nunca depende
      // da migration 20260927150000 ter sido aplicada -- os defaults do banco
      // (false/null) já valem. Rollout: aplicar as migrations ANTES de ligar a flag.
      ...(promoVenceu
        ? {
            promo_first_cycle_pending: true,
            // Arredondado a centavos: no ciclo anual (×0.8×12) fullPrice carrega
            // ruído de ponto flutuante (758.4000000000001) que iria parar no banco
            // e, depois do reajuste, em subscriptions.price.
            promo_full_price: Math.round(fullPrice * 100) / 100,
          }
        : {}),
    }).select('id').single()

    if (insertError) {
      // F08: só a violação de unicidade (23505 = mesmo checkoutId já tem lock) é
      // "processamento em andamento". Qualquer outro erro (coluna inexistente,
      // RLS, banco fora) era mascarado como 429 enganoso -- agora é 500 com log.
      if (insertError.code === '23505') {
        console.error('[Checkout] Failed to create lock record (Double-Charge Blocked):', insertError.message)
        return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
      }
      console.error('[Checkout] Falha INESPERADA ao criar o lock da assinatura (não é duplicidade):', insertError.code, insertError.message)
      return NextResponse.json({ error: tx.internal }, { status: 500 })
    }

    // --- Troca de plano com assinatura já existente ---
    //
    // Quando dá pra trocar a MESMA assinatura na Stripe (gateway atual e
    // antigo são os dois Stripe), usa o suporte nativo de proration dela —
    // é o único gateway com essa API pronta. Upgrade cobra a diferença
    // proporcional agora (proration_behavior=always_invoice), downgrade só
    // aplica o preço novo na próxima fatura, sem cobrar nem creditar nada
    // agora (proration_behavior=none) — o `prorate` abaixo é essa decisão,
    // baseada em qual preço é maior.
    //
    // Pros demais gateways (sem essa API) ou troca entre gateways
    // diferentes, cai no caminho antigo: cancela a assinatura anterior e
    // cria uma nova.
    //
    // BUG CORRIGIDO (validação do zero, 4ª rodada): um cupom de 100% off
    // aplicado numa troca nativa entrava aqui com finalPrice=0 e
    // proration_behavior=always_invoice (upgrade) gravava unit_amount=0
    // como preço RECORRENTE PERMANENTE da assinatura na Stripe — sem
    // nenhum mecanismo de restaurar o preço depois. Confirmado ao vivo.
    // Excluir finalPrice<=0 daqui empurra pro caminho de baixo (cancela a
    // assinatura antiga de verdade + bypass local), que é o mesmo
    // tratamento que uma assinatura nova com cupom 100% já recebe.
    const prorate = finalPrice > Number(existingActiveSub?.price ?? 0)
    // BUG CORRIGIDO (validação do zero, rodada 6): Mercado Pago, Pagar.me e
    // Asaas ganharam updateSubscriptionPlan nesta rodada, mas nenhum deles
    // tem conceito de proração (não dá pra cobrar a diferença de upgrade na
    // hora como a Stripe faz) — por isso só entram aqui em DOWNGRADE
    // (!prorate). Upgrade nessas 3 gateways continua no fallback de
    // cancelar+recriar abaixo, que já cobra o preço cheio na hora (mesmo
    // comportamento de sempre, não piorou nem melhorou nesta rodada).
    // A decisão (trocaNoLugar, acima) vem de lib/gateways/index.ts, fonte única.
    //
    // BUG CORRIGIDO (achado ao vivo, teste completo de pagamento, 2026-09-01):
    // uma assinatura Stripe (e o item de preço dela) fica travada na moeda da
    // 1ª cobrança — a API rejeita de verdade um items[0][price_data][currency]
    // diferente do já estabelecido ("The price specified only supports `brl`.
    // This doesn't match the expected currency: `usd`."), confirmado ao vivo
    // trocando PRO/USD -> Premium/BRL numa assinatura Stripe já existente.
    // gatewaySuportaTrocaNativa não olhava pra moeda — todo cliente
    // internacional trocando entre um plano com price_usd cadastrado e um
    // sem (ou entre dois com price_usd em moedas diferentes) caía num 502
    // determinístico ("Não foi possível trocar de plano"), preso pra sempre
    // nessa combinação até um admin igualar a moeda dos dois planos: mesmo
    // erro em toda nova tentativa, sem fallback. Quando a moeda muda, isto
    // não é mais "atualizar a mesma assinatura" — é uma assinatura NOVA (que
    // o fallback de cancelar-e-criar abaixo já sabe fazer, criando Customer/
    // Product novos na moeda certa), então basta excluir esse caso da
    // elegibilidade nativa em vez de tentar e falhar.
    if (trocaNoLugar && adapter.updateSubscriptionPlan) {
      try {
        if (appliedCoupon) {
          const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
          if (rpcErr || success === false) {
            await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
            return NextResponse.json({ error: tx.couponLimitReachedRace }, { status: 400 })
          }
        }

        // BUG CORRIGIDO (validação de 2026-08-26): checkoutId (UUID que o
        // CheckoutModal gera por abertura do modal) como nonce de
        // idempotência — ver comentário em lib/gateways/types.ts.
        const switchResult = await adapter.updateSubscriptionPlan(existingActiveSub!.gateway_subscription_id!, gatewayPlan, prorate, checkoutId)

        // BUG CORRIGIDO (validação do zero, rodada 6): condiciona o UPDATE ao
        // status ainda ser o mesmo lido no topo desta requisição — fecha a
        // mesma janela TOCTOU já corrigida em /api/subscriptions/cancel (um
        // cancel concorrente rodando entre a leitura de existingActiveSub no
        // topo desta requisição e este ponto). A chamada ao gateway já
        // aconteceu (não dá pra desfazer de forma simples), então zero
        // linhas afetadas aqui só vira um log — precisa de revisão manual,
        // não bloqueia a resposta de sucesso pro usuário.
        // BUG CORRIGIDO (achado ao vivo, varredura de segurança/
        // confiabilidade, 2026-09-24): hardcoded pra 'active' — desde que
        // existingActiveSub passou a incluir 'past_due' (mesma correção,
        // ver comentário acima), esse guard sempre achava 0 linhas quando a
        // assinatura original era 'past_due' (nunca virou 'active' antes),
        // disparando o log de "revisão manual" numa condição normal, não
        // numa corrida real. Usa o status realmente lido, não um literal.
        const { data: switchUpdateResult } = await supabase.from('subscriptions').update({
          plan: plan.name,
          price: finalPrice,
          currency,
          billing_cycle: cycle,
          // Só a subida cobra agora; na descida o ciclo atual foi pago pelo preço antigo.
          ...(prorate ? { paid_price: finalPrice } : {}),
          // BUG CORRIGIDO (validação do zero, 3ª rodada): current_period_end
          // nunca era atualizado aqui — ficava com o valor da assinatura
          // anterior à troca, o que é especialmente errado numa troca de
          // CICLO (mensal↔anual), que a Stripe realinha de verdade.
          ...(switchResult.currentPeriodEnd ? { current_period_end: switchResult.currentPeriodEnd } : {}),
          // BUG CRÍTICO CORRIGIDO (revisão adversarial, 27/set/2026): sem
          // isto, uma troca de plano nativa (upgrade/downgrade) dentro do 1o
          // ciclo promocional do plano ANTIGO herdava promo_first_cycle_
          // pending=true e promo_full_price do plano antigo — o webhook/cron
          // de reajuste então reprecificava o plano NOVO com o preço cheio
          // do plano ANTIGO, pra sempre (ex.: troca PRO->Premium com o
          // desconto do PRO ainda pendente fazia o Premium ser reajustado
          // pro preço cheio do PRO). A promoção nunca se aplica a uma troca
          // de plano (promoAtiva já exige !isPlanSwitch, ver linha 315) —
          // qualquer promoção pendente do plano antigo é encerrada aqui.
          promo_first_cycle_pending: false,
          promo_full_price: null,
          updated_at: new Date().toISOString(),
        }).eq('id', existingActiveSub!.id).eq('status', existingActiveSub!.status).select('id')

        // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): a
        // guarda abaixo detectava a corrida (0 linhas afetadas — outra
        // operação, ex. um cancelamento concorrente, já mudou o status dessa
        // assinatura) mas o bloco de sincronização de downgrade rodava
        // incondicionalmente mesmo assim, sobrescrevendo profiles/
        // user_secrets por cima do que a outra operação acabou de gravar.
        // Detectar a corrida sem impedir a escrita seguinte não protegia
        // nada — reproduzido em cenário de downgrade concorrente com
        // cancelamento. Guarda agora bloqueia o bloco de entitlement inteiro.
        const trocaAplicadaComSeguranca = !!switchUpdateResult && switchUpdateResult.length > 0
        if (!trocaAplicadaComSeguranca) {
          console.error(`[Checkout] Troca de plano aplicada na Stripe, mas a assinatura local ${existingActiveSub!.id} não estava mais 'active' no momento da escrita — revisão manual necessária, entitlement NÃO sincronizado.`)
        }

        // BUG CORRIGIDO (validação do zero, rodada 6): downgrade (prorate=
        // false) deixava o entitlement (user_secrets.plan/plan_id,
        // profiles.plan_expires_at) preso esperando a PRÓXIMA renovação
        // natural pra sincronizar — até um ciclo de cobrança inteiro com o
        // cliente pagando o plano barato mas mantendo os benefícios do caro.
        // Isso nunca pode ser "explorado a favor do cliente" (é uma REDUÇÃO
        // de acesso), diferente de upgrade — que precisa mesmo esperar a
        // fatura de proração ser confirmada paga antes de conceder mais
        // acesso. Só downgrade sincroniza aqui, na hora — e só quando a
        // guarda acima confirmar que esta requisição realmente aplicou a
        // troca na linha que ainda estava 'active'.
        if (!prorate && trocaAplicadaComSeguranca) {
          let downgradePlanEnum = 'free'
          if (plan.name.toLowerCase().includes('premium')) downgradePlanEnum = 'premium'
          else if (plan.name.toLowerCase().includes('pro')) downgradePlanEnum = 'pro'

          await supabase.from('profiles').update({
            subscription_status: 'active',
            plan_expires_at: switchResult.currentPeriodEnd || existingActiveSub!.current_period_end || null,
          }).eq('id', user.id)

          // BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/
          // RLS, 2026-09-24): a cobrança no gateway já aconteceu (não dá pra
          // reverter só porque esta escrita falhou, ao contrário do bypass de
          // cupom 100% acima, onde nenhum dinheiro tinha se movido ainda) —
          // por isso não vira 500 aqui. Mas user_secrets.plan/plan_id é a
          // fonte real de entitlement lida em produção (StepPhotos.tsx,
          // ProfileTab.tsx, PricingClientUI.tsx), então uma falha de escrita
          // aqui deixa o cliente pagando o plano novo (mais barato) mas com
          // acesso ao antigo (mais caro) até a próxima renovação — só um
          // console.warn era fácil demais de passar despercebido. Tenta mais
          // uma vez (a causa mais provável é um erro transitório de rede/DB) e,
          // se persistir, escala pra error, mesmo padrão de "revisão manual
          // necessária" já usado nos outros guards de escrita pós-gateway
          // deste arquivo.
          let { error: downgradeSecErr } = await supabase.from('user_secrets').update({
            plan: downgradePlanEnum,
            plan_id: plan.id,
          }).eq('id', user.id)
          if (downgradeSecErr) {
            ({ error: downgradeSecErr } = await supabase.from('user_secrets').update({
              plan: downgradePlanEnum,
              plan_id: plan.id,
            }).eq('id', user.id))
          }
          if (downgradeSecErr) {
            console.error(`[Checkout] Falha ao sincronizar user_secrets no downgrade imediato (2 tentativas) pra ${user.id} — cliente pagando o plano novo mas com entitlement do antigo até a próxima renovação, revisão manual necessária:`, downgradeSecErr.message)
          }

          // GAP CORRIGIDO (achado ao vivo, 2026-09-01): downgrade nativo
          // entre dois planos pagos (ex.: Premium -> PRO) atualizava o
          // entitlement na hora mas nunca conferia a cota de anúncios ativos
          // do plano novo — um Premium com mais anúncios ativos que o limite
          // do PRO nunca tinha o excedente pausado, nem na hora nem depois
          // (enforce_plan_expiration só cobre reversão pro Grátis). Agenda a
          // mesma janela de graça de 7 dias usada em qualquer redução de
          // cota — não pausa nada agora, só se o usuário não agir a tempo
          // (ver supabase/migrations/20260901110000).
          if (typeof plan.max_ads === 'number') {
            const { error: quotaScheduleErr } = await supabase.rpc('schedule_ad_quota_enforcement', {
              p_user_id: user.id,
              p_max_ads: plan.max_ads,
            })
            if (quotaScheduleErr) console.warn('[Checkout] Falha ao agendar checagem de cota de anúncios no downgrade (não crítico):', quotaScheduleErr.message)
          }
        }

        // BUG CORRIGIDO (validação do zero, 3ª rodada): user_secrets.plan/
        // plan_id e profiles.subscription_status NÃO são mais sincronizados
        // aqui, na hora. Dois problemas do design anterior:
        //   1) Upgrade (prorate=true): a chamada de update só confirma que
        //      o PREÇO mudou na Stripe — a fatura de proração
        //      (proration_behavior=always_invoice) é cobrada de forma
        //      assíncrona e pode falhar depois (cartão recusado). O usuário
        //      ganhava o plano novo mesmo se essa cobrança falhasse, sem
        //      nenhuma reconciliação (o safety-net de payment.failed só
        //      revoga se o período já tiver vencido, o que nunca é o caso
        //      no meio do ciclo). Agora só o webhook
        //      'subscription.plan_changed' (invoice.payment_succeeded com
        //      billing_reason=subscription_update) concede o entitlement —
        //      só depois da cobrança confirmada.
        //   2) Downgrade (prorate=false): o preço só muda na PRÓXIMA
        //      fatura (promessa do FAQ), mas o entitlement (cota de
        //      anúncios, vídeo, banner, destaques) mudava JÁ — cliente
        //      perdia benefício que ainda estava pagando no ciclo atual.
        //      Como subscriptions.plan já foi atualizado acima, o entitlement
        //      novo é aplicado sozinho quando a renovação natural chegar
        //      (webhook 'subscription.renewed' já lê sub.plan em produção).
        //
        // BUG CORRIGIDO (validação do zero, 4ª rodada — CRÍTICO): este
        // bloco fazia DELETE do lock aqui, reabrindo a PK checkoutId pra um
        // INSERT futuro. Um retry genuíno com o MESMO checkoutId depois do
        // sucesso (ex.: resposta perdida por timeout, exatamente o cenário
        // que motivou o design deste lock) passava pelo INSERT sem
        // conflito, achava existingActiveSub.plan já igual ao alvo
        // (isPlanSwitch=false) e caía em createSubscription — que SEMPRE
        // cria Customer+Subscription novos e cobra na hora. Confirmado ao
        // vivo, 3x de forma independente: segunda assinatura Stripe real
        // criada e cobrada, assinatura original ficando ativa em paralelo.
        // Marcar como status terminal (em vez de apagar) mantém a PK
        // ocupada pra sempre — um retry com o mesmo checkoutId esbarra de
        // novo no 23505, como deveria.
        await supabase.from('subscriptions').update({
          status: 'switch_applied',
          updated_at: new Date().toISOString(),
        }).eq('id', phantomSub.id)

        return NextResponse.json({
          success: true,
          checkoutUrl: null,
          gateway: gatewayName,
          sessionId: null,
          planSwitch: true,
          prorated: prorate,
        })
      } catch (switchErr: any) {
        if (appliedCoupon) {
          await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
        }
        await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
        // BUG CORRIGIDO (validação de 2026-08-26): switchErr.message tinha
        // o corpo cru da resposta de erro da Stripe concatenado direto no
        // JSON devolvido ao cliente — incluía request_log_url (link do
        // dashboard interno da Stripe) e o account ID do merchant. Loga o
        // detalhe completo só no servidor; devolve mensagem genérica.
        console.error('[Checkout] Failed to switch plan on existing subscription:', switchErr.message)
        // Recusa definitiva (ex.: fatura de proração recusada): 402, pro
        // modal rotacionar o checkoutId (a nonce de idempotência do update é
        // derivada dele). Falha ambígua (rede/5xx) continua 502.
        if (switchErr?.declined === true) {
          return NextResponse.json({ error: tx.planSwitchDeclined }, { status: 402 })
        }
        return NextResponse.json({ error: tx.planSwitchFailed }, { status: 502 })
      }
    }

    // Fallback (gateways sem update nativo, troca entre gateways
    // diferentes, ou assinatura anterior sem gateway_subscription_id —
    // ex.: ativada via cupom de 100% off): garante que a assinatura
    // anterior nunca fica ativa em paralelo à nova.
    //
    // BUG CORRIGIDO (validação do zero, rodada 6): este bloco cancelava a
    // assinatura ANTERIOR aqui, ANTES de sequer tentar criar a nova — se
    // adapter.createSubscription falhasse mais abaixo (cartão recusado, erro
    // do gateway), o catch daquele bloco só apagava o lock e revertia o
    // cupom, sem NENHUMA compensação pra assinatura antiga já cancelada de
    // verdade no gateway. Resultado: cliente ficava sem plano nenhum
    // (assinatura antiga cancelada, nova nunca criada), enquanto profiles/
    // user_secrets continuavam mostrando o plano antigo como ativo —
    // entitlement órfão, reproduzido ao vivo.
    //
    // Correção: só VALIDA aqui que dá pra cancelar a antiga (monta o adapter,
    // bloqueia cedo se o gateway dela não estiver configurado) — a chamada
    // de cancelamento em si só acontece DEPOIS que a assinatura NOVA for
    // criada com sucesso (ver finalizarCancelamentoAntigo, chamada nos dois
    // pontos de sucesso mais abaixo: bypass de 100% off e criação paga). Se
    // o cancelamento da antiga falhar NAQUELE momento, a nova já existe e
    // está paga — o pior caso vira "assinatura antiga esquecida, precisa de
    // limpeza manual" em vez de "cliente sem plano nenhum".
    let oldAdapterParaTrocaFallback: GatewayAdapter | null = null
    if (substituiAtual && existingActiveSub!.gateway_subscription_id) {
      oldAdapterParaTrocaFallback = montarAdapter(settings, existingActiveSub!.gateway)
      if (!oldAdapterParaTrocaFallback) {
        await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
        return NextResponse.json({ error: tx.cannotVerifyCurrentSub }, { status: 503 })
      }
    }

    // Chamada ao gateway (ou local) da assinatura NOVA já teve sucesso quando
    // isto é chamado — cancela a antiga só agora. Nunca lança: uma falha aqui
    // é logada pra revisão manual, mas não desfaz a assinatura nova (que já
    // está paga/ativa).
    //
    // Assinatura vencida aqui dentro pode continuar viva no gateway (o vencimento
    // local não a cancela, porque um pagamento atrasado ainda pode salvá-la). Quem
    // assina de novo não pode acabar cobrado pelas duas.
    const encerrarVencidasNoGateway = async () => {
      try {
        const { data: vencidas, error } = await supabase
          .from('subscriptions')
          .select('id, gateway, gateway_subscription_id')
          .eq('user_id', user.id)
          .eq('status', 'expired')
          .neq('id', phantomSub.id)
          .not('gateway_subscription_id', 'is', null)
          .not('current_period_end', 'is', null)
        if (error) throw error
        for (const v of vencidas || []) {
          const a = montarAdapter(settings, v.gateway)
          if (!a) throw new Error(`Gateway '${v.gateway}' sem credenciais configuradas`)
          await a.cancelSubscription(v.gateway_subscription_id!)
          await supabase.from('subscriptions')
            .update({ status: 'cancelled', cancel_at_period_end: false, updated_at: new Date().toISOString() })
            .eq('id', v.id).eq('status', 'expired')
        }
      } catch (err: any) {
        console.error('[Checkout] Falha ao encerrar no gateway uma assinatura vencida (a rotina diária tenta de novo):', err?.message || err)
        await logWebhookFailure(supabase, gatewayName, 'checkout', 'replaced_subscription_cancel_failed', { subscriptionId: phantomSub.id })
      }
    }
    const finalizarCancelamentoAntigo = async () => {
      await encerrarVencidasNoGateway()
      if (!substituiAtual) return
      try {
        if (oldAdapterParaTrocaFallback) {
          await oldAdapterParaTrocaFallback.cancelSubscription(existingActiveSub!.gateway_subscription_id!)
        }
        // BUG CORRIGIDO (achado ao vivo, varredura de segurança/
        // confiabilidade, 2026-09-24): mesmo motivo do guard em
        // updateSubscriptionPlan acima — usa o status realmente lido no
        // topo da requisição, não o literal 'active', pra não confundir uma
        // assinatura antiga 'past_due' (caso normal, agora suportado) com
        // uma corrida real.
        const { data: cancelOldResult } = await supabase.from('subscriptions').update({
          status: 'cancelled',
          cancel_at_period_end: false,
          // BUG MÉDIO CORRIGIDO (revisão adversarial, 27/set/2026): mesma
          // razão do fix acima na troca nativa -- sem isto, uma reativação
          // futura desta linha (endpoint admin/subscriptions/reactivate)
          // herdaria promo_first_cycle_pending=true e um promo_full_price
          // referente a um plano que nem é mais o dela, disparando reajuste
          // pro preço errado indefinidamente.
          promo_first_cycle_pending: false,
          promo_full_price: null,
          updated_at: new Date().toISOString(),
        }).eq('id', existingActiveSub!.id).eq('status', existingActiveSub!.status).select('id')
        if (!cancelOldResult || cancelOldResult.length === 0) {
          console.error(`[Checkout] Assinatura nova criada, mas a antiga ${existingActiveSub!.id} não estava mais 'active' na hora de cancelar — revisão manual necessária.`)
        }
      } catch (cancelErr: any) {
        console.error('[Checkout] Assinatura nova criada com sucesso, mas falha ao cancelar a antiga no gateway (a rotina diária tenta de novo):', cancelErr.message)
        await logWebhookFailure(supabase, gatewayName, 'checkout', 'replaced_subscription_cancel_failed', { subscriptionId: existingActiveSub!.id })
      }
    }

    const paymentData = {
      method: paymentMethod || 'card',
      creditCard,
      billingAddress,
      gatewayToken,
      doc: billingData?.doc,
      phone: billingData?.phone,
      // A Asaas marca `remoteIp` como obrigatório na criação de assinatura por
      // cartão (achado de auditoria contra a doc oficial). Os demais gateways
      // ignoram este campo. Em produção (atrás da Vercel) sempre há um header
      // confiável. Em dev local sem nenhum header de IP, resolverIpConfiavel
      // devolve null — sem fallback, a Asaas rejeitava com "remoteIp
      // obrigatório" mascarado por um 502 genérico (achado ao vivo na
      // revalidação, 2026-09-01). Mesmo fallback fixo já usado em
      // tokenize-card/route.ts; não é chave de rate limit, então não tem o
      // problema de "balde compartilhado" que um IP fixo teria ali.
      ip: resolverIpConfiavel(req.headers) ?? '127.0.0.1',
    }

    // --- 100% OFF Bypass (Local Checkout) ---
    // Este é o ÚNICO caminho sem nenhuma chamada de gateway — não há
    // pagamento a reconciliar, então sincronizar o entitlement na hora é
    // correto (não é o mesmo risco do bug de proração corrigido acima).
    if (finalPrice <= 0) {
      if (appliedCoupon) {
        const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
        if (rpcErr || success === false) {
           await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
           return NextResponse.json({ error: tx.couponApplyError }, { status: 400 })
        }
      }

      const end = somarCiclo(new Date(), cycle)
      // Aqui não há cobrança a adiar: os dias já pagos entram depois do ciclo grátis.
      if (credito) end.setTime(end.getTime() + credito.dias * 86400000)

      // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial): as
      // 3 escritas abaixo (subscriptions/profiles/user_secrets) não checavam
      // erro nenhum antes de finalizarCancelamentoAntigo() rodar — nesse
      // caminho (bypass de 100% off) não existe gateway nenhum confirmando a
      // nova assinatura, a ÚNICA "prova" de que ela existe é o UPDATE de
      // subscriptions abaixo ter realmente afetado a linha. Se ele falhar
      // (erro do Postgres, linha apagada concorrentemente) em silêncio — o
      // postgrest-js nunca lança exceção por isso, só devolve {error} — a
      // função de cancelamento rodava do mesmo jeito e cancelava a
      // assinatura antiga de verdade, reproduzindo a exata falha ("cliente
      // sem plano nenhum") que a correção original desta rodada queria
      // eliminar, só que via erro de escrita local em vez de falha do
      // gateway.
      const { data: novaAtivadaResult, error: novaAtivadaErr } = await supabase.from('subscriptions').update({
        status: 'active',
        current_period_end: end.toISOString(),
        ...(credito ? { credit_until: end.toISOString() } : {}),
      }).eq('id', phantomSub.id).select('id')

      if (novaAtivadaErr || !novaAtivadaResult || novaAtivadaResult.length === 0) {
        console.error('[Checkout] Falha ao confirmar a nova assinatura (bypass 100% off) — assinatura antiga NÃO será cancelada:', novaAtivadaErr?.message || 'nenhuma linha afetada')
        if (appliedCoupon) {
          await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
        }
        return NextResponse.json({ error: tx.internal }, { status: 500 })
      }

      await supabase.from('profiles').update({
        subscription_status: 'active',
        plan_expires_at: end.toISOString()
      }).eq('id', user.id)

      let planEnum = 'free'
      if (plan.name.toLowerCase().includes('premium')) planEnum = 'premium'
      else if (plan.name.toLowerCase().includes('pro')) planEnum = 'pro'

      // BUG CORRIGIDO (validação do zero, rodada 6, revisão adversarial):
      // user_secrets.plan — não profiles.plan_id — é a fonte real de
      // entitlement lida em produção (StepPhotos.tsx, ProfileTab.tsx,
      // PricingClientUI.tsx). A guarda acima só cobria subscriptions.update;
      // se ESTA escrita falhasse em silêncio (postgrest-js nunca lança
      // exceção por erro de escrita), finalizarCancelamentoAntigo() rodava
      // do mesmo jeito — cancelando a assinatura antiga de verdade enquanto
      // o entitlement real do cliente ficava preso no plano antigo.
      const { data: secretsResult, error: secretsErr } = await supabase.from('user_secrets').update({
        plan: planEnum,
        plan_id: plan.id
      }).eq('id', user.id).select('id')

      if (secretsErr || !secretsResult || secretsResult.length === 0) {
        console.error('[Checkout] Falha ao sincronizar user_secrets (bypass 100% off) — assinatura antiga NÃO será cancelada:', secretsErr?.message || 'nenhuma linha afetada')
        if (appliedCoupon) {
          await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
        }
        return NextResponse.json({ error: tx.internal }, { status: 500 })
      }

      // Plano liberado na hora (bypass de 100%): reavalia a cota de anúncios --
      // quem volta a assinar não pode herdar o prazo de graça de um
      // rebaixamento anterior (ver lib/gateways/ad-quota-grace.ts).
      await reavaliarCotaAnuncios(supabase, user.id, plan.id)

      await finalizarCancelamentoAntigo()

      return NextResponse.json({
        success: true,
        checkoutUrl: null,
        gateway: 'local',
        sessionId: null,
      })
    }

    // --- Atomic Coupon Lock Before Gateway ---
    if (appliedCoupon) {
      const { data: success, error: rpcErr } = await supabase.rpc('try_apply_coupon', { p_coupon_id: appliedCoupon.id, p_user_id: user.id, p_subscription_id: phantomSub.id })
      if (rpcErr || success === false) {
        // Rollback lock
        await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
        return NextResponse.json({ error: tx.couponLimitReachedRace }, { status: 400 })
      }
    }

    // --- Call gateway ---
    let result
    try {
      result = await adapter.createSubscription({ ...gatewayPlan, ...(credito ? { primeiraCobranca: credito.ate.toISOString() } : {}) }, gatewayUser, paymentData, phantomSub.id)
    } catch (gatewayError: any) {
      // F12 (auditoria 12/out/2026): só uma recusa DEFINITIVA (o gateway respondeu e
      // rejeitou) apaga a linha-âncora. Num erro AMBÍGUO (timeout/5xx/rede) o
      // gateway pode ter criado e COBRADO a assinatura mesmo sem resposta: apagar a
      // linha deixava o webhook sem onde casar (404 por dias), o cliente cobrado
      // todo mês sem plano e sem linha para o reaper cancelar. Mantém 'pending':
      // o webhook (externalReference = id desta linha) ativa se houve cobrança, e
      // o reaper expira/cancela se não houve. O cupom é devolvido como antes.
      if (gatewayError?.declined === true) {
        await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
      } else {
        // Com dias já pagos nada é cobrado agora: devolve os dias para o cliente
        // tentar de novo. Se a assinatura tiver nascido no gateway, o primeiro
        // pagamento dela é tratado como o de uma assinatura substituída.
        if (credito) await supabase.from('subscriptions').update({ credit_from: null }).eq('id', phantomSub.id)
        // O uso do cupom fica preso a esta linha: se a cobrança aconteceu, ele
        // foi gasto; se a linha expirar sem pagamento, volta a valer sozinho
        // (coupon_used_by_user).
        console.error(`[Checkout] Erro AMBÍGUO no gateway -- mantendo a linha ${phantomSub.id} 'pending' para o webhook/reaper (pode ter havido cobrança).`)
      }
      if (appliedCoupon && gatewayError?.declined === true) {
        await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
      }
      // BUG CORRIGIDO (validação do zero, 3ª rodada): antes este catch dava
      // `throw gatewayError`, que caía no catch externo lá embaixo e
      // devolvia gatewayError.message CRU pro cliente — mesma classe de
      // vazamento já corrigida no bloco de troca de plano, mas nunca
      // replicada aqui (o caminho de assinatura nova). Loga o detalhe
      // completo só no servidor; devolve mensagem genérica.
      console.error('[Checkout] Gateway error creating subscription:', gatewayError.message)
      // Recusa DEFINITIVA (o gateway respondeu e rejeitou): 402 -- o modal gera
      // um checkoutId novo, porque as chaves de idempotência são por checkoutId e
      // o mesmo id devolveria a recusa em cache. Falha ambígua (rede/5xx) segue 502
      // e MANTÉM o checkoutId, para a retentativa não cobrar duas vezes.
      if (gatewayError?.declined === true) {
        return NextResponse.json({ error: tx.paymentDeclined }, { status: 402 })
      }
      return NextResponse.json({ error: tx.paymentProcessingFailed }, { status: 502 })
    }

    // --- Update pending subscription with real gateway details ---
    const { error: updateError } = await supabase.from('subscriptions').update({
      gateway_subscription_id: result.gatewaySubscriptionId || result.sessionId || null,
      gateway_customer_id: result.gatewayCustomerId || null,
    }).eq('id', phantomSub.id)

    if (updateError) {
      console.error('[Checkout] Failed to update subscription with gateway details:', updateError.message)
    }

    // Nada foi cobrado, então nenhum aviso de pagamento virá: o plano é liberado aqui.
    // Se falhar, a rotina diária libera (expire-stale-subscriptions).
    if (credito) {
      try {
        if (!(await ativarPorCredito(supabase, phantomSub.id))) throw new Error('linha não estava pendente')
      } catch (err: any) {
        console.error(`[Checkout] Assinatura ${phantomSub.id} criada com dias já pagos, mas o plano ainda não foi liberado:`, err?.message || err)
        await logWebhookFailure(supabase, gatewayName, undefined, 'credit_activation_failed', { subscriptionId: phantomSub.id })
      }
    }

    await finalizarCancelamentoAntigo()

    return NextResponse.json({
      success: true,
      ...(credito ? { diasExtras: credito.dias, primeiraCobranca: credito.ate.toISOString() } : {}),
      checkoutUrl: result.checkoutUrl || null,
      gateway: gatewayName,
      sessionId: result.sessionId || null,
    })

  } catch (err: any) {
    // BUG CORRIGIDO (validação do zero, 3ª rodada): mesmo vazamento do
    // achado acima, na rede de segurança final — não repassa err.message
    // (pode conter detalhe interno de gateway/banco) pro cliente.
    console.error('[Checkout] Error:', err)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }
}
