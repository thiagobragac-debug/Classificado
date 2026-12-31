import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import { avisarCancelamento, avisarVencedores } from '@/lib/emails/auction-emails'

// Avisa quem deu o maior lance nos leilões encerrados e quem deu lance nos cancelados,
// e repete os avisos que falharam. O banco chama quando um leilão termina e uma vez por dia.
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[NotifyAuctionWinners] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { data, error } = await createAdminClient().from('auction_events').select('id, status').in('status', ['closed', 'cancelled'])
    .order('date', { ascending: false }).limit(100)
  if (error) {
    console.error('[NotifyAuctionWinners]', error.message)
    return NextResponse.json({ error: 'Falha ao ler os leilões.' }, { status: 500 })
  }
  const ids = (status: string) => (data ?? []).filter(l => l.status === status).map(l => l.id)
  const a = await avisarVencedores(ids('closed')), b = await avisarCancelamento(ids('cancelled'))
  return NextResponse.json({ enviados: a.enviados + b.enviados, falhas: a.falhas + b.falhas })
}
