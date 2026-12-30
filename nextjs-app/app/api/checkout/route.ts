import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { NextResponse } from 'next/server'
import { documentoValido } from '@/lib/contas/documento'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { resolveCountryCode } from '@/lib/local/geoip'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { selectGateway, isNativePlanSwitchEligible, stripeAdapter, mercadoPagoAdapter, pagarmeAdapter, asaasAdapter, GatewayAdapter, GatewayPlan, GatewayUser } from '@/lib/gateways'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { calcularPrecoComMaiorDesconto, planElegivelParaPromo } from '@/lib/pricing/first-cycle-promo'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'
import { resolverComprasAnteriores } from '@/lib/gateways/compra-anterior'
import { devolverCuponsSemPagamento } from '@/lib/gateways/cupom-devolucao'
import { documentoJaConsumiuPromo, promoEmCursoComDocumento, impressaoDoDocumento, usuarioJaConsumiuPromo } from '@/lib/pricing/promo-elegibilidade'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { ativarPorCredito, buscarCredito, emCredito, liberarCreditoDeTentativa, type Credito } from '@/lib/gateways/credito'
import { desceDeNivel, diferencaDePlano, fracaoRestante } from '@/lib/pricing/diferenca-de-plano'
import { esperaLiberacao } from '@/lib/contas/desistencias-repetidas'
import { moedaDaCompra } from '@/lib/gateways/moeda-da-assinatura'
import { formatarValor, ERRORS } from '@/app/api/checkout/textos'
import { trocarNoLugar } from '@/app/api/checkout/trocar-no-lugar'
import { encerrarAntiga } from '@/app/api/checkout/encerrar-antiga'
import { ativarSemCobranca } from '@/app/api/checkout/ativar-sem-cobranca'

// Tolerância de centavo entre o valor que o cliente exibiu e o que o servidor
// calcula (a conta do cliente usa float; a do servidor arredonda a centavos).
const TOLERANCIA_PRECO = 0.011

/** Campos da linha de `coupons` usados aqui. */
interface CupomRow {
  id: string
  valid_until?: string | null
  max_uses?: number | null
  usage_count: number
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  discount_value_usd?: number | null
}

