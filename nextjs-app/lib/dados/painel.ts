import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'
import type { AssinaturaDesistencia } from '@/lib/contas/desistencia';

export interface MeuAnuncio {
  id: string;
  slug?: string | null;
  status: string;
  title_pt: string;
  title_es?: string | null;
  images?: string[] | null;
  featured?: boolean;
  rejection_reason?: string | null;
  pausado_pela_equipe?: boolean;
  price: number;
  currency: string;
  city?: string | null;
  state?: string | null;
  views_count?: number | null;
  created_at: string;
}

export interface LinhaAssinatura extends AssinaturaDesistencia {
  id: string;
  gateway: string;
  plan: string;
  billing_cycle: string;
  price?: string | null;
  paid_price?: number | string | null;
  currency?: string | null;
  promo_full_price?: string | null;
  credit_days?: number | null;
}

// ─── FAVORITOS ─────────────────────────────────────────────────

// BUG CORRIGIDO (varredura cruzada de cenários): o fallback abaixo tratava
// QUALQUER erro da RPC (rate limit, permissão, o que for) como "a função não
// existe", mascarando erros de negócio reais como sucesso silencioso E
// reabrindo a race condition de check-then-act que a RPC atômica existe pra
// evitar. Só cai no fallback quando o próprio Postgres/PostgREST sinaliza
// que a função não foi encontrada — qualquer outro erro sobe pro chamador.
const RPC_NOT_FOUND_CODES = new Set(['PGRST202', '42883']);

export async function rpcToggleFav(adId: string) {
  const session = await getSession();
  if (!session) return false;

  const { data, error } = await getSupabase().rpc('toggle_favorite_atomic', { p_ad_id: adId });
  if (!error) return data;
  if (!RPC_NOT_FOUND_CODES.has(error.code)) throw error;

  // Fallback apenas quando a RPC realmente não existe no schema cache
  const { data: existing } = await getSupabase()
    .from('favorites')
    .select('id')
    .eq('user_id', session.user.id)
    .eq('ad_id', adId)
    .maybeSingle();

  if (existing) {
    await getSupabase().from('favorites').delete().eq('id', existing.id);
    return false;
  } else {
    await getSupabase().from('favorites').insert({ user_id: session.user.id, ad_id: adId });
    return true;
  }
}

export async function getMyFavorites() {
  const session = await getSession();
  if (!session) return { ads: [], foraDoAr: 0 };
  // BUG CORRIGIDO (validação adversarial final): sem .limit(), buscava
  // TODOS os favoritos do usuário com ads+profiles aninhados de uma vez —
  // FavoritesTab fica sempre montada (ver PainelClient.tsx), então esta
  // query roda em TODA visita a /painel, não só quando a aba é aberta.
  // Mesmo teto de lib/supabase-panel.ts/getMyBilling.
  const { data, error } = await getSupabase()
    .from('favorites')
    .select('*, ads(*, profiles(name))')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  // O anúncio pode ter saído do ar: a regra do banco não o devolve e vinha null,
  // o que derrubava a aba inteira. A tela diz quantos são.
  const ads = (data || []).map((f: { ads: unknown }) => f.ads).filter(Boolean);
  return { ads, foraDoAr: (data || []).length - ads.length };
}

/** Só os identificadores, para pintar os corações em qualquer aparelho. */
export async function getMyFavoriteIds(): Promise<string[]> {
  const session = await getSession();
  if (!session) return [];
  const { data, error } = await getSupabase()
    .from('favorites').select('ad_id').eq('user_id', session.user.id).limit(1000);
  if (error) throw error;
  return (data || []).map((f: { ad_id: string }) => f.ad_id);
}

// ─── PAINEL ─────────────────────────────────────────────────────

// BUG CORRIGIDO (fechamento pré-produção): phone_whatsapp mudou de profiles
// pra user_secrets (RLS self-only) — vazava pra qualquer usuário autenticado
// via profiles antes (RLS de profiles é pública, só a coluna era revogada de
// anon). Precisa entrar aqui pra updateProfile() gravar no lugar certo.
const SECRET_KEYS = ['document_type', 'document_number', 'zip_code', 'street',
  'number', 'complement', 'neighborhood', 'kyc_doc_url', 'kyc_selfie_url', 'account_type',
  'phone_whatsapp'];

