import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { consultaDeBusca } from '@/lib/anuncios/busca-texto'
import { normalizeCountry } from '@/lib/local/geo-utils'
import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON } from '@/lib/supabase'
import { sanitizeHtml } from '@/lib/seguranca/sanitize'
import { urlDoStoragePublico } from '@/lib/anuncios/storage-url'
import {
  authenticateApiKey,
  hasPermission,
  checkRateLimit,
  logRequest,
  apiError,
  corsHeaders,
  rateLimitHeaders,
  getServiceClient,
  parsePagination,
} from '@/lib/seguranca/api-auth'

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders('GET, POST, OPTIONS') })
}

// ─── GET /api/v1/ads ──────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  const startTime = Date.now()
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false } })

  const auth = await authenticateApiKey(request)
  if (!auth.ok || !auth.apiKey) return apiError(auth.error!, auth.status!)
  const apiKey = auth.apiKey

  if (!hasPermission(apiKey, 'read_ads')) {
    logRequest({ apiKey, request, statusCode: 403, durationMs: Date.now() - startTime })
    return apiError('Forbidden: this key does not have read_ads permission', 403)
  }

  const rateLimit = await checkRateLimit(apiKey)
  if (!rateLimit.allowed) {
    logRequest({ apiKey, request, statusCode: 429, durationMs: Date.now() - startTime })
    return apiError(`Rate limit exceeded. Retry after: ${rateLimit.resetAt}`, 429, { retry_after: rateLimit.resetAt })
  }

  const { searchParams } = new URL(request.url)
  const category  = searchParams.get('category')
  const country   = searchParams.get('country')
  const state     = searchParams.get('state')
  const city      = searchParams.get('city')
  const search    = searchParams.get('search')
  const featured  = searchParams.get('featured') === 'true'
  const { page, limit, from, invalid } = parsePagination(searchParams, { defaultLimit: 20, maxLimit: 50 })
  if (invalid) {
    logRequest({ apiKey, request, statusCode: 400, durationMs: Date.now() - startTime })
    return apiError('Invalid page/limit parameter: must be a positive integer', 400)
  }

  const filtrar = <T,>(consulta: T): T => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- o tipo da consulta do supabase-js não fecha em função genérica
    let q = (consulta as any).eq('status', 'active')
    if (category) q = q.eq('category_id', category)
    if (country)  q = q.eq('country', normalizeCountry(country.trim().length === 2 ? country.trim().toUpperCase() : country.trim()) || country)
    if (state)    q = q.eq('state', state)
    if (city)     q = q.eq('city', city)
    if (featured) q = q.eq('featured', true)
    if (search)   q = q.textSearch('search_vector', consultaDeBusca(search), { config: 'portuguese' })
    return q
  }
  const { data, error, count } = await filtrar(supabase
    .from('ads')
    .select(
      'id, title_pt, title_es, description, price, currency, price_unit_pt, negotiable, condition, status, featured, images, category_id, city, state, country, location_text, views_count, created_at, expires_at, profiles!user_id(name, avatar_url, verified)',
      { count: 'exact' }
    )
    .order('featured', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, from + limit - 1))
  const durationMs = Date.now() - startTime

  // Página além da última: o banco responde com erro (PGRST103). Para o parceiro é só uma lista vazia.
  const alemDoFim = error?.code === 'PGRST103'
  if (error && !alemDoFim) {
    logRequest({ apiKey, request, statusCode: 500, durationMs })
    return apiError('Internal server error', 500)
  }
  const total = alemDoFim ? (await filtrar(supabase.from('ads').select('id', { count: 'exact', head: true }))).count : count

  logRequest({ apiKey, request, statusCode: 200, durationMs })

  const totalPages = total ? Math.ceil(total / limit) : 1
  return Response.json(
    { data: data ?? [], meta: { page, limit, total, total_pages: totalPages, has_more: page < totalPages } },
    { status: 200, headers: { ...corsHeaders('GET, OPTIONS'), ...rateLimitHeaders(apiKey, rateLimit.remaining, rateLimit.resetAt), 'X-Response-Time': `${durationMs}ms` } }
  )
}

