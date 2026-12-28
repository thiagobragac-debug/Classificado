import { NextResponse, after, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { avisarLanceSuperado } from '@/lib/emails/auction-emails'

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// O lance é gravado direto no banco pelo navegador (place_lot_bid_atomic); a
// tela chama esta rota em seguida para o servidor avisar quem foi superado. Só
// aceita o próprio lance, e cada lance superado gera no máximo um e-mail.
export async function POST(request: NextRequest) {
  if (isForbiddenOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await lerJsonLimitado(request).catch(() => null) as { bidId?: unknown } | null
  const bidId = body?.bidId
  if (typeof bidId !== 'string' || !UUID.test(bidId)) return NextResponse.json({ error: 'invalid_payload' }, { status: 400 })

  after(() => avisarLanceSuperado(bidId, user.id))
  return NextResponse.json({ ok: true }, { status: 202 })
}
