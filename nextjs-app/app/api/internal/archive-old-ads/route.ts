import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import { comMiniaturas } from '@/lib/anuncios/ad-image-variants'

// Arquiva anúncios parados há mais de 180 dias, até 50 por dia. A regra e a
// proteção das conversas estão em arquivar_anuncios_antigos() (migration
// 20261226120000); aqui só se apagam as fotos e os vídeos que ficaram sem uso.
// Chamada todo dia pelo banco (tabela rotinas_diarias).
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[ArchiveOldAds] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase.rpc('arquivar_anuncios_antigos', { p_limite: 50 })
  if (error) {
    console.error('[ArchiveOldAds] Falha ao arquivar:', error.message)
    return NextResponse.json({ error: 'Falha ao arquivar anúncios antigos.' }, { status: 500 })
  }

  const linhas = (data ?? []) as { anuncio_id: string; fotos_sem_uso: string[] | null; video_sem_uso?: string | null }[]
  const caminhos = [...new Set(linhas.flatMap(l => l.fotos_sem_uso ?? []))]
    .map(url => url.split('/storage/v1/object/public/ad-images/')[1]?.split('?')[0])
    .filter((p): p is string => !!p)

  // Os anúncios já estão arquivados: se a limpeza falhar, sobram arquivos no
  // Storage e o cron acusa a falha.
  let falhas = 0
  const arquivos = comMiniaturas(caminhos)
  for (let i = 0; i < arquivos.length; i += 100) {
    const { error: erroFotos } = await supabase.storage.from('ad-images').remove(arquivos.slice(i, i + 100))
    if (erroFotos) {
      falhas++
      console.error('[ArchiveOldAds] Falha ao apagar fotos:', erroFotos.message)
    }
  }
  const videos = linhas.map(l => l.video_sem_uso?.split('/storage/v1/object/public/ad-videos/')[1]).filter((p): p is string => !!p)
  if (videos.length) {
    const { error: erroVideos } = await supabase.storage.from('ad-videos').remove(videos)
    if (erroVideos) {
      falhas++
      console.error('[ArchiveOldAds] Falha ao apagar vídeos:', erroVideos.message)
    }
  }

  // Arquivos enviados que nenhuma tela usa há 60 dias (foto tirada do anúncio, anúncio nunca terminado).
  // Quem decide é arquivos_sem_uso(), no banco; os enviados antes de 2027 não entram.
  const { data: soltos, error: soltosErr } = await supabase.rpc('arquivos_sem_uso', { p_limite: 200 })
  if (soltosErr) {
    falhas++
    console.error('[ArchiveOldAds] Falha ao listar arquivos sem uso:', soltosErr.message)
  }
  const porBalde = new Map<string, string[]>()
  for (const { balde, nome } of (soltos ?? []) as { balde: string; nome: string }[]) porBalde.set(balde, [...(porBalde.get(balde) ?? []), nome])
  let semUso = 0
  for (const [balde, nomes] of porBalde) {
    for (let i = 0; i < nomes.length; i += 100) {
      const lote = nomes.slice(i, i + 100)
      const { error: erroSoltos } = await supabase.storage.from(balde).remove(lote)
      if (erroSoltos) {
        falhas++
        console.error('[ArchiveOldAds] Falha ao apagar arquivos sem uso:', erroSoltos.message)
      } else semUso += lote.length
    }
  }
  return NextResponse.json({ arquivados: linhas.length, fotos: caminhos.length, videos: videos.length, semUso, falhas })
}
