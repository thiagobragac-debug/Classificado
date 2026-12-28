import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabase-admin'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { sendEmail } from '@/lib/emails/send-email'
import { idiomaDoDestinatario, urlDaImagem } from '@/lib/emails/message-emails'
import { montarEmailDecisao, type Decisao } from '@/lib/emails/ad-decision-email'
import { formatPrice } from '@/lib/currency'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const STATUS_DA_DECISAO: Record<Decisao, string> = { aprovado: 'active', recusado: 'rejected' }

// Avisa o vendedor por e-mail que o anúncio foi aprovado ou recusado. A decisão
// já foi gravada pela tela; aqui só entra anúncio que esteja mesmo nessa situação.
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
  const { data: caller } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
  }

  const body = await lerJsonLimitado(request).catch(() => null) as { adIds?: unknown; decisao?: unknown } | null
  const ids = body?.adIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every(i => typeof i === 'string' && UUID.test(i))) {
    return NextResponse.json({ error: '`adIds` deve ter de 1 a 50 identificadores' }, { status: 400 })
  }

  const decisao = body?.decisao
  if (decisao !== 'aprovado' && decisao !== 'recusado') {
    return NextResponse.json({ error: '`decisao` deve ser aprovado ou recusado' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: ads, error } = await admin.from('ads')
    .select('id, user_id, slug, title_pt, title_es, rejection_reason, price, currency, images, city, state')
    .in('id', [...new Set(ids)]).eq('status', STATUS_DA_DECISAO[decisao])
  if (error) {
    console.error('[notify-ad-decision] leitura:', error.message)
    return NextResponse.json({ error: 'Falha ao ler os anúncios' }, { status: 500 })
  }

  const donos = [...new Set((ads ?? []).map(a => a.user_id))]
  const { data: perfis } = await admin.from('profiles').select('id, country').in('id', donos)
  const pais = new Map((perfis ?? []).map(p => [p.id, p.country]))

  let enviados = 0, falhas = 0
  // Alimenta o "E-mail enviado" da lista. Sem o registro, o e-mail já saiu: só vai para o log.
  const registrar = async (adId: string, enviado: boolean) => {
    const { error: erro } = await admin.from('avisos_anuncio').insert({ ad_id: adId, decisao, enviado })
    if (erro) console.error(`[notify-ad-decision] registro do anúncio ${adId}:`, erro.message)
  }
  // Um por vez: o provedor de e-mail limita envios por segundo.
  for (const ad of ads ?? []) {
    try {
      const { data } = await admin.auth.admin.getUserById(ad.user_id)
      if (!data?.user?.email) { falhas++; await registrar(ad.id, false); continue }
      const idioma = idiomaDoDestinatario(pais.get(ad.user_id))
      const m = montarEmailDecisao({
        decisao, idioma, adId: ad.id, slug: ad.slug, motivo: ad.rejection_reason,
        precoFormatado: Number(ad.price) > 0 ? formatPrice(Number(ad.price), ad.currency, idioma) : null,
        local: [ad.city, ad.state].filter(Boolean).join(', ') || null,
        imagemUrl: urlDaImagem(Array.isArray(ad.images) ? ad.images[0] : null),
        titulo: (idioma === 'es' && ad.title_es) || ad.title_pt || '',
      })
      await sendEmail({ to: data.user.email, ...m })
      enviados++
      await registrar(ad.id, true)
    } catch (err) {
      falhas++
      await registrar(ad.id, false)
      console.error(`[notify-ad-decision] anúncio ${ad.id}:`, err instanceof Error ? err.message : err)
    }
  }
  return NextResponse.json({ enviados, falhas })
}
