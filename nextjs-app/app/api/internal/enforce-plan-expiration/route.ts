import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { resgatarRenovacoes } from '@/lib/gateways/resgate-renovacao'
import { reconciliarPlanos } from '@/lib/gateways/reconciliar-plano'
import { encerrarDuplicadas } from '@/lib/gateways/encerrar-substituidas'
import { recolherDestaques } from '@/lib/anuncios/destaques'
import { MARGEM_VENCIMENTO_MS } from '@/lib/contas/plano-vencido'
import { assinaturaConfere } from '@/lib/gateways/signature'

// Varredura de planos com período pago vencido.
//
// BUG CORRIGIDO (achado pelo mapeamento adversarial e confirmado em 03/out/
// 2026): enforce_plan_expiration() só era chamada quando o PRÓPRIO usuário
// abria /painel. Quem cancela (o gateway cancela de imediato, então nenhum
// webhook novo chega depois do fim do período) e nunca volta ao painel
// mantinha plano, limites e anúncios pagos por tempo indeterminado. Esta
// rota roda a mesma função para todo usuário cujo plan_expires_at já passou
// (a função em si decide: só rebaixa plano <> 'free' com período vencido, e
// agenda o prazo de graça dos anúncios excedentes).
//
// Mesmo padrão de autenticação das demais rotas /api/internal/*: Bearer
// CRON_SECRET, fail-closed, comparação em tempo constante. Agendar ~1x/dia
// (ex.: cron-job.org, junto com reconcile-promo-pricing).
const LOTE_MAX = 500

// Margem antes de a varredura rebaixar: o webhook de renovação pode chegar
// com horas de atraso (retentativas do gateway), e enforce_plan_expiration
// não tem folga própria — sem esta margem o cron rebaixaria um assinante que
// acabou de pagar. A visita ao /painel usa a mesma margem (lib/contas/plano-vencido.ts).

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[EnforcePlanExpiration] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  if (!assinaturaConfere(`Bearer ${cronSecret}`, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const soSimular = new URL(req.url).searchParams.get('dry') === '1'

  // Antes de rebaixar, confere no gateway se a renovação foi paga sem o aviso
  // chegar (ver resgate-renovacao.ts). Se a própria conferência falhar, ninguém é
  // rebaixado nesta rodada: a de amanhã tenta de novo.
  let resgate = { resgatadas: 0, emDuvida: 0, poupar: new Set<string>() }
  if (!soSimular) {
    try {
      resgate = await resgatarRenovacoes(supabase, await getSettings(supabase))
    } catch (err) {
      console.error('[EnforcePlanExpiration] Falha ao conferir renovações no gateway:', err instanceof Error ? err.message : err)
      return NextResponse.json({ error: 'Falha ao conferir renovações no gateway.' }, { status: 500 })
    }
  }

  // Assinatura em dia sem o plano liberado: acerta antes, para a data atrasada do
  // perfil não fazer a varredura abaixo rebaixar quem pagou.
  let reconciliados = { corrigidos: 0, falhas: 0 }
  if (!soSimular) {
    try {
      reconciliados = await reconciliarPlanos(supabase)
    } catch (err) {
      console.error('[EnforcePlanExpiration] Falha ao reconciliar planos:', err instanceof Error ? err.message : err)
      return NextResponse.json({ error: 'Falha ao reconciliar planos.' }, { status: 500 })
    }
  }

  // Troca de plano cuja assinatura antiga não pôde ser cancelada na hora: tenta de
  // novo. Uma falha aqui não impede o resto da rotina, mas aparece no monitor.
  let duplicadas = { clientes: 0, falhas: 0 }
  if (!soSimular) {
    try {
      duplicadas = await encerrarDuplicadas(supabase)
    } catch (err) {
      duplicadas.falhas++
      console.error('[EnforcePlanExpiration] Falha ao procurar assinaturas em duplicidade:', err instanceof Error ? err.message : err)
    }
  }

  // inner join em user_secrets: só quem ainda tem plano pago interessa (a
  // função ignora 'free'; sem o filtro, perfis free com plan_expires_at
  // residual ocupariam o lote de 500 e esconderiam os que precisam rebaixar).
  const limite = new Date(Date.now() - MARGEM_VENCIMENTO_MS).toISOString()
  const { data: vencidos, error: fetchErr } = await supabase
    .from('profiles')
    .select('id, user_secrets!inner(plan)')
    .not('plan_expires_at', 'is', null)
    .lt('plan_expires_at', limite)
    .neq('user_secrets.plan', 'free')
    .order('plan_expires_at', { ascending: true })
    .limit(LOTE_MAX)

  if (fetchErr) {
    console.error('[EnforcePlanExpiration] Falha ao buscar perfis vencidos:', fetchErr.message)
    return NextResponse.json({ error: 'Falha ao buscar perfis vencidos.' }, { status: 500 })
  }

  // F74 (auditoria 12/out/2026): a PRIMEIRA execução rebaixa em lote tudo o que se
  // acumulou desde que o plano vencia sem ninguém olhar. `?dry=1` só LISTA quem seria
  // rebaixado (sem chamar a função), para conferir antes de ligar o cron de verdade.
  if (soSimular) {
    return NextResponse.json({
      dryRun: true,
      candidatos: vencidos?.length ?? 0,
      ids: (vencidos || []).map((p: { id: string }) => p.id),
      truncado: (vencidos?.length ?? 0) === LOTE_MAX,
    })
  }

  let processados = 0
  let falhas = 0
  // Em grupos de 5 por vez, não um a um: com o lote cheio (500) a fila em
  // série levava mais de um minuto só de ida e volta ao banco. Cada usuário é
  // independente (a função recebe um único id), então a ordem não importa.
  const aRebaixar = (vencidos || []).filter((p: { id: string }) => !resgate.poupar.has(p.id))
  const SIMULTANEOS = 5
  for (let i = 0; i < aRebaixar.length; i += SIMULTANEOS) {
    await Promise.all(aRebaixar.slice(i, i + SIMULTANEOS).map(async (p: { id: string }) => {
      try {
        const { error } = await supabase.rpc('enforce_plan_expiration', { p_user_id: p.id })
        if (error) {
          falhas++
          console.error(`[EnforcePlanExpiration] Falha ao aplicar para ${p.id}:`, error.message)
        } else {
          processados++
        }
      } catch (err) {
        falhas++
        console.error(`[EnforcePlanExpiration] Erro inesperado para ${p.id}:`, err instanceof Error ? err.message : err)
      }
    }))
  }

  let destaquesRecolhidos = 0
  try {
    destaquesRecolhidos = await recolherDestaques(supabase)
  } catch (err) {
    falhas++
    console.error('[EnforcePlanExpiration] Falha ao recolher destaques:', err instanceof Error ? err.message : err)
  }
  falhas += reconciliados.falhas + duplicadas.falhas

  const candidatos = vencidos?.length ?? 0
  // Falha total (ex.: RPC ausente/permissão) precisa aparecer no monitor do
  // agendador como erro, não como 200 "ok".
  if (falhas > 0 && processados === 0) {
    return NextResponse.json({ candidatos, processados, falhas, error: 'Todas as execuções falharam.' }, { status: 500 })
  }
  return NextResponse.json({ candidatos, processados, falhas, truncado: candidatos === LOTE_MAX, resgatadas: resgate.resgatadas, emDuvida: resgate.emDuvida, planosCorrigidos: reconciliados.corrigidos, destaquesRecolhidos })
}