// ─── POST /api/v1/ads ─────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  const startTime = Date.now()
  // Escrita usa service_role. A anon key não tem policy de INSERT em `ads`
  // (a policy exige auth.uid() = user_id, e aqui não há sessão de usuário),
  // então este insert falhava por RLS. A alternativa seria uma policy
  // `WITH CHECK (true)`, mas ela valeria para qualquer visitante do site —
  // a anon key está no bundle do browser. Ver
  // supabase/migrations/20260724_api_rls_fixes.sql.
  //
  // A autorização é da camada de aplicação: API key válida, permissão
  // write_ads, rate limit e o payload em allowlist montado abaixo.
  const supabase = getServiceClient()

  const auth = await authenticateApiKey(request)
  if (!auth.ok || !auth.apiKey) return apiError(auth.error!, auth.status!)
  const apiKey = auth.apiKey

  if (!hasPermission(apiKey, 'write_ads')) {
    logRequest({ apiKey, request, statusCode: 403, durationMs: Date.now() - startTime })
    return apiError('Forbidden: this key does not have write_ads permission', 403)
  }

  // BUG MÉDIO CORRIGIDO (reteste do site, 2026-08-25): o campo "Ambiente"
  // (Sandbox/Produção) da chave era puramente cosmético — nenhuma rota
  // olhava pra ele, então uma chave marcada "Sandbox" criava anúncio real
  // de verdade em produção (confirmado ao vivo no reteste). Não existe
  // isolamento de dado real entre ambientes nesta base — a interpretação
  // mais segura sem isso é: chave sandbox nunca escreve, só lê.
  if (apiKey.environment === 'sandbox') {
    logRequest({ apiKey, request, statusCode: 403, durationMs: Date.now() - startTime })
    return apiError('Forbidden: sandbox keys are read-only — writes always affect real production data', 403)
  }

  const rateLimit = await checkRateLimit(apiKey)
  if (!rateLimit.allowed) {
    logRequest({ apiKey, request, statusCode: 429, durationMs: Date.now() - startTime })
    return apiError(`Rate limit exceeded. Retry after: ${rateLimit.resetAt}`, 429, { retry_after: rateLimit.resetAt })
  }

  // Parse body
  let body: Record<string, unknown>
  try {
    body = await lerJsonLimitado(request, 256 * 1024)
  } catch {
    return apiError('Invalid JSON body', 400)
  }

  // Required fields validation
  const required = ['title_pt', 'category_id', 'price', 'currency', 'country']
  for (const field of required) {
    if (!body[field]) {
      return apiError(`Missing required field: ${field}`, 400)
    }
  }

  // BUG CORRIGIDO (varredura de segurança): o comentário original já dizia
  // "only full_access keys may specify an arbitrary user_id", mas a checagem
  // abaixo dele só repetia a mesma condição de write_ads/full_access já
  // validada por hasPermission() logo acima — redundante, nunca bloqueava
  // nada. Qualquer chave write_ads (sem full_access) conseguia criar
  // anúncio em nome de QUALQUER user_id existente, sem consentimento do
  // dono. Não existe conceito de "usuário vinculado à chave" neste modelo
  // (confirmado em app/(admin)/admin/api-keys/page.tsx), então não há
  // user_id "seguro" pra uma chave sem full_access usar — a única correção
  // consistente com a intenção documentada é exigir full_access mesmo.
  if (!body.user_id) {
    return apiError('Missing required field: user_id', 400)
  }
  if (!hasPermission(apiKey, 'full_access')) {
    return apiError('Forbidden: creating an ad on behalf of another user requires the full_access permission', 403)
  }

  // Sanitize and build payload — only allow safe fields via API
  // Images and tags: sanitize each item to string to prevent object injection
  // Só URLs https do Storage do próprio projeto: um host fora da lista de
  // imagens do Next quebra a página do anúncio, e video_url vai direto para
  // <video src>.
  const urlDoStorage = (v: unknown) => urlDoStoragePublico(v)
  const safeImages: string[] = []
  if (Array.isArray(body.images)) {
    for (const img of body.images.slice(0, 10)) {
      const url = urlDoStorage(img)
      if (!url) return apiError('Invalid image URL: images must be https URLs from the platform storage', 400)
      safeImages.push(url)
    }
  }
  let safeVideoUrl: string | null = null
  if (body.video_url) {
    safeVideoUrl = urlDoStorage(body.video_url)
    if (!safeVideoUrl) return apiError('Invalid video_url: must be an https URL from the platform storage', 400)
  }
  const safeTags = Array.isArray(body.tags_pt)
    ? body.tags_pt.slice(0, 20).map((t: unknown) => String(t).trim().slice(0, 60)).filter(Boolean)
    : []

  // O site filtra pelo nome do país: "BR" gravado aqui deixava o anúncio fora da
  // busca por país.
  const paisEnviado = String(body.country).trim()
  const pais = normalizeCountry(paisEnviado.length === 2 ? paisEnviado.toUpperCase() : paisEnviado)
  if (!pais) return apiError('Invalid country: use BR, AR, UY or PY', 400)

  const payload = {
    title_pt:      String(body.title_pt).slice(0, 200),
    title_es:      body.title_es ? String(body.title_es).slice(0, 200) : null,
    // BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): DOMPurify.sanitize()
    // sem config (allowlist default, permite <img>/style/etc.) trocado pela
    // mesma allowlist restrita usada no resto do projeto (lib/seguranca/sanitize.ts).
    description:   body.description ? sanitizeHtml(String(body.description).slice(0, 5000)) : null,
    price:         Number(body.price),
    currency:      String(body.currency || 'BRL').toUpperCase().slice(0, 3),
    price_unit_pt: body.price_unit_pt ? String(body.price_unit_pt).slice(0, 50) : null,
    negotiable:    Boolean(body.negotiable ?? false),
    condition:     body.condition ? String(body.condition).slice(0, 50) : null,
    category_id:   String(body.category_id).slice(0, 100),
    country:       pais,
    state:         body.state ? String(body.state).slice(0, 50) : null,
    city:          body.city ? String(body.city).slice(0, 100) : null,
    location_text: body.location_text ? String(body.location_text).slice(0, 200) : null,
    images:        safeImages,
    tags_pt:       safeTags,
    video_url:     safeVideoUrl,
    user_id:       String(body.user_id),
    // BUG CORRIGIDO (revisão de regras de negócio, 2026-08-25): nascia
    // 'active' direto, pulando a moderação que todo outro caminho de
    // criação de anúncio (o wizard do site) sempre respeita — a mesma
    // promessa feita ao usuário ("seu anúncio ficará disponível após
    // revisão em até 24h") também vale pra anúncio entrando via API de
    // parceiro.
    status:        'pending' as const,
  }

  // Validate price
  if (isNaN(payload.price) || payload.price < 0) {
    return apiError('Invalid price value', 400)
  }

  const { data, error } = await supabase.from('ads').insert(payload).select('id, title_pt, status, created_at').single()
  const durationMs = Date.now() - startTime

  if (error) {
    // Sanitize DB errors — never expose internal constraint/table names to API consumers
    const safeMsg = error.code === '23503' ? 'Invalid user_id or category_id: referenced record does not exist'
                  : error.code === '23505' ? 'Duplicate entry'
                  : error.code === '23514' ? 'Validation constraint failed'
                  : 'Failed to create ad'
    const safeStatus = error.code?.startsWith('23') ? 400 : 500
    logRequest({ apiKey, request, statusCode: safeStatus, durationMs })
    return apiError(safeMsg, safeStatus)
  }

  logRequest({ apiKey, request, statusCode: 201, durationMs })

  return Response.json(
    { data, message: 'Ad created successfully' },
    { status: 201, headers: { ...corsHeaders('GET, POST, OPTIONS'), ...rateLimitHeaders(apiKey, rateLimit.remaining, rateLimit.resetAt), 'X-Response-Time': `${durationMs}ms` } }
  )
}
