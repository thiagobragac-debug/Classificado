import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getLocale } from '@/lib/idioma/locale-server';
import { createClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { rebaixarSeVencido } from '@/lib/contas/plano-vencido';
import { PLAN_META } from '@/lib/supabase';
import PainelClient from './PainelClient';
import type { Metadata } from 'next';

// BUG CORRIGIDO (auditoria de SEO, 2026-09-08): sem title próprio, a aba
// caía no default herdado do layout raiz ("Tauze Class" — igual a todo
// mundo). Sem efeito em ranking (já é noindex), só ajuda quem tem várias
// abas abertas a achar a certa. generateMetadata (não um objeto estático)
// pra usar o mesmo idioma do corpo da página.
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale();
  return {
    title: lang === 'es' ? 'Mi Panel' : 'Meu Painel',
    robots: { index: false, follow: false },
  };
}

export default async function PainelPage() {
  // BUG CORRIGIDO (revalidação do zero da auditoria de i18n): fallback do
  // Suspense abaixo hardcoded em PT, sem nenhuma lógica de idioma — esse
  // fallback é alcançável de verdade via navegação client-side pro /painel
  // (Header.tsx e CtaSection.tsx usam next/link).
  const lang = await getLocale();
  const loadingText = lang === 'es' ? 'Cargando panel...' : 'Carregando painel...';

  // Uma única chamada getUser() — o proxy já validou a autenticação
  // e negou acesso a não autenticados. Aqui buscamos os dados do usuário
  // para montar o painel sem chamada duplicada de auth.
  const supabase = await createClient();
  const adminSupabase = createAdminClient();

  // LENTIDÃO CORRIGIDA (auditoria 2026-12-24): o painel fazia 4 ondas de rede
  // em fila antes de mostrar qualquer coisa — getUser() → RPC de expiração →
  // perfil+secrets → stats+planos — cada uma cruzando Render(Virginia) ↔
  // Supabase(São Paulo). getClaims() valida o JWT localmente (assinatura +
  // expiração, sem rede — mesmo mecanismo do proxy.ts e do layout público) e
  // já dá o id do usuário, então tudo que só depende do id (getUser,
  // expiração de plano, contagem de anúncios, tabela de planos) parte junto.
  // Ficam 2 ondas: essa e a de perfil+secrets, que PRECISA vir depois da
  // checagem de expiração (ela pode rebaixar o plano que o perfil exibe).
  const { data: claimsData } = await supabase.auth.getClaims();
  const claimedId = typeof claimsData?.claims?.sub === 'string' ? claimsData.claims.sub : null;

  const runExpirationCheck = (userId: string) => rebaixarSeVencido(adminSupabase, userId);
  const runStats = (userId: string) => supabase.rpc('get_user_ad_stats', { p_user_id: userId });

  const [userResult, earlyExpiration, earlyStats, plansResult] = await Promise.all([
    supabase.auth.getUser(),
    claimedId ? runExpirationCheck(claimedId) : null,
    claimedId ? runStats(claimedId) : null,
    // BUG CORRIGIDO (teste do plano Grátis, 2026-08-25): o painel usava
    // PLAN_META, um objeto hardcoded em lib/supabase.ts desconectado da
    // tabela `plans` — se o admin mudasse max_ads/highlight_count em
    // /admin/planos, o contador do painel continuava com o valor antigo.
    // Busca a mesma tabela que o trigger enforce_ad_quota usa como fonte de
    // verdade, resolvendo a linha pelo mesmo critério já usado alhures no
    // código (webhook de pagamento usa nome pra pro/premium; o trigger usa
    // price=0 como fallback do plano grátis).
    supabase.from('plans').select('name, description, max_ads, highlight_count').eq('is_active', true),
  ]);
  const user = userResult.data.user;

  // Defesa em profundidade: fallback caso o proxy seja bypassado
  if (!user) {
    redirect('/login?error=no_user');
  }

  // getUser() (validação no servidor de auth) é a fonte de verdade do id. Se
  // as claims não trouxeram id, ou trouxeram um diferente (não deveria
  // acontecer), refaz as duas chamadas dependentes com o id confirmado.
  const idsBatem = claimedId === user.id;

  // --- Dynamic Expiration Check ---
  // Ensure that if a plan has passed its plan_expires_at date, the user is downgraded.
  // This prevents infinite access if gateways fail to send a cancellation webhook
  // or if the user cancelled but their plan was set to remain active until period end.
  //
  // BUG CORRIGIDO (achado ao vivo, validação completa do Stripe, 2026-09-01):
  // dois bugs empilhados faziam essa checagem nunca ter efeito real.
  // (1) A função SQL tinha uma regressão (migration 20260901110000, corrigida
  // em 20260901140000) que quebrava com erro 42703 em 100% das chamadas.
  // (2) MESMO corrigido o SQL, chamar via `supabase` (cliente da SESSÃO do
  // usuário, papel 'authenticated') faz o UPDATE em profiles.plan_id/
  // subscription_status/plan_expires_at ser silenciosamente REVERTIDO pelo
  // trigger tr_protect_sensitive_profile_fields — por design (ver migration
  // 20260828130000): esses campos só podem mesmo ser gravados por
  // service_role, exatamente pra impedir um usuário comum de se auto-conceder
  // plano pago. enforce_plan_expiration é SECURITY DEFINER, mas isso não
  // ajuda aqui — o trigger deliberadamente lê auth.role() (o papel de quem
  // fez a chamada de verdade), não o dono da função. Corrigido usando o
  // client admin (service_role) só para esta chamada — confirmado ao vivo
  // que só assim os 3 campos de profiles realmente mudam. `p_user_id` segue
  // vindo do server (user.id já resolvido acima via getUser()), nunca de
  // entrada do cliente, então não abre brecha nenhuma.
  const expirationResult = idsBatem && earlyExpiration ? earlyExpiration : await runExpirationCheck(user.id);
  const expirationCheckError = expirationResult.error;
  if (expirationCheckError) {
    console.error('[Painel] enforce_plan_expiration falhou — verificação de expiração de plano pode não ter rodado:', expirationCheckError.message);
  }

  // Buscar perfil e secrets em paralelo com colunas específicas
  const [{ data: profileData }, { data: secretsData }, { data: kycStatus, error: kycError }] = await Promise.all([
    supabase
      .from('profiles')
      // BUG CORRIGIDO (teste completo do site, 2026-08-24): faltavam
      // email_verified e phone_verified — ProfileTab usa esses campos pros
      // badges de verificação, que por isso sempre mostravam "Não Enviado"/
      // "Pendente" mesmo com o status real já atualizado no banco.
      .select('id, name, display_name, avatar_url, banner_url, bio, city, state, country, email_verified, phone_verified')
      .eq('id', user.id)
      .single(),
    supabase
      .from('user_secrets')
      // BUG CORRIGIDO (validação do zero, 3ª rodada): só buscava 'plan' —
      // CPF/CNPJ e endereço moraram para user_secrets desde a migration
      // 20260824210000, mas nunca voltaram a ser lidos aqui. ProfileTab.tsx
      // sempre resetava esses campos pra string vazia (achava que o usuário
      // nunca tinha preenchido nada) e, pior, "Salvar Perfil" reenviava
      // esses valores vazios pro updateProfile() — apagando CPF/endereço
      // reais em QUALQUER salvamento, mesmo editando só a bio. is_admin
      // continua propositalmente fora da lista — lógica de admin é server-only.
      // phone_whatsapp mudou de profiles pra cá (fechamento pré-produção,
      // vazamento de telefone pra qualquer usuário autenticado via RLS
      // pública de profiles).
      .select('plan, document_number, zip_code, street, number, complement, neighborhood, phone_whatsapp')
      .eq('id', user.id)
      .maybeSingle(),
    // A coluna não é pública: cada um lê só a própria situação.
    supabase.rpc('meu_kyc_status'),
  ]);
  if (kycError) console.error('[Painel] situação da verificação não lida:', kycError.message);

  let profile = profileData ? {
    ...profileData,
    kyc_status: kycStatus ?? undefined,
    plan: secretsData?.plan || 'free',
    document_number: secretsData?.document_number || '',
    zip_code: secretsData?.zip_code || '',
    street: secretsData?.street || '',
    number: secretsData?.number || '',
    complement: secretsData?.complement || '',
    neighborhood: secretsData?.neighborhood || '',
    phone_whatsapp: secretsData?.phone_whatsapp || '',
    // is_admin propositalmente omitido — lógica de admin deve ser server-only
  } : null;

  if (!profile) {
    // "Curar" contas sem perfil (pode acontecer em logins OAuth)
    const { data: newProfileRaw, error: insertError } = await supabase
      .from('profiles')
      .insert({
        id: user.id,
        name: user.user_metadata?.name || user.email?.split('@')[0] || 'Usuário',
        display_name: user.user_metadata?.display_name || user.email?.split('@')[0] || 'Usuário'
      })
      // BUG CORRIGIDO (teste completo do site, 2026-08-24): faltavam
      // email_verified e phone_verified — ProfileTab usa esses campos pros
      // badges de verificação, que por isso sempre mostravam "Não Enviado"/
      // "Pendente" mesmo com o status real já atualizado no banco.
      .select('id, name, display_name, avatar_url, banner_url, bio, city, state, country, email_verified, phone_verified')
      .single();

    if (newProfileRaw) {
      // O trigger no BD criará o user_secrets com plan='free', sem nenhum
      // dado de documento/endereço ainda.
      profile = {
        ...newProfileRaw,
        kyc_status: 'none',
        plan: 'free',
        document_number: '',
        zip_code: '',
        street: '',
        number: '',
        complement: '',
        neighborhood: '',
        phone_whatsapp: '',
      };
    } else {
      console.error('Erro ao auto-criar perfil:', insertError);
      redirect('/login?error=profile_creation_failed');
    }
  }

  // Filtro de segurança: apenas o necessário para o cliente
  const fullUser = {
    id: user.id,
    email: user.email,
    // BUG CORRIGIDO (teste completo do site, 2026-08-24): faltava — o badge
    // de e-mail em ProfileTab.tsx lê user.email_confirmed_at, mas fullUser
    // nunca repassava esse campo, então sempre mostrava "Pendente" mesmo
    // para conta com e-mail já confirmado.
    email_confirmed_at: user.email_confirmed_at,
    created_at: user.created_at,
    profile,
  };

  // stats (RPC) e plans já partiram na primeira onda, lá em cima.
  const statsResult = idsBatem && earlyStats ? earlyStats : await runStats(user.id);
  const { data: statsData, error: statsError } = statsResult;
  const { data: plansData } = plansResult;

  let adStats = { total: 0, active: 0 };
  if (!statsError && statsData && statsData.length > 0) {
    adStats = {
      total: statsData[0].total_ads || 0,
      active: statsData[0].active_ads || 0,
    };
  }

  const planRow =
    (profile.plan === 'premium' && plansData?.find(p => p.name.toLowerCase().includes('premium'))) ||
    (profile.plan === 'pro' && plansData?.find(p => p.name.toLowerCase().includes('pro'))) ||
    plansData?.find(p => p.max_ads !== undefined && p.name && !p.name.toLowerCase().includes('pro') && !p.name.toLowerCase().includes('premium')) ||
    null;

  const fallbackMeta = PLAN_META[profile.plan] || PLAN_META.free;
  const planMeta = planRow ? {
    label: planRow.name,
    desc: planRow.description || '',
    ads: planRow.max_ads,
    featured: planRow.highlight_count,
    // Convenção de exibição: qualquer limite alto configurado no admin
    // (>= 999) é tratado como "ilimitado" na UI, sem depender de um valor
    // mágico específico (o valor real hoje é 9999).
    unlimited: planRow.max_ads >= 999,
  } : { ...fallbackMeta, unlimited: fallbackMeta.ads >= 999 }; // fallback só se a busca acima falhar

  // Suspense required: PainelClient uses useSearchParams() internally (detects ?subscribed=1).
  // Without this, Next.js 14 App Router throws a build error.
  return (
    <Suspense fallback={<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', fontSize: '1rem', color: '#64748b' }}>{loadingText}</div>}>
      <PainelClient initialUser={fullUser} initialStats={adStats} initialPlanMeta={planMeta} />
    </Suspense>
  );
}
