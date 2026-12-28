import { createHash } from 'node:crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { createAdminClient } from '@/lib/supabase-admin'
import { SUPABASE_ANON, SUPABASE_URL } from '@/lib/supabase'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { ipParaRateLimit, resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { enviarRecuperacao } from '@/lib/emails/acesso-emails'
import { logError } from '@/lib/monitoring'

// Endereço que nunca existe (.invalid é reservado): o pedido abaixo só serve para o
// Supabase conferir o desafio anti-robô, cuja chave secreta fica guardada lá.
const EMAIL_SEM_CONTA = 'verificacao@tauzeclass.invalid'

async function desafioValido(captchaToken: string | undefined): Promise<boolean> {
  const anonimo = createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await anonimo.auth.resetPasswordForEmail(EMAIL_SEM_CONTA, captchaToken ? { captchaToken } : {})
  if (error) console.warn('[recuperar-senha] desafio recusado:', error.code ?? error.status)
  return !error
}

// A resposta é a mesma exista ou não a conta, e o envio acontece depois dela:
// nem o texto nem a demora revelam quem tem cadastro.
export async function POST(request: NextRequest) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: { email?: unknown; captchaToken?: unknown; lang?: unknown }
  try {
    body = await lerJsonLimitado(request)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }
  const idioma = body.lang === 'es' ? 'es' : 'pt'

  const ip = resolverIpConfiavel(request.headers)
  if (ip && !(await dentroDoLimiteFallback({ bucket: `recuperar_ip_${ipParaRateLimit(ip)}`, limit: 5, windowSeconds: 600, logPrefix: 'recuperar-senha' }))) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }
  if (!(await desafioValido(typeof body.captchaToken === 'string' ? body.captchaToken : undefined))) {
    return NextResponse.json({ error: 'Captcha' }, { status: 400 })
  }

  after(async () => {
    try {
      const chave = createHash('sha256').update(email).digest('hex').slice(0, 32)
      if (!(await dentroDoLimiteFallback({ bucket: `recuperar_email_${chave}`, limit: 3, windowSeconds: 3600, logPrefix: 'recuperar-senha' }))) return
      await enviarRecuperacao(createAdminClient(), email, idioma)
    } catch (err) {
      logError(err, { context: 'recuperar-senha' })
    }
  })
  return NextResponse.json({ ok: true })
}
