import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { logAdminAction } from '@/lib/seguranca/admin-audit'

// Reinicia o Web Service no Render. O Render já reinicia SOZINHO quando detecta o OOM de verdade
// (~1min) -- este botão existe pro caso em que um admin vê a memória subindo perto do limite no
// gráfico de /admin/monitoramento e prefere reiniciar ANTES de crashar, evitando a janela de
// indisponibilidade do auto-restart reativo.
//
// Deliberadamente SEM automação: nenhum monitor/cron chama esta rota
// sozinho. Reiniciar automaticamente mascararia um vazamento de memória
// piorando (a mesma classe de problema, só que invisível) e arrisca um
// loop de restart se a causa for persistente -- fica sempre a um clique
// humano de distância, nunca decisão de máquina.
export async function POST(request: Request) {
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { erro, supabase } = await exigirAdmin()
  if (erro) return erro

  const apiKey = process.env.RENDER_API_KEY
  const serviceId = process.env.RENDER_SERVICE_ID
  if (!apiKey || !serviceId) {
    return NextResponse.json(
      { error: 'RENDER_API_KEY/RENDER_SERVICE_ID não configuradas no ambiente do servidor.' },
      { status: 500 }
    )
  }

  const res = await fetch(`https://api.render.com/v1/services/${serviceId}/restart`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
  })

  await logAdminAction(supabase, 'restart_render_service', 'render_service', serviceId, {
    triggeredFromDashboard: true,
    renderResponseStatus: res.status,
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    return NextResponse.json({ error: `Render respondeu HTTP ${res.status}`, details: body }, { status: 502 })
  }

  return NextResponse.json({ success: true })
}
