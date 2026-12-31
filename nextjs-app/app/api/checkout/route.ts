import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { NextResponse } from 'next/server'
import { documentoValido } from '@/lib/contas/documento'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { resolveCountryCode } from '@/lib/local/geoip'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { selectGateway, isNativePlanSwitchEligible, GatewayAdapter, GatewayPlan, GatewayUser } from '@/lib/gateways'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { calcularPrecoComMaiorDesconto, planElegivelParaPromo, precoDaSubidaComPromo, promoValeNaSubida } from '@/lib/pricing/first-cycle-promo'
import { resolverComprasAnteriores } from '@/lib/gateways/compra-anterior'
import { documentoJaConsumiuPromo, impressaoDoDocumento, usuarioJaConsumiuPromo } from '@/lib/pricing/promo-elegibilidade'
import { montarAdapter } from '@/lib/gateways/montar-adapter'
import { buscarCredito, emCredito, gratisPorCupom, liberarCreditoDeTentativa, type Credito } from '@/lib/gateways/credito'
import { precisaProcurar } from '@/lib/gateways/id-na-operadora'
import { travarCobranca } from '@/lib/gateways/trava-de-cobranca'
import { renovacaoJaCobrada } from '@/lib/gateways/renovacao-ja-cobrada'
import { desceDeNivel, diferencaDePlano, fracaoRestante, renovacaoEmCurso, sobeDeNivel, voltaAoPlanoEmUso } from '@/lib/pricing/diferenca-de-plano'
import { esperaLiberacao } from '@/lib/contas/desistencias-repetidas'
import { moedaDaCompra } from '@/lib/gateways/moeda-da-assinatura'
import { formatarValor, ERRORS } from '@/app/api/checkout/textos'
import { trocarNoLugar } from '@/app/api/checkout/trocar-no-lugar'
import { encerrarAntiga } from '@/app/api/checkout/encerrar-antiga'
import { ativarSemCobranca } from '@/app/api/checkout/ativar-sem-cobranca'
import { cobrarAssinaturaNova } from '@/app/api/checkout/cobrar-assinatura-nova'
import { travarCompra } from '@/app/api/checkout/travar-compra'
import { lerCupom, type CupomRow } from '@/app/api/checkout/cupom'
import { precosDoPlano } from '@/app/api/checkout/precos'
import { operadoraDaCompra, recebeAvisos } from '@/app/api/checkout/operadora'

// Tolerância de centavo entre o valor que o cliente exibiu e o que o servidor
// calcula (a conta do cliente usa float; a do servidor arredonda a centavos).
const TOLERANCIA_PRECO = 0.011