export async function POST(req: Request) {
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  try {
    const body = await lerJsonLimitado(req)
    // finalPrice = valor que o CLIENTE exibiu (CheckoutModal envia). Nunca é usado
    // para cobrar -- o servidor recalcula tudo --, só para detectar divergência
    // (guard "price_changed" abaixo). Ausente (app antigo/Android) = sem guard.
    const { checkoutId, planId, billingCycle, billingData, paymentMethod, creditCard, billingAddress, gatewayToken, couponCode, finalPrice: precoExibidoCliente, displayCurrency: moedaExibidaCliente, primeiraCobranca: primeiraCobrancaExibida, diferenca: diferencaExibida } = body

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
    // Quem tem tempo pago fica na moeda em que pagou, onde quer que esteja (ver moeda-da-assinatura.ts).
    const { gatewayName, isNational, useUsd, semPrecoNaMoeda } = await moedaDaCompra(supabase, user.id, {
      gatewayName: selectGateway(userCountry, nationalDefault, internationalDefault),
      isNational: !userCountry || ['BR', 'BRASIL'].includes(userCountry.toUpperCase()),
      plan,
    })
    if (semPrecoNaMoeda) return NextResponse.json({ error: tx.semPrecoNaMoeda }, { status: 409 })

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

    // Só para assinatura nova: quem já é assinante segue trocando de plano normalmente.
    if (!existingActiveSub && await esperaLiberacao(supabase, user.id, impressaoDoDocumento(billingData?.doc, settings))) {
      return NextResponse.json({ error: tx.desistenciaEmAnalise, code: 'withdraw_approval' }, { status: 409 })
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
    let couponData: CupomRow | null = null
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
      const { data: jaUsou, error: jaUsouErr } = await supabase.rpc('coupon_used_by_user', { p_coupon_id: couponData!.id, p_user_id: user.id })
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
    const finalPrice = finalPriceCalculado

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
    const appliedCoupon: CupomRow | null = (couponData && cupomTemEfeito && !promoVenceu) ? couponData : null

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
    const planoMenor = isPlanSwitch && desceDeNivel(plan.name, existingActiveSub!.plan)
    const dadosDaTroca = {
      planoMenor,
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

    // Descer nunca cobra agora, mesmo que o preço em vigor (com cupom ou promoção) seja menor que o novo.
    const prorate = !planoMenor && finalPrice > Number(existingActiveSub?.price ?? 0)
    const pagoNoCiclo = Number(existingActiveSub?.paid_price ?? existingActiveSub?.price ?? 0)
    const cobraDiferenca = trocaNoLugar && prorate && !!adapter.cobrarDiferenca
    let diferenca = 0
    if (cobraDiferenca) {
      const fracao = fracaoRestante(existingActiveSub!.current_period_end, cycle)
      // Ciclo no fim: a renovação está saindo pelo preço antigo. Espera ela terminar.
      if (fracao <= 0) return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
      diferenca = diferencaDePlano(finalPrice, pagoNoCiclo, fracao)
      // Só cobra o que a tela mostrou. Tela antiga não manda o valor: pede para conferir.
      if (diferenca > 0 && !(typeof diferencaExibida === 'number' && diferenca <= diferencaExibida + TOLERANCIA_PRECO)) {
        return NextResponse.json({ error: tx.differenceChanged(formatarValor(diferenca, currency, lang)), code: 'price_changed', finalPrice, currency }, { status: 409 })
      }
    }

    // Dias já pagos do plano anterior viram dias deste (ver lib/gateways/credito.ts).
    // Um erro aqui interrompe a compra: cobrar sem saber seria tirar os dias do cliente.
    let credito: Credito | null = null
    if (!trocaNoLugar && (adapter.adiaPrimeiraCobranca || finalPrice <= 0)) {
      const { data: acesso, error: acessoErr } = await supabase.from('user_secrets').select('plan').eq('id', user.id).maybeSingle()
      if (acessoErr) throw new Error(`falha ao ler o plano em uso: ${acessoErr.message}`)
      credito = await buscarCredito(supabase, user.id, { nome: plan.name, ciclo: cycle, moeda: currency, preco: basePrice, menor: desceDeNivel(plan.name, acesso?.plan) }, existingActiveSub?.id)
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

    // Duas compras ao mesmo tempo com o mesmo CPF: nenhuma via a outra na conferência acima.
    // Agora que esta já está gravada, pelo menos uma das duas enxerga a outra e recua.
    if (promoVenceu && docHash && await promoEmCursoComDocumento(supabase, docHash, checkoutId)) {
      await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
      return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })
    }

    // Troca na mesma assinatura do gateway (ver trocar-no-lugar.ts).
    if (trocaNoLugar && adapter.updateSubscriptionPlan) {
      return await trocarNoLugar({
        supabase, adapter, gatewayName, gatewayPlan, user, plan, cycle, currency, lang, checkoutId, tx,
        existingActiveSub: existingActiveSub!, phantomSub, appliedCoupon, finalPrice, prorate, pagoNoCiclo, cobraDiferenca, diferenca,
      })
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

    const finalizarCancelamentoAntigo = () => encerrarAntiga({
      supabase, settings, gatewayName, userId: user.id, phantomSub, substituida: substituiAtual ? existingActiveSub : null, oldAdapter: oldAdapterParaTrocaFallback,
    })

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

    // Cupom de 100%: nada a cobrar, o plano é liberado aqui mesmo.
    if (finalPrice <= 0) {
      return await ativarSemCobranca({ supabase, user, plan, cycle, credito, phantomSub, appliedCoupon, tx, finalizarCancelamentoAntigo })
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
    } catch (gatewayError) {
      // F12 (auditoria 12/out/2026): só uma recusa DEFINITIVA (o gateway respondeu e
      // rejeitou) apaga a linha-âncora. Num erro AMBÍGUO (timeout/5xx/rede) o
      // gateway pode ter criado e COBRADO a assinatura mesmo sem resposta: apagar a
      // linha deixava o webhook sem onde casar (404 por dias), o cliente cobrado
      // todo mês sem plano e sem linha para o reaper cancelar. Mantém 'pending':
      // o webhook (externalReference = id desta linha) ativa se houve cobrança, e
      // o reaper expira/cancela se não houve. O cupom é devolvido como antes.
      if ((gatewayError as { declined?: boolean } | undefined)?.declined === true) {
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
      if (appliedCoupon && (gatewayError as { declined?: boolean } | undefined)?.declined === true) {
        await supabase.rpc('revert_coupon_usage', { p_coupon_id: appliedCoupon.id, p_user_id: user.id })
      }
      // BUG CORRIGIDO (validação do zero, 3ª rodada): antes este catch dava
      // `throw gatewayError`, que caía no catch externo lá embaixo e
      // devolvia gatewayError.message CRU pro cliente — mesma classe de
      // vazamento já corrigida no bloco de troca de plano, mas nunca
      // replicada aqui (o caminho de assinatura nova). Loga o detalhe
      // completo só no servidor; devolve mensagem genérica.
      console.error('[Checkout] Gateway error creating subscription:', (gatewayError as Error).message)
      // Recusa DEFINITIVA (o gateway respondeu e rejeitou): 402 -- o modal gera
      // um checkoutId novo, porque as chaves de idempotência são por checkoutId e
      // o mesmo id devolveria a recusa em cache. Falha ambígua (rede/5xx) segue 502
      // e MANTÉM o checkoutId, para a retentativa não cobrar duas vezes.
      if ((gatewayError as { declined?: boolean } | undefined)?.declined === true) {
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
      } catch (err) {
        console.error(`[Checkout] Assinatura ${phantomSub.id} criada com dias já pagos, mas o plano ainda não foi liberado:`, (err as Error | undefined)?.message || err)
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

  } catch (err) {
    // BUG CORRIGIDO (validação do zero, 3ª rodada): mesmo vazamento do
    // achado acima, na rede de segurança final — não repassa err.message
    // (pode conter detalhe interno de gateway/banco) pro cliente.
    console.error('[Checkout] Error:', err)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  }
}
