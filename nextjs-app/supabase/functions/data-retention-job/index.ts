import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
// Segredo dedicado (recomendado — ver auditoria de segurança, 2026-08-30):
// `supabase secrets set EDGE_CRON_SECRET=<valor aleatório>` e configurar o
// mesmo valor no header Authorization do agendamento (Dashboard > Edge
// Functions > Schedule). Sem essa env var, cai no padrão anterior (a própria
// service role key como bearer) por compatibilidade — mas evite deixar assim:
// a chave mais poderosa do projeto trafegando em header HTTP roteado por um
// agendador externo é exposição desnecessária.
const CRON_SECRET = Deno.env.get('EDGE_CRON_SECRET') || SERVICE_KEY

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // BUG CORRIGIDO (auditoria de segurança, 2026-08-30, achado crítico): esta
  // função deleta anúncios reais (via service_role, bypassando RLS) e não
  // validava nenhuma autenticação — qualquer pessoa que descobrisse a URL
  // pública podia invocá-la repetidamente (DoS de custo de execução, e
  // exclusão de dados de produção sem autorização nenhuma). Mesmo padrão já
  // usado em notify-expiring-keys/index.ts.
  const authHeader = req.headers.get('Authorization')
  if (!CRON_SECRET || authHeader !== `Bearer ${CRON_SECRET}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Quem decide o que sai é o banco: arquivar_anuncios_antigos() (migration
    // 20261226120000) preserva anúncio com conversa, denúncia, transação ou
    // leilão, e só devolve foto que ninguém mais usa. A execução diária é
    // /api/internal/archive-old-ads, no site; esta função é o caminho manual.
    const { data, error } = await supabaseClient.rpc('arquivar_anuncios_antigos', { p_limite: 50 })
    if (error) throw error

    const fotos: string[] = (data ?? []).flatMap((l: { fotos_sem_uso?: string[] }) => l.fotos_sem_uso ?? [])
    const paths = [...new Set(fotos)].map((url) => url.split('/ad-images/')[1]).filter(Boolean)
      // Cada foto tem uma miniatura ao lado: ".v2.thumb.webp" nas novas,
      // "<arquivo>.thumb.webp" nas antigas (lib/anuncios/ad-image-variants.ts).
      .flatMap((p) => p.endsWith('.v2.webp') ? [p, p.slice(0, -'.v2.webp'.length) + '.v2.thumb.webp'] : [p, p + '.thumb.webp'])
    if (paths.length > 0) {
      const { error: removeError } = await supabaseClient.storage.from('ad-images').remove(paths)
      if (removeError) console.error('Falha ao limpar fotos no Storage:', removeError.message)
    }

    const videos = (data ?? []).map((l: { video_sem_uso?: string | null }) => l.video_sem_uso?.split('/ad-videos/')[1]).filter(Boolean)
    if (videos.length > 0) {
      const { error: videoError } = await supabaseClient.storage.from('ad-videos').remove(videos)
      if (videoError) console.error('Falha ao limpar vídeos no Storage:', videoError.message)
    }

    return new Response(JSON.stringify({ processedIds: (data ?? []).map((l: { anuncio_id: string }) => l.anuncio_id) }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'erro' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})
