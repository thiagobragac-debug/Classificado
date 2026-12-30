import { createHash } from 'node:crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { createAdminClient } from '@/lib/supabase-admin'
import { conferirDesafio } from '@/lib/seguranca/desafio'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { ipParaRateLimit, resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { enviarRecuperacao } from '@/lib/emails/acesso-emails'
import { logError } from '@/lib/monitoring'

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
  const desafio = await conferirDesafio(typeof body.captchaToken === 'string' ? body.captchaToken : undefined, 'recuperar-senha', ip)
  if (desafio === 'ocupado') {
    return NextResponse.json({ error: 'Busy' }, { status: 503, headers: { 'Retry-After': '60' } })
  }
  if (desafio !== 'ok') {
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
