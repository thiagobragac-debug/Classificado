import { createClient } from '@supabase/supabase-js'
import { logError } from '@/lib/monitoring'
import { SUPABASE_ANON, SUPABASE_URL } from '@/lib/supabase'

// Endereço que nunca existe (.invalid é reservado): o pedido abaixo só serve para o
// Supabase conferir o desafio anti-robô, cuja chave secreta fica guardada lá.
const EMAIL_SEM_CONTA = 'verificacao@tauzeclass.invalid'

/** 'ocupado' = não deu para conferir agora (limite cheio); a pessoa pode tentar de novo. */
export type ResultadoDesafio = 'ok' | 'recusado' | 'ocupado'

/** null = a Cloudflare não respondeu ou a chave está errada: confere pelo Supabase. */
async function conferirNaCloudflare(secret: string, token: string, ip: string | null): Promise<ResultadoDesafio | null> {
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5000),
    })
    const r = await res.json() as { success?: boolean; 'error-codes'?: string[] }
    if (r.success === true) return 'ok'
    const erros = r['error-codes'] ?? []
    if (!erros.length || erros.some(e => e.endsWith('-input-secret') || e === 'internal-error')) {
      logError(new Error(`conferência do desafio indisponível: ${erros.join(',') || res.status}`), { context: 'desafio' })
      return null
    }
    return 'recusado'
  } catch (err) {
    logError(err, { context: 'desafio' })
    return null
  }
}

/**
 * Com TURNSTILE_SECRET_KEY, confere direto na Cloudflare. Sem ela, usa o Supabase, que
 * limita esses pedidos por endereço: como todos saem do servidor, a cota é uma só para o
 * site inteiro e poucos computadores conseguem travar cadastro e recuperação de senha.
 */
export async function conferirDesafio(captchaToken: string | undefined, contexto: string, ip: string | null): Promise<ResultadoDesafio> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (secret) {
    if (!captchaToken || captchaToken.length > 2048) return 'recusado'
    const direto = await conferirNaCloudflare(secret, captchaToken, ip)
    if (direto) return direto
  }
  const anonimo = createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await anonimo.auth.resetPasswordForEmail(EMAIL_SEM_CONTA, captchaToken ? { captchaToken } : {})
  if (!error) return 'ok'
  console.warn(`[${contexto}] desafio recusado:`, error.code ?? error.status)
  return error.status === 429 ? 'ocupado' : 'recusado'
}
