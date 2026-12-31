import { lerJsonLimitado } from '@/lib/seguranca/read-limited-body'
import { NextRequest, NextResponse, after } from 'next/server';
import { createClient, createClientForToken } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin';
import { avisarNovaMensagemPorEmail } from '@/lib/emails/message-emails';

// POST /api/messages — envia uma mensagem do chat comprador↔vendedor.
//
// Por que existe (2026-12-24): as telas gravavam a mensagem DIRETO do
// navegador na tabela `messages`. Funciona, mas o servidor nunca ficava
// sabendo que uma mensagem foi enviada — e por isso não havia como avisar o
// destinatário (ver lib/emails/message-emails.ts). Esta rota faz o MESMO insert,
// com a sessão do próprio usuário (não usa service role pra gravar): quem
// decide se a mensagem pode ser enviada continuam sendo as regras do banco —
// a policy de INSERT de `messages` (só pro dono do anúncio, ou em resposta a
// quem já escreveu) e o gatilho de limite de envio. Depois de responder, e
// só se a mensagem foi gravada, dispara o aviso por e-mail.

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mesmo teto de components/ads/AdMessageForm.tsx (MAX_MESSAGE_LENGTH).
const MAX_CONTENT = 1000;

export async function POST(request: NextRequest) {
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await lerJsonLimitado(request);
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const adId = typeof b.adId === 'string' ? b.adId : '';
  const receiverId = typeof b.receiverId === 'string' ? b.receiverId : '';
  const content = typeof b.content === 'string' ? b.content.trim() : '';

  if (!UUID_REGEX.test(adId) || !UUID_REGEX.test(receiverId) || content.length === 0 || content.length > MAX_CONTENT) {
    return NextResponse.json({ error: 'invalid_payload' }, { status: 400 });
  }

  // ─── Autenticação (mesmo padrão de app/api/contact-seller/route.ts) ──────
  // (a) Bearer token — apps nativos, sem cookie de sessão de browser;
  // (b) cookie de sessão — o site.
  const authHeader = request.headers.get('Authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  let supabase;
  let userId: string | null = null;
  if (bearerToken) {
    const { data, error } = await createAdminClient().auth.getUser(bearerToken);
    if (!error && data.user) userId = data.user.id;
    supabase = createClientForToken(bearerToken);
  } else {
    supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  }
  if (!userId) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (receiverId === userId) {
    return NextResponse.json({ error: 'invalid_payload' }, { status: 400 });
  }

  // ─── Gravação (cliente do PRÓPRIO usuário: RLS + gatilho de limite valem) ──
  const { data: message, error } = await supabase
    .from('messages')
    .insert({ ad_id: adId, sender_id: userId, receiver_id: receiverId, content })
    .select('id, ad_id, sender_id, receiver_id, content, status, created_at')
    .single();

  if (error || !message) {
    // Gatilho check_message_rate_limit (20/h por remetente, 8/h por destinatário).
    if (error?.message?.includes('Rate limit exceeded')) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '600' } });
    }
    // Policy de INSERT recusou (não é o dono do anúncio nem uma resposta).
    if (error?.code === '42501') {
      // Conta bloqueada ou excluída não recebe mensagens (policy "Conta fora do ar nao recebe mensagem").
      const { data: foraDoAr } = await createAdminClient().rpc('vendedor_bloqueado', { p_user_id: receiverId });
      if (foraDoAr === true) return NextResponse.json({ error: 'receiver_unavailable' }, { status: 403 });
      return NextResponse.json({ error: 'not_allowed' }, { status: 403 });
    }
    // Anúncio ou destinatário inexistente (FK).
    if (error?.code === '23503') {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    // Detalhe do Postgres só no log — nunca na resposta.
    console.error('[api/messages] falha ao gravar mensagem:', error?.code, error?.message);
    return NextResponse.json({ error: 'internal' }, { status: 500 });
  }

  // Aviso por e-mail DEPOIS da resposta: o envio da mensagem nunca espera
  // nem falha por causa do servidor de e-mail. avisarNovaMensagemPorEmail
  // não lança (todo erro vira log).
  after(() => avisarNovaMensagemPorEmail(message));

  return NextResponse.json({ message }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
