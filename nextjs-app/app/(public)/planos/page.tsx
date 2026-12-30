import React, { Suspense } from 'react'
import type { Metadata } from 'next'
import { SUPABASE_URL, SUPABASE_ANON } from '@/lib/supabase'
import PricingClientUI, { Plan } from './PricingClientUI'
import { getLocale } from '@/lib/idioma/locale-server'
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale'


// BUG CORRIGIDO (auditoria completa de i18n, 2026-08-26/27): metadata era um
// objeto estático sempre em português — visitantes com tc_lang=es viam
// title/description em PT na aba do navegador e nos resultados de busca.
// Convertido para generateMetadata(), mesmo padrão já usado em
// app/(public)/eventos/[id]/page.tsx.
// BUG CORRIGIDO (auditoria de SEO — marca duplicada/incorreta no title):
// o title levava um sufixo manual "| Classificado Agro" (nome que não é o
// da marca) e ainda ficava com o sufixo "| Tauze Class" duplicado por cima,
// aplicado pelo title.template do layout raiz (app/(public)/layout.tsx:
// `template: '%s | Tauze Class'`) — resultado na aba do navegador era
// "Planos e Preços | Classificado Agro | Tauze Class". Basta o title puro
// aqui; o layout raiz já aplica " | Tauze Class" sozinho via template
// (mesmo padrão de app/(public)/eventos/page.tsx: title: 'Agenda de
// Eventos', sem sufixo nenhum).
const METADATA_I18N = {
  pt: {
    title: 'Planos e Preços',
    description: 'Escolha o melhor plano para anunciar e vender mais rápido nos classificados agro do Mercosul.',
    ogTitle: 'Planos e Preços | Tauze Class',
    ogAlt: 'Planos Tauze Class',
  },
  es: {
    title: 'Planes y Precios',
    description: 'Elige el mejor plan para publicar y vender más rápido en los clasificados agro del Mercosur.',
    ogTitle: 'Planes y Precios | Tauze Class',
    ogAlt: 'Planes Tauze Class',
  },
} as const

const LOADING_I18N = {
  pt: 'Carregando planos...',
  es: 'Cargando planes...',
} as const


// BUG CORRIGIDO (auditoria de SEO): esta página não declarava `alternates`
// nem `openGraph`/`twitter` — o Next.js mescla esses campos ausentes com os
// do layout pai (app/(public)/layout.tsx), que descrevem a HOME. Resultado
// confirmado ao vivo (HTML bruto via fetch direto, sem hidratação): o
// canonical de /planos apontava para a home, e og:title/og:image eram os da
// home — a página comercial de assinatura corria risco de nunca ser
// indexada como entidade própria, e um link de plano compartilhado mostrava
// o card errado. Mesmo padrão de canonical + openGraph real (com URL
// própria por idioma via /es) já usado em institucional/page.tsx.
type PlanoBruto = Omit<Plan, 'featuresList' | 'featuresListEs' | 'tier'> & {
  features?: string | string[] | null;
  features_es?: string | string[] | null;
  tier?: string | null;
};

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale()
  const m = METADATA_I18N[lang]
  const canonicalUrl = `${SITE_URL}${localizedPath('/planos', lang)}`

  return {
    title: m.title,
    description: m.description,
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, '/planos'),
    },
    openGraph: {
      title: m.ogTitle,
      description: m.description,
      url: canonicalUrl,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      images: [{ url: `${SITE_URL}/assets/hero_farm.webp`, width: 1200, height: 630, alt: m.ogAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: m.ogTitle,
      description: m.description,
      images: [`${SITE_URL}/assets/hero_farm.webp`],
    },
  }
}

// BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
// 2026-09-26): revalidate=3600 (ISR) + getLocale() (cookies()/headers())
// é a MESMA combinação já identificada e corrigida em
// leiloes/[slug]/page.tsx e eventos/[id]/page.tsx — o Next cacheia o HTML
// gerado e serve o MESMO idioma pra todo mundo dentro da janela de 1h,
// independente do cookie tc_lang de quem está pedindo a página (o Google
// pode ver /es/planos com conteúdo em PT, ou vice-versa, dependendo de
// qual requisição disparou a última regeneração). Diferente de
// institucional/page.tsx e eventos/page.tsx, que leem searchParams (força
// dinâmico por requisição de graça), /planos não lê searchParams no
// servidor — PricingClientUI só usa useSearchParams no client — por isso
// ficava exposta. force-dynamic troca o ganho de ISR por corretude de
// i18n, mesmo trade-off já aceito nos outros dois arquivos.
export const dynamic = 'force-dynamic';

