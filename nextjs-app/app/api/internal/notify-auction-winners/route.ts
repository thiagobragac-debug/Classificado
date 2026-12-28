import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import { avisarVencedores } from '@/lib/emails/auction-emails'

// Avisa quem deu o maior lance nos leilões que o banco encerrou sozinho (48 h
// depois da data) e repete os avisos que falharam. Chamada por
// .github/workflows/daily-cron.yml.
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[NotifyAuctionWinners] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { data, error } = await createAdminClient().from('auction_events').select('id').eq('status', 'closed')
    .order('date', { ascending: false }).limit(50)
  if (error) {
    console.error('[NotifyAuctionWinners]', error.message)
    return NextResponse.json({ error: 'Falha ao ler os leilões.' }, { status: 500 })
  }
  return NextResponse.json(await avisarVencedores((data ?? []).map(l => l.id)))
}
