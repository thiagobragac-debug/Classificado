import { caminhoDoLote } from '@/lib/leiloes/caminho-lote';
import { MetadataRoute } from 'next';
import { createAnonClient } from '@/lib/supabase-server';
import { buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale';

// Extraído de app/sitemap.ts (auditoria de SEO, 2026-09-08) pra ser
// compartilhado entre app/sitemap.ts (generateSitemaps + as fatias) e
// app/robots.ts (precisa saber quantos arquivos de sitemap existem agora
// pra listar cada um em "Sitemap:", já que generateSitemaps() substitui o
// /sitemap.xml único por /sitemap/{id}.xml — ver node_modules/next/dist/docs/
// .../generate-sitemaps.md desta versão). Toda a lógica de busca/montagem
// abaixo é EXATAMENTE a mesma de antes, só realocada — nenhum comportamento
// de dado mudou, só como o resultado final é fatiado em arquivos.

// Limite oficial do Google é 50.000 URLs (ou 50MB) por arquivo de sitemap.
// Fica com margem de segurança porque cada entrada aqui carrega também 3
// links hreflang (pt-BR/es/x-default), que pesam mais por URL do que um
// sitemap sem i18n.
export const SITEMAP_CHUNK_SIZE = 45_000;

// Cada entrada aponta pra URL canônica em PT e declara a variante ES via
// alternates.languages (mesmo mecanismo de generateMetadata em cada página —
// ver lib/idioma/locale.ts) — NÃO duplica uma entrada <url> própria por locale.
// Documentação oficial do Next (sitemap.md) e o próprio schema do
// sitemaps.org recomendam exatamente esse padrão: uma entrada por URL
// canônica, com <xhtml:link rel="alternate" hreflang="..."> apontando pras
// variantes, em vez de linhas duplicadas por idioma.
function withLang(baseUrl: string, path: string) {
  return buildHreflangAlternates(baseUrl, path);
}

// Maior data válida entre as fornecidas (ISO string ou null/undefined) — usada
// pra derivar um lastModified HONESTO a partir de dados reais já buscados do
// banco, em vez de `new Date()` (o instante de geração do sitemap). Ignora
// entradas ausentes; retorna undefined se nenhuma data válida sobrar (o campo
// é opcional em MetadataRoute.Sitemap — melhor omitir do que inventar).
function maxDate(dates: Array<string | null | undefined>): Date | undefined {
  let max: Date | undefined;
  for (const d of dates) {
    if (!d) continue;
    const parsed = new Date(d);
    if (isNaN(parsed.getTime())) continue;
    if (!max || parsed > max) max = parsed;
  }
  return max;
}

// BUG CRÍTICO CORRIGIDO (achado ao vivo em produção, 2026-09-26): antes desta
// função existir, cada seção (categorias/institucionais/ads/vendedores/
// leilões/eventos) vivia sob o MESMO try/catch de getAllSitemapEntries(),
// com "if (error) throw error" deliberado pra "bail out cedo" -- na prática
// isso significa que a falha de UMA fonte de dados derruba TODAS as outras
// junto, caindo no fallback de emergência de 5 URLs estáticas. Foi
// exatamente o que aconteceu: o deploy do código novo de eventos.slug (fix
// UUID->slug) rodou o `next build` ANTES da migration SQL correspondente
// ser aplicada no Supabase -- a query de `eventos` falhou com
// "42703: column eventos.slug does not exist", e ads/vendedores/categorias/
// leilões desapareceram do sitemap junto, mesmo sem relação nenhuma com o
// problema real. Como a página usa ISR (revalidate=3600), isso ficou
// congelado servindo só 5 URLs em produção até a próxima regeneração.
// safeQuery isola cada fetch: uma falha vira só um console.error + fallback
// vazio PRA AQUELA seção, sem afetar as demais.
//
// Exceção (31/12/2026): sem os anúncios ou os vendedores o mapa fica quase vazio, e o Google
// guardava essa versão por uma hora ou mais. Com `essencial`, a falha é lançada e o Next continua
// servindo o último mapa bom. Durante o build não: lá ainda não há versão anterior, e lançar
// derrubaria a publicação.
const noBuild = () => process.env.NEXT_PHASE === 'phase-production-build';
class SecaoEssencialFora extends Error {}
async function safeQuery<T>(label: string, fn: () => Promise<T>, fallback: T, essencial = false): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (essencial && !noBuild()) throw new SecaoEssencialFora(`sitemap: "${label}" não lido (${(err as { message?: string } | null)?.message ?? err})`);
    console.error(`Erro gerando a seção "${label}" do sitemap:`, err);
    return fallback;
  }
}

