import { createAdminClient } from '@/lib/supabase-admin'

// Registra falhas reais de processamento de webhook -- alimenta o indicador "Falhas de Webhook" em
// /admin/monitoramento. Best-effort: uma falha gravando o LOG não pode nunca derrubar o processamento
// real do webhook.
//
// Extraído de webhook-handler.ts (27/set/2026) pra lib/gateways/promo-
// reajuste.ts também poder reaproveitar sem criar import circular entre os
// dois (promo-reajuste é chamado DE DENTRO de webhook-handler).
export async function logWebhookFailure(
  supabase: ReturnType<typeof createAdminClient>,
  gateway: string,
  eventType: string | undefined,
  reason: string,
  details?: Record<string, unknown>
) {
  try {
    await supabase.from('webhook_failures').insert({ gateway, event_type: eventType, reason, details: details || {} })
  } catch (err) {
    console.error('[Webhook] Falha ao registrar webhook_failures (não afeta o processamento):', err)
  }
}

/**
 * Aviso da operadora recusado (senha do webhook errada ou ausente). Um por operadora
 * a cada 24 h: basta para a equipe ser avisada, e a rota é pública. Chamada sem
 * nenhuma credencial é robô, não a operadora: fica só no log.
 */
export async function registrarRecusado(gateway: string, message: string) {
  if (message.startsWith('Missing')) return
  try {
    const supabase = createAdminClient()
    const { data } = await supabase.from('webhook_failures').select('id').eq('gateway', gateway).eq('reason', 'webhook_recusado')
      .gt('created_at', new Date(Date.now() - 86400000).toISOString()).limit(1)
    if (data?.length) return
    await logWebhookFailure(supabase, gateway, undefined, 'webhook_recusado', { message })
  } catch (err) {
    console.error('[Webhook] Falha ao registrar aviso recusado:', err)
  }
}
