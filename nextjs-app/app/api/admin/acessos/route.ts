import { NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/seguranca/exigir-admin'
import { createAdminClient } from '@/lib/supabase-admin'

const PERIODOS = [7, 30, 90, 180]

// Acessos de todos os usuários (Admin > Acessos). Três leituras: os totais e gráficos do período
// (?ver=painel), uma linha por pessoa (?ver=pessoas) e uma linha por visita (?ver=visitas).
export async function GET(request: Request) {
  const { erro } = await exigirAdmin()
  if (erro) return erro

  const q = new URL(request.url).searchParams
  const pedido = Number(q.get('dias'))
  const p_dias = PERIODOS.includes(pedido) ? pedido : 30
  const ver = q.get('ver')
  const admin = createAdminClient()

  const { data, error } = ver === 'pessoas' || ver === 'visitas'
    ? await admin.rpc(ver === 'pessoas' ? 'admin_acessos_pessoas' : 'admin_acessos_visitas', {
      p_dias, p_busca: q.get('busca')?.trim().slice(0, 100) || '', p_limite: 20,
      p_inicio: (Math.max(1, parseInt(q.get('pagina') || '1') || 1) - 1) * 20,
    })
    : await admin.rpc('admin_acessos_painel', { p_dias })

  if (error) {
    // Função ainda não criada no banco: a migration 20270101130000 não foi aplicada.
    const desligado = error.code === 'PGRST202'
    if (!desligado) console.error('[admin/acessos]', error.code, error.message)
    return NextResponse.json({ error: desligado ? 'desligado' : error.message }, { status: desligado ? 503 : 500 })
  }
  if (ver !== 'pessoas' && ver !== 'visitas') return NextResponse.json(data)
  const linhas = (data || []) as Array<{ total: number }>
  return NextResponse.json({ linhas, total: Number(linhas[0]?.total || 0) })
}
