import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { NextResponse } from 'next/server'
import { devolverCuponsSemPagamento } from '@/lib/gateways/cupom-devolucao'
import { createAdminClient } from '@/lib/supabase-admin'
import { createClient } from '@/lib/supabase-server'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'

// BUG CORRIGIDO (validação do zero, rodada 6): toda mensagem desta rota
// voltava em português regardless do idioma ativo (tc_lang) — o
// CheckoutModal sempre prefere data.error (quando presente) à sua própria
// tradução local, então um usuário em espanhol via erro de cupom em
// português no momento mais crítico do checkout.
// BUG CORRIGIDO (auditoria de segurança, 2026-08-31): as 3 mensagens
// distintas (invalidOrInactive/expired/usageLimitReached) formavam um
// oráculo — qualquer autenticado descobria se um código específico EXISTE e
// em que estado está, sem precisar resgatá-lo (útil pra enumerar cupons
// privados/de referência). Colapsadas numa única mensagem genérica, mesmo
// padrão que app/api/checkout/route.ts (couponInvalid) já usa pra todo
// cupom que não pode ser aplicado — a validação que de fato cobra permanece
// 100% correta e inalterada, só a mensagem de preview deixou de diferenciar
// os 3 casos.
const ERRORS = {
  pt: {
    codeRequired: 'Código obrigatório.',
    notAuthenticated: 'Não autenticado.',
    tooManyAttempts: 'Muitas tentativas. Aguarde um momento.',
    couponInvalid: 'Cupom inválido, expirado ou com limite de usos esgotado.',
    couponAlreadyUsed: 'Você já usou este cupom. Cada cupom vale uma única vez por conta.',
    couponFullAnnual: 'Cupom de 100% de desconto não vale para o plano anual. Escolha o plano mensal.',
    internal: 'Erro interno.',
  },
  es: {
    codeRequired: 'Código obligatorio.',
    notAuthenticated: 'No autenticado.',
    tooManyAttempts: 'Demasiados intentos. Espera un momento.',
    couponInvalid: 'Cupón inválido, vencido o con límite de usos agotado.',
    couponAlreadyUsed: 'Ya usaste este cupón. Cada cupón vale una sola vez por cuenta.',
    couponFullAnnual: 'El cupón de 100% de descuento no vale para el plan anual. Elige el plan mensual.',
    internal: 'Error interno.',
  },
} as const

// Preview de cupom pro CheckoutModal ("Aplicar cupom"): antes lia a tabela
// `coupons` direto com a anon key — parou de funcionar quando a RLS de
// coupons virou admin-only (revisão de regras de negócio, 2026-08-25: a
// mesma tabela permitia SELECT/INSERT/UPDATE/DELETE pra qualquer
// autenticado, incluindo criar o próprio cupom de 100% off). A validação
// que de fato vale (a que cobra) já era 100% server-side em
// app/api/checkout/route.ts — esta rota só repete essa checagem pra dar o
// preview visual, sem nunca expor `id`/`usage_count`/`max_uses` da tabela.
//
// GAP CORRIGIDO (3ª varredura de pré-lançamento): esta rota ia direto de
// req.json() pra uma query com createAdminClient() (service role, ignora
// RLS) sem autenticação nem rate limit — 25 requisições seguidas em
// sequência, todas 200, permitindo enumerar/testar códigos de cupom sem
// limite. proxy.ts só cobre /login e /auth (~linhas 224-245), nada de
// /api/* — cada rota precisa da própria proteção.
//
// Mesmo padrão de auth+rate limit de app/api/checkout/route.ts
// (check_rate_limit, RPC com janela no Postgres), mas com uma diferença
// deliberada: checkout/route.ts autentica via header Authorization: Bearer
// (CheckoutModal manda `session.access_token` explicitamente pra essa
// rota). Esta rota é chamada pelo CheckoutModal com um fetch simples,
// same-origin, sem esse header — só com os cookies de sessão. Autenticar
// via Bearer aqui quebraria a validação de cupom em produção (sempre
// 401), então usa-se o client de cookies (createClient(), o mesmo padrão
// de app/api/contact-seller/route.ts) para pegar o usuário da sessão.
export async function POST(req: Request) {
  if (isForbiddenOrigin(req)) {
    return NextResponse.json({ valid: false, error: 'Forbidden' }, { status: 403 })
  }
  const lang = await getRequestLang()
  const tx = ERRORS[lang]
  try {
    const { code, billingCycle } = await lerJsonLimitado(req)
    if (!code || typeof code !== 'string') {
      return NextResponse.json({ valid: false, error: tx.codeRequired }, { status: 400 })
    }

    const authClient = await createClient()
    const { data: { user } } = await authClient.auth.getUser()
    if (!user) {
      return NextResponse.json({ valid: false, error: tx.notAuthenticated }, { status: 401 })
    }

    // Limite mais folgado que /api/checkout (10/60s): errar o código do
    // cupom algumas vezes é uso legítimo — o objetivo aqui é barrar
    // força-bruta automatizada, não atrapalhar quem digita errado.
    const permitido = await dentroDoLimiteFallback({
      bucket: `validate_coupon_${user.id}`,
      limit: 20,
      logPrefix: 'validate-coupon',
    })
    if (!permitido) {
      return NextResponse.json({ valid: false, error: tx.tooManyAttempts }, { status: 429 })
    }

    const supabase = createAdminClient()
    // A própria tentativa não paga do cliente pode estar segurando a última vaga.
    await devolverCuponsSemPagamento(supabase, user.id)
    const { data: coupon } = await supabase
      .from('coupons')
      .select('id, discount_type, discount_value, discount_value_usd, is_active, valid_until, usage_count, max_uses')
      .eq('code', code.toUpperCase())
      .eq('is_active', true)
      .single()

    if (!coupon) {
      return NextResponse.json({ valid: false, error: tx.couponInvalid })
    }
    if (coupon.valid_until && new Date(coupon.valid_until) < new Date()) {
      return NextResponse.json({ valid: false, error: tx.couponInvalid })
    }
    if (coupon.max_uses && coupon.usage_count >= coupon.max_uses) {
      return NextResponse.json({ valid: false, error: tx.couponInvalid })
    }

    const { data: jaUsou } = await supabase.rpc('coupon_used_by_user', { p_coupon_id: coupon.id, p_user_id: user.id })
    if (jaUsou) {
      return NextResponse.json({ valid: false, error: tx.couponAlreadyUsed })
    }
    // Prévia do caso comum; o checkout confere de novo pelo preço final (um
    // cupom de valor fixo também pode zerar a cobrança).
    if (billingCycle === 'annual' && coupon.discount_type === 'percentage' && Number(coupon.discount_value) >= 100) {
      return NextResponse.json({ valid: false, error: tx.couponFullAnnual })
    }

    return NextResponse.json({
      valid: true,
      discount_type: coupon.discount_type,
      discount_value: coupon.discount_value,
      discount_value_usd: coupon.discount_value_usd,
    })
  } catch (err: any) {
    console.error('[validate-coupon] Error:', err)
    return NextResponse.json({ valid: false, error: tx.internal }, { status: 500 })
  }
}