export async function updateProfile(userId: string, updates: Record<string, unknown>) {
  const profileUpdates: Record<string, unknown> = {};
  const secretUpdates: Record<string, unknown> = { id: userId, updated_at: new Date().toISOString() };
  let hasSecrets = false;
  for (const [k, v] of Object.entries(updates)) {
    if (SECRET_KEYS.includes(k)) { secretUpdates[k] = v; hasSecrets = true; }
    else profileUpdates[k] = v;
  }
  // Dados privados primeiro: são os que têm trava e unicidade no banco. Na
  // ordem inversa, um CPF recusado deixava metade do perfil já gravada.
  if (hasSecrets) {
    const { error } = await getSupabase().from('user_secrets').upsert(secretUpdates);
    if (error) throw error;
  }
  if (Object.keys(profileUpdates).length > 0) {
    const { error } = await getSupabase()
      .from('profiles').update({ ...profileUpdates, updated_at: new Date().toISOString() })
      .eq('id', userId);
    if (error) throw error;
  }
}

export async function getMyAds({ status = 'all', page = 1, limit = 12 } = {}): Promise<{ data: MeuAnuncio[], total: number }> {
  const session = await getSession();
  if (!session) return { data: [], total: 0 };
  const from = (page - 1) * limit;
  let q = getSupabase()
    .from('ads')
    .select('id, slug, title_pt, title_es, price, currency, status, featured, images, category_id, city, state, country, created_at, views_count, expires_at, rejection_reason, pausado_pela_equipe', { count: 'exact' })
    .eq('user_id', session.user.id)
    // BUG CORRIGIDO (achado ao vivo, varredura de segurança/confiabilidade,
    // 2026-09-24): sem este filtro, um anúncio excluído (status='deleted')
    // aparecia na aba "Todos os Status" rotulado como "Pendente" (fallback
    // de STATUS_LABELS) com o botão de pausar/reativar ativo — um clique
    // acidental nele virava 'paused' e outro 'active', ressuscitando um
    // anúncio que o usuário considerava excluído definitivamente. Mesmo
    // filtro que lib/supabase-panel.ts já tinha (implementação irmã, não
    // usada pela UI real) — unificado aqui, que é a função que MyAdsTab.tsx
    // de fato importa.
    .not('status', 'eq', 'deleted');

  if (status !== 'all') q = q.eq('status', status);
  
  const { data, count, error } = await q
    .order('created_at', { ascending: false })
    .range(from, from + limit - 1);
    
  if (error) throw error;
  return { data: data || [], total: count || 0 };
}

/** Quantos destaques o vendedor usa agora (o banco conta todos os não retirados). */
export async function contarDestaques(userId: string): Promise<number> {
  const { count, error } = await getSupabase()
    .from('ads').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('featured', true);
  if (error) throw error;
  return count || 0;
}

export async function alterarDestaque(adId: string, destacar: boolean) {
  const res = await fetch('/api/ads/destaque', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adId, destacar }),
  });
  const corpo = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(corpo.error || '');
}

export async function deleteAd(adId: string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // Soft-delete: preserva o registro para auditoria, enquanto o remove da listagem pública
  const { error } = await getSupabase()
    .from('ads')
    .update({ status: 'deleted', updated_at: new Date().toISOString() })
    .eq('id', adId)
    .eq('user_id', session.user.id);
  if (error) throw error;
}

// ── COTA DE ANÚNCIOS (janela de graça de downgrade) ─────────────────────────
// Ver supabase/migrations/20260901110000_grace_period_pausa_anuncios_excedentes.sql.
/** Anúncio vencido volta para a análise e, aprovado, fica no ar sem validade. */
export async function renovarAnuncio(adId: string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  const { data, error } = await getSupabase()
    .from('ads').update({ status: 'pending', updated_at: new Date().toISOString() })
    .eq('id', adId).eq('user_id', session.user.id).eq('status', 'expired')
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Anúncio não encontrado ou já renovado — recarregue a página.');
}

