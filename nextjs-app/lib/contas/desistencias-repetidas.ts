// Regra do dono (30/12/2026): a devolução em 7 dias nunca é negada. Quem desiste duas vezes em
// 12 meses só assina de novo depois que a equipe libera (Admin > Assinaturas).
import type { createAdminClient } from '@/lib/supabase-admin'
import { fimDoPrazoDeDesistencia } from './desistencia'

type Banco = ReturnType<typeof createAdminClient>
type Linha = { id: string; status: string; cancel_at_period_end: boolean | null; gateway_subscription_id: string | null; current_period_end: string | null; created_at: string; credit_from: string | null; plan_changed_event_created_at?: number | string | null; updated_at?: string | null }

const UM_ANO = 365 * 86_400_000
export const LIMITE_DE_DESISTENCIAS = 2

// Encerrada, a assinatura já não guarda o fim do ano contratado: vale a data da troca paga.
const desistiuDaTroca = (s: Linha) => !!s.plan_changed_event_created_at
  && new Date(s.current_period_end!) <= fimDoPrazoDeDesistencia(new Date(Number(s.plan_changed_event_created_at) * 1000).toISOString())

// A devolução termina o acesso na hora. Quem só trocou de plano deixa a antiga com o fim original, no futuro.
const foiSubstituida = (s: Linha) => !!s.updated_at && new Date(s.current_period_end!).getTime() > new Date(s.updated_at).getTime() + 5 * 60_000

/** Desistências dos últimos 12 meses. Plano e troca paga com os dias dele terminam juntos: contam uma vez. */
export function desistenciasRecentes(linhas: Linha[], agora = new Date()): Linha[] {
  const d = linhas.filter(s => s.status === 'cancelled' && s.cancel_at_period_end === false && s.gateway_subscription_id && s.current_period_end && !foiSubstituida(s)
    && (new Date(s.current_period_end) <= fimDoPrazoDeDesistencia(s.created_at) || desistiuDaTroca(s))
    && new Date(s.current_period_end).getTime() > agora.getTime() - UM_ANO)
  const ids = new Set(d.map(s => s.id))
  return d.filter(s => !s.credit_from || !ids.has(s.credit_from))
}

async function lerDesistencias(supabase: Banco, userId: string, docHash: string | null): Promise<Linha[]> {
  const ler = async (coluna: 'user_id' | 'payer_doc_hash', valor: string) => {
    const { data, error } = await supabase.from('subscriptions')
      .select('id, status, cancel_at_period_end, gateway_subscription_id, current_period_end, created_at, credit_from, plan_changed_event_created_at, updated_at')
      .eq(coluna, valor).eq('status', 'cancelled').gt('current_period_end', new Date(Date.now() - UM_ANO).toISOString()).limit(100)
    if (error) throw new Error(`falha ao ler as desistências: ${error.message}`)
    return (data ?? []) as Linha[]
  }
  const linhas = (await Promise.all([ler('user_id', userId), docHash ? ler('payer_doc_hash', docHash) : []])).flat()
  return desistenciasRecentes([...new Map(linhas.map(l => [l.id, l])).values()])
}

/** true = a compra espera a equipe. Registra o pedido, que aparece no admin e no e-mail de pendências. */
export async function esperaLiberacao(supabase: Banco, userId: string, docHash: string | null = null): Promise<boolean> {
  const d = await lerDesistencias(supabase, userId, docHash)
  if (d.length < LIMITE_DE_DESISTENCIAS) return false
  const ultima = Math.max(...d.map(s => new Date(s.current_period_end!).getTime()))
  const { data: pedido, error } = await supabase.from('liberacoes_assinatura').select('decisao, decidido_em').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`falha ao ler a liberação: ${error.message}`)
  // A liberação vale até a próxima desistência.
  const vigente = pedido?.decidido_em && new Date(pedido.decidido_em).getTime() > ultima
  if (vigente && pedido.decisao === 'liberada') return false
  if (!pedido || (pedido.decisao && !vigente)) {
    const { error: e } = await supabase.from('liberacoes_assinatura')
      .upsert({ user_id: userId, desistencias: d.length, pedido_em: new Date().toISOString(), decisao: null, decidido_em: null })
    if (e) throw new Error(`falha ao registrar o pedido de liberação: ${e.message}`)
  }
  return true
}
