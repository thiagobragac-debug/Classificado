import type { createAdminClient } from '@/lib/supabase-admin'

type Supabase = ReturnType<typeof createAdminClient>

/** Se o servidor cair no meio, a trava deixa de valer depois disto. */
const VALE_POR = 5 * 60000

/**
 * Comprar, trocar, cancelar, desistir e excluir a conta mexem no mesmo dinheiro. Uma de cada vez
 * por pessoa: cancelar enquanto a diferença era cobrada deixava o cliente sem o plano e sem o
 * dinheiro (31/12/2026). Usa a chave única de webhook_events.
 *
 * Devolve a função que solta a trava, ou null se já há uma operação em andamento.
 * Lança se o banco falhar: sem a trava, nada pode ser cobrado nem devolvido.
 */
export async function travarCobranca(supabase: Supabase, userId: string, esperarMs = 0): Promise<(() => Promise<void>) | null> {
  const id = `trava:cobranca:${userId}`
  const limite = Date.now() + esperarMs
  for (;;) {
    const criada = new Date().toISOString()
    const { error } = await supabase.from('webhook_events').insert({ id, gateway: 'internal', event_type: 'billing_lock', created_at: criada })
    if (!error) {
      return async () => {
        const { error: soltarErr } = await supabase.from('webhook_events').delete().eq('id', id).eq('created_at', criada)
        if (soltarErr) console.error(`[TravaDeCobranca] não soltou (vence sozinha em 5 min): ${soltarErr.message}`)
      }
    }
    if (error.code !== '23505') throw new Error(`falha ao travar a cobrança: ${error.message}`)
    const { data: vencida, error: vencidaErr } = await supabase.from('webhook_events').delete()
      .eq('id', id).lt('created_at', new Date(Date.now() - VALE_POR).toISOString()).select('id')
    if (vencidaErr) throw new Error(`falha ao conferir a trava da cobrança: ${vencidaErr.message}`)
    if (vencida?.length) continue
    if (Date.now() >= limite) return null
    await new Promise(r => setTimeout(r, 500))
  }
}