export async function POST(req: Request) {
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  let soltarTrava: (() => Promise<void>) | null = null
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

    // /api/* fica de fora do rate limit de proxy.ts (só cobre /login e /auth) — esta rota nunca teve
    // nenhum freio de taxa, diferente de /api/contact-seller (Upstash). Reaproveita check_rate_limit,
    // o mesmo RPC com janela no Postgres que /login já usa como rede de segurança sem Upstash.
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

    // O bloqueio derruba a sessão, mas um token já emitido ainda vale por até 1 hora.
    const { data: conta, error: contaErr } = await supabase.from('user_secrets').select('is_blocked').eq('id', user.id).maybeSingle()
    if (contaErr) throw new Error(`falha ao ler a conta: ${contaErr.message}`)
    if (conta?.is_blocked) return NextResponse.json({ error: tx.contaBloqueada }, { status: 403 })

    // Daqui em diante, nada mais mexe no dinheiro desta pessoa até a resposta sair.
    soltarTrava = await travarCobranca(supabase, user.id)
    if (!soltarTrava) return NextResponse.json({ error: tx.processingInProgress }, { status: 429 })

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
    // Sem esta guarda o id do plano Grátis caía no bypass de preço zero -- via API direta, criava uma
    // assinatura 'ativa' do Grátis e CANCELAVA NA HORA a assinatura paga do cliente no gateway,
    // perdendo o período já pago. A UI nunca oferece isso; descer pro Grátis é cancelar (acesso até o
    // fim do período).
    if (Number(plan.price) <= 0) {
      return NextResponse.json({ error: tx.freePlanNotPurchasable }, { status: 400 })
    }

    // --- Fetch user profile (real columns: 'name', 'country' — no full_name) ---
    const { data: profile } = await supabase
      .from('profiles')
      .select('country, name, display_name')
      .eq('id', user.id)
      .single()

    // profiles.country é auto-editável pelo próprio usuário (grant de UPDATE em profiles pra
    // 'authenticated' inclui 'country' — legítimo pra exibição/preferência, nunca deveria ter sido a
    // fonte de qual MOEDA/GATEWAY cobra a assinatura). Sem checagem nenhuma, um usuário no Brasil
    // setando country="US" no próprio perfil bastava pra ser cobrado em USD (ou o oposto) — confirmado
    // explorável, sem nenhuma corroboração contra o IP real da requisição em lugar nenhum do fluxo de
    // checkout. resolveCountryCode() (lib/local/geoip.ts, mesma cascata de 2 provedores já usada pela
    // pré-visualização pública de preços em /planos) agora é a fonte AUTORITATIVA — profiles.country
    // só entra como fallback se os 3 provedores de geoip falharem ao mesmo tempo (degradação, não
    // normal), preservando o checkout funcionando numa instabilidade transitória em vez de bloquear
    // todo mundo.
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

    // --- Existing active subscription (read-only — a mutação real só acontece depois do lock de
    // idempotência, mais abaixo) --- Só considerava status='active'. Uma assinatura 'past_due' (cartão
    // recusado, mas ainda real e em retry automático no gateway) não era encontrada aqui —
    // isPlanSwitch ficava false, o guard de 409 abaixo não disparava, e finalizarCancelamentoAntigo()
    // nunca rodava (ver "if (!isPlanSwitch) return" mais abaixo), criando uma SEGUNDA assinatura paga
    // nova sem cancelar a primeira. Se o retry automático do gateway (comum em Stripe/MP/Asaas) cobrar
    // a antiga com sucesso depois, o cliente é cobrado duas vezes.
    // app/api/subscriptions/cancel/route.ts já trata 'past_due' como assinatura real pelo mesmo motivo
    // — só esta query tinha ficado pra trás.
    const { data: existingActiveSub, error: existingSubErr } = await supabase
      .from('subscriptions')
      .select('id, status, gateway, gateway_subscription_id, plan, price, paid_price, promo_full_price, currency, billing_cycle, current_period_end, credit_until, created_at')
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

    // Só comparava plan.name — trocar SÓ o ciclo de cobrança (mensal↔anual) no mesmo plano tinha
    // isPlanSwitch=false, pulava os dois blocos de troca/cancelamento abaixo e caía direto no fluxo de
    // "assinatura nova", deixando a mensal antiga ativa em paralelo (risco real de cobrança dupla,
    // alcançável só via chamada direta à API, não pela UI normal — que já desabilita o botão do plano
    // atual independente do ciclo).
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
    if (isPlanSwitch && renovacaoEmCurso(existingActiveSub)) return NextResponse.json({ error: tx.renewalInProgress }, { status: 409 })

    // Quando o plano+ciclo pedido já é EXATAMENTE o que está ativo (isPlanSwitch=false com
    // existingActiveSub existente — ex.: reabrir o checkout, F5, clique duplo), o código pulava os
    // dois blocos de proteção (troca nativa e cancelar-e-recriar) e caía direto em
    // adapter.createSubscription sem checagem nenhuma. Confirmado ao vivo: cobrança real duplicada, 2ª
    // assinatura Stripe ativa em paralelo à primeira. Em atraso é diferente: o cartão atual falhou, e
    // assinar de novo com outro é a saída. Vira uma assinatura nova, e a atrasada é cancelada no
    // gateway.
    const emAtraso = existingActiveSub?.status === 'past_due'
    // Está no mês grátis do cupom e quer seguir pagando: a assinatura paga entra no lugar da grátis.
    const continuaGratis = gratisPorCupom(existingActiveSub, plan.name)
    const substituiAtual = isPlanSwitch || emAtraso || continuaGratis
    if (existingActiveSub && !substituiAtual) {
      return NextResponse.json({ error: tx.alreadyHasPlan }, { status: 409 })
    }

    // Só para assinatura nova: quem já é assinante segue trocando de plano normalmente.
    if (!existingActiveSub && await esperaLiberacao(supabase, user.id, impressaoDoDocumento(billingData?.doc, settings))) {
      return NextResponse.json({ error: tx.desistenciaEmAnalise, code: 'withdraw_approval' }, { status: 409 })
    }

    // --- Build adapter with keys from DB ---
    const adapter = operadoraDaCompra(gatewayName, settings, tx)
    if (adapter instanceof NextResponse) return adapter
    if (isPlanSwitch && await renovacaoJaCobrada(settings, existingActiveSub)) return NextResponse.json({ error: tx.renewalInProgress }, { status: 409 })
    // Operadora que cobra na hora tiraria os dias grátis que faltam: só dá para assinar quando acabarem.
    if (continuaGratis && !isPlanSwitch && !adapter.adiaPrimeiraCobranca) return NextResponse.json({ error: tx.alreadyHasPlan }, { status: 409 })

    // --- Build plan & user objects for adapter --- Stripe cobrava sempre em BRL, mesmo pra usuário
    // internacional (currency hardcoded no adapter). Quando o plano tem price_usd cadastrado (admin →
    // Planos) E o gateway resolvido é Stripe E o usuário não é nacional, cobra o preço "de tabela" em
    // USD em vez de BRL — nunca conversão pela cotação do dia (ruim pra assinatura recorrente, o valor
    // mudaria a cada renovação). price_usd nulo preserva o comportamento antigo (cobra em BRL).
    const currency = useUsd ? 'USD' : 'BRL'

    const cycle: 'monthly' | 'annual' = billingCycle === 'annual' ? 'annual' : 'monthly'
    const { basePrice, fullPrice } = precosDoPlano(plan, useUsd, cycle)

    const couponData = await lerCupom({ supabase, user, couponCode, tx })
    if (couponData instanceof NextResponse) return couponData

    // Promoção "50% OFF no primeiro ciclo": só se aplica a uma assinatura NOVA (!isPlanSwitch), ou a
    // quem sobe de plano ainda dentro do 1º ciclo dela (promoValeNaSubida). Cupom manual e promoção automática NUNCA se somam —
    // calcularPrecoComMaior Desconto usa sempre o maior desconto dos dois (ver
    // lib/pricing/first-cycle-promo.ts para a regra de desempate).
    const planElegivelPromo = planElegivelParaPromo(plan.name)
    let promoAtiva = !substituiAtual && settings['promo_primeiro_ciclo_ativo'] === '1'
    // F01: a promoção é de aquisição -- vale UMA vez por usuário. Quem já teve assinatura paga (mesmo
    // cancelada/expirada) paga o preço cheio. Ver lib/pricing/promo-elegibilidade.ts.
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
    const promoNaSubida = isPlanSwitch && promoValeNaSubida(existingActiveSub, { plano: plan.name, ciclo: cycle, moeda: currency, promoLigada: settings['promo_primeiro_ciclo_ativo'] === '1' })
    const dadosDoPreco = {
      basePrice,
      fullPrice,
      planElegivel: planElegivelPromo,
      useUsd,
      anual: cycle === 'annual',
      coupon: couponData
        ? { discountType: couponData.discount_type, discountValue: couponData.discount_value, discountValueUsd: couponData.discount_value_usd }
        : null,
    }
    const subida = promoNaSubida ? precoDaSubidaComPromo(dadosDoPreco) : null
    const calculo = subida ?? calcularPrecoComMaiorDesconto({ ...dadosDoPreco, promoAtiva })
    const { finalPrice, cupomTemEfeito } = calculo
    // Na subida o preço gravado já é o cheio: não há reajuste a fazer depois do 1º ciclo.
    const promoVenceu = !subida && calculo.promoVenceu
    // O que este ciclo custa no plano novo; só difere de finalPrice na subida com promoção.
    const precoDoCiclo = subida?.precoDoCiclo ?? finalPrice

    // F06: o servidor sempre recalcula o preço e ignora o que o usuário viu. Se algo mudou entre a
    // tela e o clique em pagar (admin desligou a promoção, editou o preço, o geoip trocou a moeda...),
    // o cliente era cobrado MAIS do que a tela mostrava, sem aviso. Agora: se o servidor cobraria mais
    // do que o cliente exibiu, recusa com 409 price_changed ANTES do lock, do cupom e de qualquer
    // chamada ao gateway -- o modal reexibe o novo valor e pede nova confirmação. Cobrar MENOS que o
    // exibido nunca é bloqueado (o app Android ainda mostra o preço cheio sem a promoção). Cliente que
    // não envia o valor (integrações antigas) fica sem o guard. Moeda diferente da exibida (o país
    // detectado mudou) também conta: US$ 15 é "menor" que R$ 39,50 só no número.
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
    const appliedCoupon: CupomRow | null = (couponData && cupomTemEfeito && !calculo.promoVenceu) ? couponData : null

    // Os 4 adapters já falham-fechado corretamente quando o webhook secret está vazio (rejeitam o
    // evento) — mas isso só protege DEPOIS da cobrança. Com o secret vazio, NENHUM webhook de
    // confirmação jamais é aceito: o gateway cria e cobra a assinatura de verdade, a linha local fica
    // presa em 'pending', e 15-60 min depois os crons de reconciliação CANCELAM a assinatura no
    // gateway de verdade. Resultado real (confirmado no teste de estresse): cliente pago, nunca recebe
    // o plano, sistema cancela sozinho. Um cupom 100% (finalPrice=0) nunca depende do webhook (bypass
    // local), então só bloqueia cobrança real. Achado pela revisão adversarial (03/out/2026): preço
    // final <= 0 só é legítimo com cupom (bypass de 100%). Sem cupom -- ex.: plano pago com
    // promotional_price=0 ou price_usd=0 por engano do admin -- caía no bypass, ativava o plano de
    // graça e CANCELAVA a assinatura paga no gateway.
    if (finalPrice <= 0 && !appliedCoupon) {
      return NextResponse.json({ error: tx.freePlanNotPurchasable }, { status: 400 })
    }

    if (finalPrice <= 0 && continuaGratis && !isPlanSwitch) return NextResponse.json({ error: tx.alreadyHasPlan }, { status: 409 })

    // Decisão do dono (2026-12-26): desconto que zera o preço não vale no anual.
    if (finalPrice <= 0 && cycle === 'annual') {
      return NextResponse.json({ error: tx.couponFullAnnual }, { status: 400 })
    }

    // F62: a Stripe recusa cobrança abaixo de 0,50 (BRL/USD). Um cupom que deixava o valor entre 0,01
    // e 0,49 só falhava DEPOIS de consumir o cupom, com a mensagem crua do gateway. Recusa antes, com
    // texto claro.
    if (gatewayName === 'stripe' && finalPrice > 0 && finalPrice < 0.5) {
      return NextResponse.json({ error: tx.belowMinimumCharge }, { status: 400 })
    }

    if (finalPrice > 0) {
      if (!recebeAvisos(gatewayName, settings)) {
        console.error(`[Checkout] Gateway '${gatewayName}' sem webhook secret configurado — bloqueando cobrança real para evitar cliente pago sem receber o plano.`)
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
    const { data: acesso, error: acessoErr } = await supabase.from('user_secrets').select('plan').eq('id', user.id).maybeSingle()
    if (acessoErr) throw new Error(`falha ao ler o plano em uso: ${acessoErr.message}`)
    const voltando = isPlanSwitch && existingActiveSub!.billing_cycle === cycle && voltaAoPlanoEmUso(plan.name, existingActiveSub!.plan, acesso?.plan)
    // Nos dois casos o que está em uso já foi pago: só muda o preço das próximas cobranças.
    const planoMenor = isPlanSwitch && (voltando || desceDeNivel(plan.name, existingActiveSub!.plan))
    // Grátis não tem cobrança para adiar: a descida valeria na hora, e o plano maior já está pago até o fim do ciclo.
    if (planoMenor && !emAtraso && finalPrice <= 0) return NextResponse.json({ error: tx.couponPlanSwitch }, { status: 400 })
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
    // Quem calcula a diferença sozinha (Stripe) usaria o preço cheio: com a promoção, os dias pagos é que são convertidos.
    const trocaNoLugar = podeTrocarNoLugar && isNativePlanSwitchEligible(dadosDaTroca) && (!promoNaSubida || !!adapter.cobrarDiferenca)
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
      diferenca = diferencaDePlano(precoDoCiclo, pagoNoCiclo, fracao)
      // Só cobra o que a tela mostrou. Tela antiga não manda o valor: pede para conferir.
      if (diferenca > 0 && !(typeof diferencaExibida === 'number' && diferenca <= diferencaExibida + TOLERANCIA_PRECO)) {
        return NextResponse.json({ error: tx.differenceChanged(formatarValor(diferenca, currency, lang)), code: 'price_changed', finalPrice, currency }, { status: 409 })
      }
    }

    // Dias já pagos do plano anterior viram dias deste (ver lib/gateways/credito.ts).
    // Um erro aqui interrompe a compra: cobrar sem saber seria tirar os dias do cliente.
    let credito: Credito | null = null
    if (!trocaNoLugar && (adapter.adiaPrimeiraCobranca || finalPrice <= 0)) {
      // Cancelou o plano maior e ele ainda vale: de graça, o menor entraria na hora e tiraria o que já está pago.
      if (finalPrice <= 0 && !emAtraso && desceDeNivel(plan.name, acesso?.plan)) {
        const { data: perfil, error: perfilErr } = await supabase.from('profiles').select('plan_expires_at').eq('id', user.id).maybeSingle()
        if (perfilErr) throw new Error(`falha ao ler a validade do plano: ${perfilErr.message}`)
        if (!perfil?.plan_expires_at || new Date(perfil.plan_expires_at).getTime() > Date.now()) return NextResponse.json({ error: tx.couponPlanSwitch }, { status: 400 })
      }
      credito = await buscarCredito(supabase, user.id, { nome: plan.name, ciclo: cycle, moeda: currency, preco: subida?.promoVenceu ? Math.min(basePrice, fullPrice * 0.5) : basePrice, semSubir: !sobeDeNivel(plan.name, acesso?.plan), continuaGratis: continuaGratis && finalPrice > 0 }, existingActiveSub?.id)
    }
    // A tela prometeu cobrar só numa data; cobrar antes dela exige nova confirmação.
    // Folga de 36 h: a data é arredondada para o dia.
    // Trocar no lugar, subindo, cobra hoje: quem viu uma data futura também precisa confirmar de novo.
    if (typeof primeiraCobrancaExibida === 'string' && finalPrice > 0 && (!trocaNoLugar || prorate)) {
      const prometida = new Date(primeiraCobrancaExibida).getTime()
      if (prometida > (credito?.ate.getTime() ?? Date.now()) + 36 * 3600 * 1000) {
        return NextResponse.json({ error: tx.creditChanged, code: 'price_changed', finalPrice, currency }, { status: 409 })
      }
    }
    if (credito) await liberarCreditoDeTentativa(supabase, credito.origem)

    // Antes de qualquer efeito no gateway: a segunda tentativa igual para aqui.
    const phantomSub = await travarCompra({ supabase, user, plan, cycle, gatewayName, checkoutId, finalPrice, fullPrice, currency, docHash, credito, promoVenceu, tx })
    if (phantomSub instanceof NextResponse) return phantomSub

    // Outra aba pode ter trocado de plano entre a leitura lá em cima e a trava: cobrar com os dados
    // antigos cobraria a diferença duas vezes. Com a trava na mão, confere se nada mudou.
    const { data: atualAgora, error: releituraErr } = await supabase
      .from('subscriptions')
      .select('id, status, plan, price, billing_cycle, current_period_end')
      .eq('user_id', user.id)
      .in('status', ['active', 'past_due'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const retrato = (s: typeof atualAgora | undefined) => s ? [s.id, s.status, s.plan, Number(s.price), s.billing_cycle, s.current_period_end].join('|') : ''
    if (releituraErr || retrato(atualAgora) !== retrato(existingActiveSub)) {
      if (releituraErr) console.error('[Checkout] Falha ao reler a assinatura depois da trava:', releituraErr.message)
      await supabase.from('subscriptions').delete().eq('id', phantomSub.id)
      return NextResponse.json({ error: releituraErr ? tx.internal : tx.subscriptionChanged }, { status: releituraErr ? 500 : 409 })
    }

    // Troca na mesma assinatura do gateway (ver trocar-no-lugar.ts).
    if (trocaNoLugar && adapter.updateSubscriptionPlan) {
      return await trocarNoLugar({
        supabase, adapter, gatewayName, gatewayPlan, user, plan, cycle, currency, lang, checkoutId, tx,
        existingActiveSub: existingActiveSub!, phantomSub, appliedCoupon, finalPrice, precoDoCiclo, prorate, pagoNoCiclo, cobraDiferenca, diferenca,
      })
    }

    // Fallback (gateways sem update nativo, troca entre gateways
    // diferentes, ou assinatura anterior sem gateway_subscription_id —
    // ex.: ativada via cupom de 100% off): garante que a assinatura
    // anterior nunca fica ativa em paralelo à nova.
    //
    // Este bloco cancelava a assinatura ANTERIOR aqui, ANTES de sequer tentar criar a nova — se
    // adapter.createSubscription falhasse mais abaixo (cartão recusado, erro do gateway), o catch
    // daquele bloco só apagava o lock e revertia o cupom, sem NENHUMA compensação pra assinatura
    // antiga já cancelada de verdade no gateway. Resultado: cliente ficava sem plano nenhum
    // (assinatura antiga cancelada, nova nunca criada), enquanto profiles/user_secrets continuavam
    // mostrando o plano antigo como ativo — entitlement órfão, reproduzido ao vivo.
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
    if (substituiAtual && (existingActiveSub!.gateway_subscription_id || precisaProcurar(existingActiveSub!))) {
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
      // A Asaas marca `remoteIp` como obrigatório na criação de assinatura por cartão (achado de
      // auditoria contra a doc oficial). Os demais gateways ignoram este campo. Em produção (atrás da
      // Vercel) sempre há um header confiável. Em dev local sem nenhum header de IP,
      // resolverIpConfiavel devolve null — sem fallback, a Asaas rejeitava com "remoteIp obrigatório"
      // mascarado por um 502 genérico. Mesmo fallback fixo já usado em tokenize-card/route.ts; não é
      // chave de rate limit, então não tem o problema de "balde compartilhado" que um IP fixo teria
      // ali.
      ip: resolverIpConfiavel(req.headers) ?? '127.0.0.1',
    }

    // Cupom de 100%: nada a cobrar, o plano é liberado aqui mesmo.
    if (finalPrice <= 0) {
      return await ativarSemCobranca({ supabase, user, plan, cycle, credito, phantomSub, appliedCoupon, tx, finalizarCancelamentoAntigo })
    }

    return await cobrarAssinaturaNova({ supabase, adapter, gatewayName, gatewayPlan, gatewayUser, paymentData, user, phantomSub, appliedCoupon, credito, tx, finalizarCancelamentoAntigo })
  } catch (err) {
    // Mesmo vazamento do achado acima, na rede de segurança final — não repassa err.message (pode
    // conter detalhe interno de gateway/banco) pro cliente.
    console.error('[Checkout] Error:', err)
    return NextResponse.json({ error: tx.internal }, { status: 500 })
  } finally {
    await soltarTrava?.()
  }
}