// Usamos createAnonClient() (não createClient()) porque todo o conteúdo
// deste sitemap é público — createClient() lê cookies() (API de request-time
// que força o Next a tratar a rota como dinâmica em toda requisição).
// createAnonClient() faz suas queries via fetch com `next: { revalidate:
// 3600 }` (ver lib/supabase-server.ts), então o próprio Next.js cacheia os
// resultados das consultas por até 1h via Data Cache — é isso que evita que
// cada crawl dispare múltiplos roundtrips de banco. Esse mesmo Data Cache é
// o que faz app/sitemap.ts e app/robots.ts (os dois chamam esta função)
// dividirem o custo em vez de duplicá-lo — mesma URL de fetch, mesma janela
// de revalidate, cache batido nos dois.
export async function getAllSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
  // 2026-09-26): tinha sua própria cópia divergente do fallback de SITE_URL
  // (sem www) — ver comentário completo em lib/idioma/locale.ts.
  const baseUrl = SITE_URL;

  // Fallback de EMERGÊNCIA — só usado se a consulta ao banco falhar por
  // completo (ver catch no fim da função). `new Date()` só é aceitável aqui:
  // é o único cenário em que não sobra nenhum dado real do banco pra derivar
  // uma data honesta, e ainda assim é preferível a devolver um sitemap vazio.
  const emergencyStaticRoutes: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: new Date(), changeFrequency: 'daily', priority: 1.0, alternates: { languages: withLang(baseUrl, '/') } },
    { url: `${baseUrl}/listagem`, lastModified: new Date(), changeFrequency: 'always', priority: 0.9, alternates: { languages: withLang(baseUrl, '/listagem') } },
    { url: `${baseUrl}/planos`, lastModified: new Date(), changeFrequency: 'monthly', priority: 0.6, alternates: { languages: withLang(baseUrl, '/planos') } },
    { url: `${baseUrl}/eventos`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.8, alternates: { languages: withLang(baseUrl, '/eventos') } },
    { url: `${baseUrl}/leiloes`, lastModified: new Date(), changeFrequency: 'daily', priority: 0.8, alternates: { languages: withLang(baseUrl, '/leiloes') } },
  ];

  // BUG CRÍTICO CORRIGIDO (CI, 2026-09-27 — 8 runs consecutivos falhando,
  // confirmado ao vivo no log do GitHub Actions run #160): app/sitemap.ts usa
  // generateSitemaps(), que faz o Next.js PRÉ-RENDERIZAR /sitemap/{id}.xml em
  // BUILD TIME (SSG), diferente de uma rota dinâmica comum. safeQuery() acima
  // isola cada exceção corretamente (log + fallback, nunca relança) — mas
  // mesmo assim o Next aborta a página inteira após esgotar tentativas quando
  // os fetches subjacentes falham, derrubando `next build` por completo. O
  // step Build do workflow (.github/workflows/ci.yml) roda com hosts
  // Supabase placeholder de propósito (não precisam ser reais, só
  // sintaticamente válidos) — mas esta rota SSG tentava se conectar mesmo
  // assim, e o ENOTFOUND desse hostname falso é o que derrubava o build.
  // SITEMAP_BUILD_SKIP_NETWORK é setada SÓ nesse step (não em "Testes
  // unitários" — sitemap-data.test.ts precisa da lógica real rodando contra
  // seus mocks) — deliberadamente não usamos `process.env.CI` aqui porque o
  // runner já define isso como 'true' pro job INTEIRO, o que faria este
  // early-return disparar também durante os testes unitários e quebrar as
  // asserções deles (esperam URLs reais mockadas, não o fallback de
  // emergência). Em produção (Render) esta env var nunca está presente.
  if (process.env.SITEMAP_BUILD_SKIP_NETWORK === 'true') {
    return emergencyStaticRoutes;
  }

  try {
    const supabase = createAnonClient();

    // BUG CORRIGIDO (auditoria de SEO): /categoria/[slug] é uma landing
    // pública indexável (tem generateMetadata, canonical e JSON-LD próprios
    // — ver app/(public)/categoria/[slug]/page.tsx) e é linkada de propósito
    // na home (JSON-LD Organization/ItemList) e no rodapé, mas nunca entrava
    // no sitemap — confirmado gerando o sitemap.xml ao vivo (zero URLs
    // "/categoria/"). Query direta via createAnonClient() (não
    // getAllCategories(), que usa createClient() e leria cookies(), forçando
    // esta rota a virar dinâmica — mesmo motivo pelo qual ads/profiles
    // também usam createAnonClient() aqui).
    type CategoryRow = { id: string };
    const categoriesData = await safeQuery('categories', async () => {
      const { data, error } = await supabase.from('categories').select('id').eq('active', true);
      if (error) throw error;
      return data || [];
    }, [] as CategoryRow[]);

    // BUG CORRIGIDO (SEO — canonical mismatch): a entrada estática genérica
    // de `/institucional` (sem query string) apontava pra uma URL diferente
    // da que a própria página declara como canônica pra si mesma —
    // confirmado ao vivo: fetch('/institucional') devolve
    // <link rel="canonical" href=".../institucional?page=sobre">, porque
    // generateMetadata() em institucional/page.tsx usa
    // pageParam = params.page ?? 'sobre' e canonicaliza pra
    // `/institucional?page=${pageData.id}` (nunca pra `/institucional` puro).
    // Isso é o padrão clássico de "Submitted URL not selected as canonical"
    // no Search Console. Além disso, das 10 páginas institucionais reais, só
    // a de 'sobre' tinha qualquer entrada no sitemap — as outras 9
    // dependiam 100% de link interno (sidebar) pra serem descobertas. Troca
    // a entrada única por uma entrada por página real, buscada do banco —
    // mesmo padrão de categoryEntries/adEntries acima. Sem filtro de
    // ativo/publicado porque a própria página (institucional/page.tsx) faz
    // `.select('*')` sem esse filtro — replicar um filtro aqui esconderia do
    // sitemap páginas que a página pública mostra normalmente.
    type InstitutionalPageRow = { id: string; updated_at: string | null };
    const institutionalPagesData = await safeQuery('institutional_pages', async () => {
      const { data, error } = await supabase.from('institutional_pages').select('id, updated_at');
      if (error) throw error;
      return data || [];
    }, [] as InstitutionalPageRow[]);

    const institutionalEntries: MetadataRoute.Sitemap = (institutionalPagesData || []).map(
      (p: InstitutionalPageRow) => ({
        url: `${baseUrl}/institucional?page=${encodeURIComponent(p.id)}`,
        lastModified: p.updated_at || undefined,
        changeFrequency: 'monthly',
        priority: 0.5,
        alternates: { languages: withLang(baseUrl, `/institucional?page=${encodeURIComponent(p.id)}`) },
      })
    );

    // Fetch all active ads — paginado de verdade via .range(), em lotes de
    // 1000. Sem isso, o PostgREST aplica um limite default (~1000 linhas) por
    // resposta sem avisar, e sem .order() o subconjunto retornado não é
    // determinístico entre execuções (relevante aqui porque este handler
    // pode rodar de novo a cada `revalidate` segundos).
    // MIGRAÇÃO UUID→SLUG: /anuncio, /vendedor e /leiloes agora usam slug na
    // URL pública (ver supabase/migrations/20260830100000_..., ads.slug/
    // profiles.slug/auction_events.slug) — o sitemap precisa listar a URL
    // canônica de slug, nunca o UUID cru (que só sobrevive como fallback
    // com 301, não deve ser o que o Google indexa a partir daqui).
    //
    // `category_id` entrou no select (auditoria de SEO, correção de
    // lastModified): usado só pra derivar a data real de "última mudança"
    // de cada categoria abaixo (categoryLastModified) — nunca exposto numa
    // URL nem enviado ao cliente.
    type AdRow = { id: string; slug: string; user_id: string | null; category_id: string | null; updated_at: string | null; created_at: string };
    const ads: AdRow[] = await safeQuery('ads', async () => {
      const PAGE_SIZE = 1000;
      const collected: AdRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from('ads')
          .select('id, slug, user_id, category_id, updated_at, created_at')
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        collected.push(...(data as AdRow[]));
        if (data.length < PAGE_SIZE) break;
      }
      return collected;
    }, [] as AdRow[], true);

    const adEntries: MetadataRoute.Sitemap = ads.map((ad) => ({
      url: `${baseUrl}/anuncio/${encodeURIComponent(ad.slug)}`,
      lastModified: ad.updated_at || ad.created_at,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: { languages: withLang(baseUrl, `/anuncio/${encodeURIComponent(ad.slug)}`) },
    }));

    // BUG CORRIGIDO (auditoria de SEO): lastModified de categoria era sempre
    // `new Date()` (o instante em que o sitemap foi gerado) — como
    // `revalidate = 3600` faz este handler rodar de novo a cada hora, o
    // <lastmod> de TODA categoria mudava a cada hora mesmo sem nenhum
    // anúncio novo, um sinal que buscadores tendem a passar a ignorar
    // quando provado falso repetidamente. `categories` não expõe uma coluna
    // updated_at própria (não confirmada no schema — arriscado assumir),
    // então derivamos a data real da categoria do anúncio ATIVO mais
    // recente dela (já temos `ads` acima, com category_id): é o sinal mais
    // fiel disponível de "quando essa categoria teve conteúdo novo pela
    // última vez". Categoria sem nenhum anúncio ativo fica sem
    // lastModified (undefined é válido no tipo Sitemap) — melhor omitir do
    // que inventar uma data.
    const categoryLastModified = new Map<string, Date>();
    for (const ad of ads) {
      if (!ad.category_id) continue;
      const d = maxDate([ad.updated_at, ad.created_at]);
      if (!d) continue;
      const prev = categoryLastModified.get(ad.category_id);
      if (!prev || d > prev) categoryLastModified.set(ad.category_id, d);
    }

    const categoryEntries: MetadataRoute.Sitemap = (categoriesData || []).map((c: CategoryRow) => ({
      url: `${baseUrl}/categoria/${encodeURIComponent(c.id)}`,
      lastModified: categoryLastModified.get(c.id),
      changeFrequency: 'daily',
      priority: 0.8,
      alternates: { languages: withLang(baseUrl, `/categoria/${encodeURIComponent(c.id)}`) },
    }));

    // Vendedores com pelo menos um ad ativo — reaproveita os user_id já
    // trazidos pela busca de ads acima (sem roundtrip extra só pra descobrir
    // quem tem anúncio ativo). lastModified vem de profiles.updated_at/
    // created_at reais (não de `new Date()`).
    const sellerIds = Array.from(
      new Set(ads.map((ad) => ad.user_id).filter((id): id is string => !!id))
    );
    type ProfileRow = { id: string; slug: string; updated_at: string | null; created_at: string };
    const profiles: ProfileRow[] = await safeQuery('profiles', async () => {
      const PROFILE_CHUNK = 100; // os códigos vão no endereço da consulta: 500 passavam do tamanho aceito
      const collected: ProfileRow[] = [];
      for (let i = 0; i < sellerIds.length; i += PROFILE_CHUNK) {
        const chunk = sellerIds.slice(i, i + PROFILE_CHUNK);
        const { data, error } = await supabase
          .from('profiles')
          .select('id, slug, updated_at, created_at')
          .in('id', chunk);
        if (error) throw error;
        if (data) collected.push(...(data as ProfileRow[]));
      }
      return collected;
    }, [] as ProfileRow[], true);

    const sellerEntries: MetadataRoute.Sitemap = profiles.map((p) => ({
      url: `${baseUrl}/vendedor/${encodeURIComponent(p.slug)}`,
      lastModified: p.updated_at || p.created_at,
      changeFrequency: 'weekly',
      priority: 0.6,
      alternates: { languages: withLang(baseUrl, `/vendedor/${encodeURIComponent(p.slug)}`) },
    }));

    // Fetch upcoming/live events (auction_events) e feiras (eventos).
    //
    // BUG CRÍTICO CORRIGIDO (auditoria de SEO — verificação ao vivo desta
    // rodada): esta função antes juntava auction_events + eventos numa única
    // `eventEntries`, listando `/eventos/{id}` pra AMBAS as tabelas. Só que
    // proxy.ts (bloco EVENTO_AUCTION_REGEX) intercepta qualquer acesso a
    // `/eventos/{uuid-de-leilão}` e responde com um redirect 308 PERMANENTE
    // pra `/leiloes/{slug}` — correção deliberada de conteúdo quase-duplicado
    // (ver comentário lá e em eventos/[id]/page.tsx::findEvent). Confirmado
    // ao vivo nesta auditoria: GET /eventos/{uuid de auction_events} responde
    // 308 → /leiloes/{slug}, pra TODO leilão não-draft, sem exceção. O
    // sitemap nunca tinha sido atualizado pra refletir essa regra — ele
    // enviava ao Google exatamente a URL que o próprio site redireciona,
    // desperdiçando crawl budget e virando "Página com redirecionamento" no
    // Search Console em vez de "Indexada". `eventEntries` agora só nasce da
    // tabela `eventos` (feiras reais — Expointer, Agrishow etc. — que não
    // têm rota alternativa nem sofrem esse redirect); `auction_events`
    // continua indexado exclusivamente via `auctionRouteEntries` abaixo
    // (/leiloes/{slug}), a única URL que responde 200 de verdade pra um
    // leilão. Nenhuma das duas tabelas tem coluna `updated_at`, só
    // `created_at`.
    type AuctionEventRow = { id: string; slug: string; created_at: string };
    const auctionEvents = await safeQuery('auction_events', async () => {
      const { data, error } = await supabase
        .from('auction_events')
        .select('id, slug, created_at')
        .neq('status', 'draft');
      if (error) throw error;
      return data || [];
    }, [] as AuctionEventRow[]);

    // Cada lote tem página própria.
    type LoteRow = { id: string; lot_number: string; auction_id: string };
    const lotes = auctionEvents.length === 0 ? [] : await safeQuery('auction_lots', async () => {
      const { data, error } = await supabase.from('auction_lots').select('id, lot_number, auction_id').in('auction_id', auctionEvents.slice(0, 100).map((e) => e.id));
      if (error) throw error;
      return (data || []) as LoteRow[];
    }, [] as LoteRow[]);
    const lotEntries: MetadataRoute.Sitemap = auctionEvents.flatMap((ev) => {
      const doLeilao = lotes.filter((l) => l.auction_id === ev.id);
      return doLeilao.map((l) => {
        const caminho = caminhoDoLote(encodeURIComponent(ev.slug), l, doLeilao);
        return { url: `${baseUrl}${caminho}`, lastModified: ev.created_at, changeFrequency: 'weekly' as const, priority: 0.6, alternates: { languages: withLang(baseUrl, caminho) } };
      });
    });

    type EventoRow = { id: string; slug: string; created_at: string };
    const eventos = await safeQuery('eventos', async () => {
      const { data, error } = await supabase
        .from('eventos')
        .select('id, slug, created_at');
      if (error) throw error;
      return data || [];
    }, [] as EventoRow[]);

    // MIGRAÇÃO UUID→SLUG (auditoria de SEO, 2026-09-26): eventos ganhou slug
    // próprio (migration 20260926100000) — sitemap agora emite a mesma URL
    // canônica que a própria página usa (ver app/(public)/eventos/[slug]/
    // page.tsx), em vez do id cru que hoje sofre redirect 308.
    const eventEntries: MetadataRoute.Sitemap = (eventos || []).map((ev) => ({
      url: `${baseUrl}/eventos/${encodeURIComponent(ev.slug)}`,
      lastModified: ev.created_at,
      changeFrequency: 'weekly',
      priority: 0.7,
      alternates: { languages: withLang(baseUrl, `/eventos/${encodeURIComponent(ev.slug)}`) },
    }));

    // /leiloes/[slug] resolve só contra auction_events (ver
    // app/(public)/leiloes/[slug]/page.tsx) — única entrada indexável pra
    // cada leilão (ver correção acima).
    const auctionRouteEntries: MetadataRoute.Sitemap = (auctionEvents || []).map((ev) => ({
      url: `${baseUrl}/leiloes/${encodeURIComponent(ev.slug)}`,
      lastModified: ev.created_at,
      changeFrequency: 'weekly',
      priority: 0.7,
      alternates: { languages: withLang(baseUrl, `/leiloes/${encodeURIComponent(ev.slug)}`) },
    }));

    // BUG CORRIGIDO (auditoria de SEO): as 5 rotas estáticas abaixo usavam
    // `lastModified: new Date()` incondicionalmente — o instante de geração
    // do sitemap, não uma mudança real de conteúdo. Home/listagem/eventos/
    // leilões agregam conteúdo que de fato muda com frequência (novos
    // anúncios/eventos), então derivamos a data do registro mais recente já
    // buscado acima em vez de "agora". /planos é essencialmente estático
    // (sem tabela própria que rastreie a última mudança de preço) — fica sem
    // lastModified, honesto sobre não termos essa informação, em vez de
    // inventar uma data que muda toda hora sem motivo.
    const latestAdDate = maxDate(ads.length > 0 ? [ads[0].updated_at, ads[0].created_at] : []);
    const latestEventDate = maxDate([
      ...(eventos || []).map((e) => e.created_at),
      ...(auctionEvents || []).map((e) => e.created_at),
    ]);
    const latestAuctionDate = maxDate((auctionEvents || []).map((e) => e.created_at));

    const staticRoutes: MetadataRoute.Sitemap = [
      {
        url: `${baseUrl}`,
        lastModified: latestAdDate,
        changeFrequency: 'daily',
        priority: 1.0,
        alternates: { languages: withLang(baseUrl, '/') },
      },
      {
        url: `${baseUrl}/listagem`,
        lastModified: latestAdDate,
        changeFrequency: 'always',
        priority: 0.9,
        alternates: { languages: withLang(baseUrl, '/listagem') },
      },
      {
        url: `${baseUrl}/planos`,
        changeFrequency: 'monthly',
        priority: 0.6,
        alternates: { languages: withLang(baseUrl, '/planos') },
      },
      {
        url: `${baseUrl}/divulgue-seu-leilao`,
        changeFrequency: 'monthly',
        priority: 0.6,
        alternates: { languages: withLang(baseUrl, '/divulgue-seu-leilao') },
      },
      // BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
      // 2026-09-26): /anunciar (funil principal de captação de vendedores,
      // já com canonical/hreflang/OG próprios corrigidos numa auditoria
      // anterior) nunca entrou no sitemap — só descobrível por link
      // interno, nunca pelo sinal mais forte de descoberta do Google.
      {
        url: `${baseUrl}/anunciar`,
        changeFrequency: 'monthly',
        priority: 0.7,
        alternates: { languages: withLang(baseUrl, '/anunciar') },
      },
      {
        url: `${baseUrl}/eventos`,
        lastModified: latestEventDate,
        changeFrequency: 'daily',
        priority: 0.8,
        alternates: { languages: withLang(baseUrl, '/eventos') },
      },
      {
        url: `${baseUrl}/leiloes`,
        lastModified: latestAuctionDate,
        changeFrequency: 'daily',
        priority: 0.8,
        alternates: { languages: withLang(baseUrl, '/leiloes') },
      },
    ];

    return [
      ...staticRoutes,
      ...categoryEntries,
      ...institutionalEntries,
      ...adEntries,
      ...sellerEntries,
      ...eventEntries,
      ...auctionRouteEntries,
      ...lotEntries,
    ];
  } catch (err) {
    if (err instanceof SecaoEssencialFora) throw err;
    console.error('Error generating dynamic sitemap:', err);
    // Graceful fallback if database fails
    return emergencyStaticRoutes;
  }
}
