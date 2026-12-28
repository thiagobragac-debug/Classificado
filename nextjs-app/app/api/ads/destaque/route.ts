import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { createClient } from '@/lib/supabase-server'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { getRequestLang } from '@/lib/idioma/api-lang'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'

const TEXTOS = {
  pt: {
    semLogin: 'Entre na sua conta para continuar.', muitas: 'Muitas tentativas. Aguarde um momento.',
    invalido: 'Pedido inválido.', naoAchei: 'Anúncio não encontrado.', bloqueado: 'Sua conta está bloqueada.',
    soAtivo: 'Só é possível destacar um anúncio ativo.',
    limite: 'Você já usa todos os destaques do seu plano. Retire o destaque de outro anúncio e tente de novo.',
    semPlano: 'Os destaques fazem parte dos planos pagos.', erro: 'Não foi possível alterar o destaque. Tente de novo.',
  },
  es: {
    semLogin: 'Inicia sesión para continuar.', muitas: 'Demasiados intentos. Espera un momento.',
    invalido: 'Solicitud inválida.', naoAchei: 'Anuncio no encontrado.', bloqueado: 'Tu cuenta está bloqueada.',
    soAtivo: 'Solo se puede destacar un anuncio activo.',
    limite: 'Ya usas todos los destacados de tu plan. Quita el destacado de otro anuncio e inténtalo de nuevo.',
    semPlano: 'Los destacados son parte de los planes de pago.', erro: 'No se pudo cambiar el destacado. Inténtalo de nuevo.',
  },
} as const

/**
 * O assinante liga ou desliga o destaque de um anúncio dele. O banco só deixa o
 * servidor mexer nessa coluna, e é ele (guard_ad_featured) que faz valer o limite
 * do plano e a regra de só destacar anúncio ativo.
 */
export async function POST(req: Request) {
  const t = TEXTOS[await getRequestLang()]
  const erro = (error: string, status: number) => NextResponse.json({ error }, { status })
  try {
    if (isForbiddenOrigin(req)) return erro(t.invalido, 403)
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (!user) return erro(t.semLogin, 401)
    if (!(await dentroDoLimiteFallback({ bucket: `destaque_${user.id}`, limit: 30, logPrefix: 'destaque' }))) return erro(t.muitas, 429)

    const { adId, destacar } = await lerJsonLimitado(req)
    if (typeof adId !== 'string' || !/^[0-9a-f-]{36}$/i.test(adId) || typeof destacar !== 'boolean') return erro(t.invalido, 400)

    const supabase = createAdminClient()
    const { data: conta, error: contaErr } = await supabase.from('user_secrets').select('is_blocked').eq('id', user.id).maybeSingle()
    if (contaErr) throw new Error(contaErr.message)
    if (conta?.is_blocked) return erro(t.bloqueado, 403)

    const { data, error } = await supabase.from('ads')
      .update({ featured: destacar }).eq('id', adId).eq('user_id', user.id).neq('status', 'deleted').select('id')
    if (error) {
      if (error.message.includes('anuncio ativo')) return erro(t.soAtivo, 409)
      if (error.message.includes('destaques simultaneos')) return erro(/limite de 0 /.test(error.message) ? t.semPlano : t.limite, 409)
      throw new Error(error.message)
    }
    if (!data?.length) return erro(t.naoAchei, 404)
    return NextResponse.json({ success: true, featured: destacar })
  } catch (err) {
    console.error('[Destaque] Erro:', err instanceof Error ? err.message : err)
    return erro(t.erro, 500)
  }
}