// Mesmo padrão de toggleAdStatus/rpcToggleFav logo acima: chamada direta do
// client (anon key + sessão do usuário), não passa por rota de API — as duas
// funções SQL abaixo derivam o usuário de auth.uid() internamente.
export async function getAdQuotaPending() {
  const session = await getSession();
  if (!session) return null;
  const { data, error } = await getSupabase()
    .from('ad_quota_pending')
    .select('max_ads, deadline')
    .eq('user_id', session.user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function applyAdQuotaGraceSelection(keepAdIds: string[]) {
  const { error } = await getSupabase().rpc('apply_ad_quota_grace_selection', { p_keep_ad_ids: keepAdIds });
  if (error) throw error;
}

export async function toggleAdStatus(adId: string, currentStatus: string) {
  const session = await getSession();
  if (!session) throw new Error('Não autenticado');
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // newStatus vinha só do `currentStatus` que o CHAMADOR passa, nunca
  // conferido contra o status real no banco. Como o único guard de
  // moderação (trigger guard_ad_moderation) só barra transições ENTRANDO
  // em 'active', chamar toggleAdStatus(idDeUmAnuncioJaExcluido, 'qualquer
  // coisa que não seja "paused"') via console do navegador (mesma sessão,
  // supabase-js já no bundle) forçava newStatus='paused' e ressuscitava um
  // anúncio soft-deletado, contornando a garantia documentada em
  // deleteAd() de que o registro fica permanentemente fora de circulação.
  // `.eq('status', currentStatus)` faz o UPDATE só valer se o status real
  // no banco bater com o que o chamador alegou — currentStatus !== o
  // status verdadeiro (ex.: 'deleted') não afeta nenhuma linha.
  const newStatus = currentStatus === 'paused' ? 'active' : 'paused';
  const { data, error } = await getSupabase()
    .from('ads').update({ status: newStatus, updated_at: new Date().toISOString() })
    .eq('id', adId).eq('user_id', session.user.id).eq('status', currentStatus)
    .select('id');
  if (error) throw error;
  if (!data || data.length === 0) throw new Error('Anúncio não encontrado ou status desatualizado — recarregue a página.');
  return newStatus;
}

// BUG CORRIGIDO (varredura cruzada de cenários, feature aprovada pelo
// usuário): lia de `transactions`, uma tabela de um design de billing
// anterior ao atual (subscriptions + gateways reais) — nenhum código hoje
// grava linhas nela, então "Histórico de Faturas" estava sempre vazio ou
// mostrando dados congelados/nunca atualizados pra qualquer usuário real.
// `subscriptions` não é um livro-razão de faturas (não há uma linha por
// cobrança/mês) — é o estado atual da assinatura, ocasionalmente com mais
// de uma linha por usuário (ex.: assinatura antiga cancelada + nova). Por
// isso BillingTab.tsx passou a chamar isso de "Histórico de Assinaturas",
// não "Histórico de Faturas" — mostrar como se fosse uma fatura por mês
// seria inventar dados que o schema não tem.
export async function getMyBilling(): Promise<LinhaAssinatura[]> {
  const session = await getSession();
  if (!session) return [];
  const { data, error } = await getSupabase()
    .from('subscriptions').select('*').eq('user_id', session.user.id)
    .order('created_at', { ascending: false }).limit(50);
  // Engolir o erro fazia uma falha de rede parecer "você não tem assinaturas".
  if (error) throw error;
  return data || [];
}


export const PLAN_META: Record<string, { label: string; ads: number; featured: number; desc: string }> = {
  free:    { label: 'Grátis',  ads: 3,   featured: 0,  desc: 'Até 3 anúncios ativos' },
  pro:     { label: 'Pro',     ads: 15,  featured: 2,  desc: 'Até 15 anúncios, 2 destaques' },
  premium: { label: 'Premium', ads: 999, featured: 10, desc: 'Anúncios ilimitados, 10 destaques' },
};
