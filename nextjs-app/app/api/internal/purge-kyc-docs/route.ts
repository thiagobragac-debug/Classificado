import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'

/** Por quanto tempo documento e selfie ficam guardados depois da decisão. */
const DIAS_DE_GUARDA = 180
const CAMPOS = ['document_front', 'document_back', 'selfie'] as const

// Apaga as fotos de documento dos pedidos já decididos. A decisão, o motivo e a data ficam.
// Chamada pela rotina diária do banco (rotinas_diarias).
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()
  const { data, error } = await admin.from('verification_requests')
    .select('id, user_id, document_front, document_back, selfie')
    .in('status', ['approved', 'rejected'])
    .lt('updated_at', new Date(Date.now() - DIAS_DE_GUARDA * 86_400_000).toISOString())
    .or(CAMPOS.map(c => `${c}.not.is.null`).join(','))
    .limit(50)
  if (error) {
    console.error('[purge-kyc-docs]', error.message)
    return NextResponse.json({ error: 'Falha ao ler os pedidos.' }, { status: 500 })
  }

  let pedidos = 0, falhas = 0
  for (const p of data ?? []) {
    // O caminho foi gravado por quem pediu: só apaga o que está na pasta da própria pessoa.
    const arquivos = CAMPOS.map(c => p[c] as string | null).filter((c): c is string => !!c && !!p.user_id && c.startsWith(`${p.user_id}/`) && !c.includes('..'))
    const { error: e1 } = arquivos.length ? await admin.storage.from('kyc-docs').remove(arquivos) : { error: null }
    const { error: e2 } = e1 ? { error: null } : await admin.from('verification_requests').update({ document_front: null, document_back: null, selfie: null }).eq('id', p.id)
    if (e1 || e2) {
      falhas++
      console.error(`[purge-kyc-docs] ${p.id}:`, (e1 ?? e2)!.message)
    } else pedidos++
  }
  return NextResponse.json({ pedidos, falhas })
}
