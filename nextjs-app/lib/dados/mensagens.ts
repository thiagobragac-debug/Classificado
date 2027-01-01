import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

// ─── MENSAGENS ─────────────────────────────────────────────────

export async function getMyMessages(limite = 200) {
  const session = await getSession();
  if (!session) return [];
  // O banco devolve no máximo 1.000 linhas por consulta.
  const LOTE = 1000;
  const lotes = await Promise.all(Array.from({ length: Math.ceil(limite / LOTE) }, async (_, i) => {
  const { data, error } = await getSupabase()
    .from('messages')
    // Só buscava title_pt — MessagesTab.tsx já sabia escolher title_es quando lang='es', mas a query
    // nunca trazia essa coluna, então o título do anúncio na conversa ficava sempre em português.
    .select('*, ads(title_pt, title_es, images, slug, status), sender:profiles!messages_sender_id_fkey(name:nome_publico, avatar_url), receiver:profiles!messages_receiver_id_fkey(name:nome_publico, avatar_url)')
    .or(`sender_id.eq.${session.user.id},receiver_id.eq.${session.user.id}`)
    .order('created_at', { ascending: false }).order('id')
    .range(i * LOTE, Math.min((i + 1) * LOTE, limite) - 1);
  if (error) throw error;
  return data || [];
  }));
  return lotes.flat();
}

// Erro de envio de mensagem com o motivo já classificado pelo servidor
// (app/api/messages/route.ts), pra a tela escolher o texto certo sem
// depender de mensagem crua do banco.
export class SendMessageError extends Error {
  constructor(public reason: 'unauthorized' | 'rate_limited' | 'receiver_unavailable' | 'not_allowed' | 'not_found' | 'invalid_payload' | 'internal', public status: number) {
    super(`sendMessage: ${reason}`);
    this.name = 'SendMessageError';
  }
}

// Passa pela rota do servidor em vez de gravar direto na tabela: é o que
// permite avisar o destinatário por e-mail (lib/emails/message-emails.ts). A rota
// grava com a sessão do próprio usuário (cookie), então as regras do banco
// (policy de INSERT + limite de envio) continuam valendo iguais.
export async function sendMessage(adId: string, receiverId: string, content: string) {
  let res: Response;
  try {
    res = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ adId, receiverId, content }),
    });
  } catch {
    throw new SendMessageError('internal', 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const reason = typeof body?.error === 'string' ? body.error : 'internal';
    const known = ['unauthorized', 'rate_limited', 'receiver_unavailable', 'not_allowed', 'not_found', 'invalid_payload'] as const;
    throw new SendMessageError((known as readonly string[]).includes(reason) ? (reason as (typeof known)[number]) : 'internal', res.status);
  }
  return body?.message ?? null;
}

// Quantas mensagens recebidas a pessoa ainda não abriu (contador do cabeçalho).
export const CHAVE_NAO_LIDAS = 'mensagensNaoLidas';
export async function contarNaoLidas(userId: string): Promise<number> {
  const { count, error } = await getSupabase()
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', userId)
    .is('read_at', null);
  if (error) throw error;
  // Estar com o site aberto é o que conta como "entregue". Falhar aqui não pode derrubar o contador.
  if (count) await getSupabase().rpc('marcar_mensagens_entregues').then(({ error: e }: { error: { message: string } | null }) => { if (e) console.warn('[Mensagens] entrega não registrada:', e.message); }, () => {});
  return count || 0;
}

/** Situação de uma mensagem enviada. read_at igual a created_at é a marcação em massa de 25/12/2026, não leitura. */
export function situacaoDaMensagem(m: { created_at: string; read_at?: string | null; delivered_at?: string | null }): 'enviada' | 'entregue' | 'lida' {
  if (m.read_at && m.read_at !== m.created_at) return 'lida';
  return m.delivered_at ? 'entregue' : 'enviada';
}

export async function marcarConversaLida(adId: string, outroId: string): Promise<void> {
  const { error } = await getSupabase().rpc('marcar_conversa_lida', { p_ad_id: adId, p_outro_id: outroId });
  if (error) throw error;
}
