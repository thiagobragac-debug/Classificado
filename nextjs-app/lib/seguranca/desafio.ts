import { createClient } from '@supabase/supabase-js'
import { SUPABASE_ANON, SUPABASE_URL } from '@/lib/supabase'

// Endereço que nunca existe (.invalid é reservado): o pedido abaixo só serve para o
// Supabase conferir o desafio anti-robô, cuja chave secreta fica guardada lá.
const EMAIL_SEM_CONTA = 'verificacao@tauzeclass.invalid'

export async function desafioValido(captchaToken: string | undefined, contexto: string): Promise<boolean> {
  const anonimo = createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { error } = await anonimo.auth.resetPasswordForEmail(EMAIL_SEM_CONTA, captchaToken ? { captchaToken } : {})
  if (error) console.warn(`[${contexto}] desafio recusado:`, error.code ?? error.status)
  return !error
}
