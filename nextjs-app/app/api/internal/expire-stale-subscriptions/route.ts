import { NextResponse } from 'next/server'
import { createAdminClient, getSettings } from '@/lib/supabase-admin'
import { assinaturaConfere } from '@/lib/gateways/signature'
import { GatewayName } from '@/lib/gateways'
import { montarAdapter } from '@/lib/gateways/resgate-renovacao'
import { DIAS_CONFERENCIA } from '@/lib/contas/parar-cobranca'
import { conferirCompra } from '@/lib/gateways/compra-anterior'
import { devolverCupomDaCompra, devolverCuponsSemPagamento } from '@/lib/gateways/cupom-devolucao'
import { logWebhookFailure } from '@/lib/gateways/webhook-failure-log'

// BUG CORRIGIDO (validação do zero, rodada 6): a função SQL
// expire_stale_pending_subscriptions() (supabase/migrations/
// 20260826130000_correcoes_revisao_fixes_4a_rodada.sql, rodando via pg_cron
// a cada 5 minutos) só faz UPDATE subscriptions SET status='expired' pra
// linhas 'pending' com mais de 15 minutos — nunca cancela nada de verdade no
// gateway. Se o pending na verdade virou uma assinatura recorrente real (ex.:
// Stripe processou o pagamento mas o webhook de confirmação nunca chegou —
// achado relacionado: todos os 4 secrets de webhook estão vazios em
// produção), o cliente continua sendo cobrado pra sempre mesmo com a linha
// local marcada como "expired"; e se ele tentar de novo, /api/checkout pode
// criar uma SEGUNDA assinatura real em paralelo sem cancelar a primeira.
//
// Uma função SQL/plpgsql rodando via pg_cron não consegue chamar os SDKs de
// gateway (código TypeScript) diretamente. Esta rota faz a parte que
// realmente precisa rodar em Node: busca as 'pending' velhas, cancela de
// verdade no gateway certo quando existir um gateway_subscription_id, e só
// depois marca como 'expired' localmente. A função SQL original continua
// rodando como está (ver comentário lá) — ela já cumpre o propósito
// original dela (impedir que a conta fique travada pra sempre tentando
// assinar de novo), e serve de rede de segurança caso esta rota deixe de
// rodar por qualquer motivo. Esta rota é o mecanismo REAL de limpeza;
// precisa ser agendada externamente (Vercel Cron — ver vercel.json na raiz
// do projeto) apontando pra cá.
//
// Autenticação: Vercel Cron manda 'Authorization: Bearer <CRON_SECRET>'
// quando CRON_SECRET está configurado nas variáveis de ambiente do projeto
// (padrão documentado da Vercel). Fail-closed: sem CRON_SECRET configurado,
// a rota rejeita TODA chamada — isso cancela assinaturas de verdade em
// gateways de pagamento, não pode ficar aberta por engano.
//
// Vercel Cron Jobs disparam via GET (não POST) — ver vercel.json.
//
// 2026-12-25: esta rota cancelava sem perguntar ao gateway se a cobrança já tinha
// sido paga -- webhook perdido = cliente que pagou perdia a assinatura. E, como
// ela roda 1x por dia e a função SQL expira os 'pending' em 60 min, na prática
// quase nenhuma linha chegava aqui: o cliente seguia cobrado todo mês, sem plano.
// Agora ela confere também as 'expired' recentes que nunca foram ativadas e:
//   pago         -> ativa, pelo mesmo caminho do webhook (sem ciclo em dobro);
//   não pago     -> cancela no gateway, como antes;
//   sem certeza  -> não cancela nada, registra e tenta de novo no dia seguinte.
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[ExpireStaleSubscriptions] CRON_SECRET não configurado — recusando execução.')
    return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  }
  const authHeader = req.headers.get('authorization')
  // Comparação em tempo constante (auditoria de segurança, 2026-08-30) — mesma
  // função já usada pra assinatura de webhook de pagamento (lib/gateways/
  // signature.ts), reaproveitada aqui pelo mesmo motivo: `!==` vaza quantos
  // bytes iniciais do segredo o chamador acertou pelo tempo de resposta.
  if (!assinaturaConfere(`Bearer ${cronSecret}`, authHeader)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const settings = await getSettings(supabase)

  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString()
  const inicioConferencia = new Date(Date.now() - DIAS_CONFERENCIA * 86400000).toISOString()
  const colunas = 'id, user_id, gateway, gateway_subscription_id, status, created_at'
  const [pendentes, expiradas] = await Promise.all([
    supabase.from('subscriptions').select(colunas).eq('status', 'pending').lt('created_at', fifteenMinAgo),
    supabase.from('subscriptions').select(colunas).eq('status', 'expired')
      .is('current_period_end', null)
      .gt('created_at', inicioConferencia),
  ])
  const fetchErr = pendentes.error || expiradas.error
  const staleRows = [...(pendentes.data || []), ...(expiradas.data || [])]

  if (fetchErr) {
    console.error('[ExpireStaleSubscriptions] Falha ao buscar assinaturas pendentes:', fetchErr.message)
    return NextResponse.json({ error: 'Falha ao buscar assinaturas pendentes.' }, { status: 500 })
  }

  const results: Array<{ id: string; gatewayCancelled: boolean; ativada?: boolean; error?: string }> = []

  for (const sub of staleRows) {
    const gatewayName = sub.gateway as GatewayName
    const adapter = montarAdapter(settings, gatewayName)
    let noGateway: string | null = sub.gateway_subscription_id

    // Antes de cancelar qualquer coisa: o cliente pagou?
    // Sem o id do gateway (a resposta da compra se perdeu), procura a compra lá.
    if (noGateway || adapter?.localizarAssinatura) {
      const r = await conferirCompra(supabase, gatewayName, adapter, sub)
      if (r.estado === 'nao_pago') noGateway = r.gatewaySubscriptionId
      if (r.estado === 'ativada' || r.estado === 'ignorada' || r.estado === 'falha') {
        results.push({ id: sub.id, gatewayCancelled: false, ativada: r.estado === 'ativada', ...(r.estado === 'falha' ? { error: 'Falha ao ativar assinatura paga.' } : {}) })
        continue
      }
      const duvida = r.estado === 'duvida' ? r.motivo : null
      if (duvida) {
        console.warn(`[ExpireStaleSubscriptions] ${sub.id}: não deu para confirmar se foi paga (${duvida}) -- nada cancelado.`)
        await logWebhookFailure(supabase, gatewayName, undefined, 'payment_status_unknown', { subscriptionId: sub.id })
        results.push({ id: sub.id, gatewayCancelled: false, error: duvida })
        continue
      }
    }

    // A linha pode ser a trava de uma subida de plano interrompida: se a diferença saiu do
    // cartão, a equipe precisa saber, mesmo que a pessoa não tente de novo.
    if (!noGateway && adapter?.diferencasPagas) {
      try {
        const { data: atual, error } = await supabase.from('subscriptions').select('id, gateway_subscription_id')
          .eq('user_id', sub.user_id).eq('gateway', gatewayName).in('status', ['active', 'past_due']).limit(1).maybeSingle()
        if (error) throw new Error(error.message)
        if (atual?.gateway_subscription_id && (await adapter.diferencasPagas(atual.gateway_subscription_id)).some(p => p.chave === sub.id)) {
          await logWebhookFailure(supabase, gatewayName, 'checkout', 'plan_difference_unconfirmed', { subscriptionId: atual.id })
        }
      } catch (err) {
        console.error(`[ExpireStaleSubscriptions] ${sub.id}: diferença de plano não conferida:`, (err as Error).message)
      }
    }

    // Já encerrada e inexistente no gateway: nada a fazer.
    if (!noGateway && sub.status === 'expired') continue

    // BUG CORRIGIDO (retomada da verificação independente, 2ª rodada de
    // revisão adversarial): sem uma reivindicação atômica aqui, um webhook
    // de ativação podia commitar depois do SELECT acima mas antes deste
    // ponto do loop — a assinatura já estaria 'active' de verdade no banco,
    // mas esta rota cancelava ela mesmo assim no gateway (a condição
    // .eq('status','pending') só protegia a ESCRITA local final, não a
    // CHAMADA ao gateway, que já tinha disparado incondicionalmente).
    // Reproduzido ao vivo: com uma corrida forçada, o código antigo chamava
    // adapter.cancelSubscription() de verdade contra o gateway numa
    // assinatura que o banco já mostrava 'active'. Agora a reivindicação é o
    // próprio UPDATE final, feito ANTES do gateway: se 0 linhas forem
    // afetadas, a linha não está mais 'pending' (provável ativação
    // concorrente) e pulamos sem cancelar nada.
    const { data: claimedRows, error: claimErr } = await supabase
      .from('subscriptions')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', sub.id)
      .eq('status', sub.status)
      .is('current_period_end', null)
      .select('id')

    if (claimErr) {
      console.error(`[ExpireStaleSubscriptions] Falha ao reivindicar ${sub.id}:`, claimErr.message)
      results.push({ id: sub.id, gatewayCancelled: false, error: claimErr.message })
      continue
    }
    if (!claimedRows || claimedRows.length === 0) {
      console.info(`[ExpireStaleSubscriptions] ${sub.id} não está mais 'pending' — pulando (provável ativação concorrente).`)
      continue
    }

    let gatewayCancelled = false
    let errorMsg: string | undefined

    if (noGateway) {
      try {
        if (adapter) {
          await adapter.cancelSubscription(noGateway)
          gatewayCancelled = true
          await devolverCupomDaCompra(supabase, sub.id)
        }
      } catch (err) {
        errorMsg = (err as Error).message
        console.error(`[ExpireStaleSubscriptions] Falha ao cancelar ${sub.id} no gateway ${gatewayName}:`, (err as Error).message)
      }
    } else {
      // Nunca chegou a existir de verdade no gateway (ex.: caiu antes da
      // chamada de criação) — nada a cancelar remotamente.
      gatewayCancelled = true
    }

    // A linha já foi marcada 'expired' pela reivindicação atômica acima,
    // antes da chamada ao gateway — uma falha ali fica registrada em
    // errorMsg pra acompanhamento manual, mas não deve deixar a conta
    // travada pra sempre (mesmo propósito original da função SQL).
    results.push({ id: sub.id, gatewayCancelled, error: errorMsg })
  }

  const cuponsDevolvidos = await devolverCuponsSemPagamento(supabase)

  // 'falhas' é o que faz o cron diário acusar o problema (daily-cron.yml).
  return NextResponse.json({ processed: results.length, falhas: results.filter(r => r.error).length, cuponsDevolvidos, results })
}