export default async function PlanosPage() {
  // SSR / ISR: Fetch plans on the server directly via REST API
  // This avoids client-side Supabase setup issues in Server Components and is blazing fast for SEO
  let plans: Plan[] = []
  // BUG CORRIGIDO (varredura cruzada de cenários): sem esta flag, uma
  // falha real de rede/RLS produzia o mesmo `plans=[]` de "tabela
  // genuinamente vazia" — PricingClientUI não tinha como distinguir os
  // dois casos e renderizava o grid/tabela em branco sem explicação.
  let plansError = false
  const lang = await getLocale()

  // Promoção "50% OFF no primeiro ciclo" (achado ao vivo, 27/set/2026):
  // platform_settings tem RLS de leitura pública para qualquer chave que
  // não seja secreta (ver is_secret_setting_key no Postgres) -- mesmo fetch
  // REST direto. Falha de rede aqui é tratada como "promoção desativada"
  // (fail-closed do lado do desconto, nunca mostra um preço que o checkout
  // depois não honraria).
  //
  // BUG CORRIGIDO (achado ao vivo, 03/out/2026): este fetch usava o Data
  // Cache (revalidate 3600), mas o checkout lê o toggle sem cache -- depois
  // de o admin ligar/desligar a promoção, a vitrine ficava até 1h anunciando
  // o estado antigo (ex.: "50% OFF / R$39,50" com a promoção já desligada e
  // o checkout cobrando R$79). A flag é uma linha minúscula e a página já é
  // force-dynamic, então lê sempre fresco; só `plans` continua em cache.
  let promoPrimeiroCicloAtivo = false
  try {
    const promoRes = await fetch(
      `${SUPABASE_URL}/rest/v1/platform_settings?key=eq.promo_primeiro_ciclo_ativo&select=value`,
      {
        headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
        cache: 'no-store',
        // Sem cache, esta leitura passou a estar no caminho crítico da página:
        // um Supabase lento não pode segurar a vitrine (cai em "sem promoção").
        signal: AbortSignal.timeout(3000),
      }
    )
    if (promoRes.ok) {
      const rows = await promoRes.json()
      promoPrimeiroCicloAtivo = rows?.[0]?.value === '1'
    }
  } catch (error) {
    console.error('Network error fetching promo_primeiro_ciclo_ativo:', error)
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/plans?is_active=eq.true&order=sort_order.asc`, {
      headers: {
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${SUPABASE_ANON}`,
        'Content-Type': 'application/json'
      },
      next: { revalidate: 3600 }
    })

    if (res.ok) {
      const rawPlans = await res.json()

      // Parse JSON features exactly once on the server
      plans = rawPlans.map((p: PlanoBruto) => {
        let featuresList: string[] = []
        try {
          featuresList = typeof p.features === 'string' ? JSON.parse(p.features) : (p.features || [])
        } catch {
          featuresList = []
        }

        // GAP CORRIGIDO (auditoria completa de i18n, 2026-08-26/27):
        // plans.features_es (jsonb, já populada pra migration + script) nunca
        // era lida — mesmo tratamento defensivo do features_pt acima, pro
        // caso a coluna venha como string em vez de array já parseado.
        let featuresListEs: string[] = []
        try {
          featuresListEs = typeof p.features_es === 'string' ? JSON.parse(p.features_es) : (p.features_es || [])
        } catch {
          featuresListEs = []
        }

        // Try to infer tier if not set in DB
        const tier = p.tier || (p.sort_order === 1 ? 'free' : p.sort_order === 2 ? 'pro' : p.sort_order === 3 ? 'premium' : '')

        return {
          ...p,
          featuresList,
          featuresListEs,
          tier
        } as Plan
      })
    } else {
      console.error('Failed to fetch plans for SSR:', await res.text())
      plansError = true
    }
  } catch (error) {
    console.error('Network error fetching plans:', error)
    plansError = true
  }

  return (
    // Suspense required: PricingClientUI uses useSearchParams() internally.
    // Without this boundary, Next.js 14 would throw an error and disable ISR (revalidate=3600).
    <Suspense fallback={<div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', color: '#64748b' }}>{LOADING_I18N[lang]}</div>}>
      <PricingClientUI initialPlans={plans} plansError={plansError} promoPrimeiroCicloAtivo={promoPrimeiroCicloAtivo} />
    </Suspense>
  )
}
