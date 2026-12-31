import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

// ─── ANÚNCIOS ─────────────────────────────────────────────────

// ─── Tipos do Payload de Anúncio ──────────────────────────────

/** Campos permitidos ao criar/editar um anúncio via cliente */
export interface AdPayload {
  title_pt: string;
  description: string;
  category_id: string;
  subcategory_id?: string | null;
  purpose?: string | null;
  price: number | null;
  currency: string;
  price_unit_pt?: string | null;
  country: string;
  state: string;
  city: string;
  // Coordenadas opcionais (ver schema.ts) — usadas pela busca por raio em
  // KM; nunca bloqueiam a criação/edição do anúncio quando ausentes.
  lat?: number | null;
  lng?: number | null;
  negotiable: boolean;
  condition?: string | null;
  // status: apenas 'draft' ou 'pending' — 'active' é definido pelo servidor após moderação
  status: 'draft' | 'pending';
  images: string[];
  video_url?: string | null;
  ficha_animal?: Record<string, string> | null;
}

export async function createAd(payload: AdPayload) {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // a policy de INSERT em ads agora exige e-mail confirmado (migration
  // 20260925231000) — sem este pré-check, o usuário via só o erro cru de
  // RLS ("new row violates row-level security policy") em vez de uma
  // mensagem que explica o motivo real.
  if (!session.user.email_confirmed_at) {
    throw new Error('Confirme seu e-mail antes de publicar um anúncio. Verifique sua caixa de entrada.');
  }

  // user_id é sempre sobrescrito com o da sessão — nunca pode vir do cliente
  const safePayload: AdPayload & { user_id: string } = {
    ...payload,
    user_id: session.user.id,
  };

  if (safePayload.description) {
    // BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): DOMPurify.sanitize()
    // sem config usa a allowlist DEFAULT da lib — bem mais permissiva que o
    // necessário aqui (mantém <img>, <table>, <h1>, atributo style etc.).
    // Hoje isso só não vira XSS porque a leitura pública (anuncio/[id]/page.tsx)
    // re-sanitiza com allowlist restrita antes de renderizar — mas depender de
    // um único choke point de leitura é frágil. Usa a mesma allowlist restrita
    // do resto do projeto (lib/seguranca/sanitize.ts), escrita e leitura consistentes.
    const { sanitizeHtml } = await import('@/lib/seguranca/sanitize');
    safePayload.description = sanitizeHtml(safePayload.description);
  }

  const { data, error } = await getSupabase().from('ads').insert([safePayload]).select().single();
  if (error) throw error;
  return data;
}

/** O rascunho aberto na tela já foi enviado (por outra aba ou aparelho). */
export class RascunhoJaEnviado extends Error {}
/** O rascunho não é da conta que está aberta agora (troca de conta em outra aba) ou foi apagado. */
export class RascunhoDeOutraConta extends Error {}

/** `soRascunho`: grava apenas se o anúncio ainda for rascunho. */
export async function updateAd(id: string, payload: AdPayload, soRascunho = false) {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  if (payload.description) {
    // Ver comentário equivalente em createAd() — mesma correção.
    const { sanitizeHtml } = await import('@/lib/seguranca/sanitize');
    payload.description = sanitizeHtml(payload.description);
  }

  // .eq('user_id', session.user.id) garante que o usuário só edita seus próprios anúncios
  let gravacao = getSupabase()
    .from('ads')
    .update(payload)
    .eq('id', id)
    .eq('user_id', session.user.id);
  if (soRascunho) gravacao = gravacao.eq('status', 'draft');
  const { data, error } = await gravacao.select().single();
  if (soRascunho && error?.code === 'PGRST116') {
    const { data: meu, error: erroMeu } = await getSupabase().from('ads').select('id').eq('id', id).eq('user_id', session.user.id).maybeSingle();
    throw erroMeu || meu ? new RascunhoJaEnviado() : new RascunhoDeOutraConta();
  }
  if (error) throw error;
  return data;
}
