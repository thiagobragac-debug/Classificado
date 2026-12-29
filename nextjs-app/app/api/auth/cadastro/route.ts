import { createHash } from 'node:crypto'
import { after, NextRequest, NextResponse } from 'next/server'
import { criarConta, filtrarPerfil } from '@/lib/contas/criar-conta'
import { enviarConfirmacao } from '@/lib/emails/acesso-emails'
import { logError } from '@/lib/monitoring'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { desafioValido } from '@/lib/seguranca/desafio'
import { ipParaRateLimit, resolverIpConfiavel } from '@/lib/seguranca/ip-utils'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { createAdminClient } from '@/lib/supabase-admin'

// Cria a conta e manda o link de confirmação. Com `reenviar`, só manda outro link.
// A resposta é a mesma exista ou não a conta, e o trabalho acontece depois dela:
// nem o texto nem a demora revelam quem tem cadastro.
export async function POST(request: NextRequest) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  let body: Record<string, unknown>
  try {
    body = await lerJsonLimitado(request) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const texto = (v: unknown) => (typeof v === 'string' ? v : '')
  const email = texto(body?.email).trim().toLowerCase()
  const senha = texto(body?.password)
  const nome = texto(body?.name).trim()
  const reenviar = body?.reenviar === true
  const emailOk = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  // Mesma regra de senha da tela; 72 é o limite do Supabase.
  const senhaOk = senha.length >= 8 && senha.length <= 72 && /[A-Za-z]/.test(senha) && /\d/.test(senha)
  if (!emailOk || (!reenviar && (!senhaOk || nome.length < 3 || nome.length > 120))) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }
  const idioma = body.lang === 'es' ? 'es' : 'pt'
  const destino = texto(body.destino).slice(0, 300)

  const ip = resolverIpConfiavel(request.headers)
  if (ip && !(await dentroDoLimiteFallback({ bucket: `cadastro_ip_${ipParaRateLimit(ip)}`, limit: 10, windowSeconds: 600, logPrefix: 'cadastro' }))) {
    return NextResponse.json({ error: 'Too Many Requests' }, { status: 429 })
  }
  if (!(await desafioValido(texto(body.captchaToken) || undefined, 'cadastro'))) {
    return NextResponse.json({ error: 'Captcha' }, { status: 400 })
  }

  after(async () => {
    try {
      const chave = createHash('sha256').update(email).digest('hex').slice(0, 32)
      if (!(await dentroDoLimiteFallback({ bucket: `cadastro_email_${chave}`, limit: 5, windowSeconds: 3600, logPrefix: 'cadastro' }))) return
      const admin = createAdminClient()
      if (reenviar) await enviarConfirmacao(admin, email, idioma, { destino })
      else await criarConta(admin, { email, senha, nome, perfil: filtrarPerfil(body.perfil), idioma, destino })
    } catch (err) {
      logError(err, { context: 'cadastro' })
    }
  })
  return NextResponse.json({ ok: true })
}
