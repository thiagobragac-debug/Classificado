import { consultaAmpla, consultaDeBusca, corrigirBusca } from '@/lib/anuncios/busca-texto'
import { MOEDAS_ANUNCIO, moedaDeComparacao } from '@/lib/currency'
import type { Ad } from '@/components/ads/AdCard';
import { z } from 'zod';
import { createClient } from '@/lib/supabase-server';
import { logError } from '@/lib/monitoring';
import { MINIMO_PERTO, RADIUS_CLOSE_KM, RADIUS_WIDE_KM, type GeoFallbackInfo, type GeoFallbackLevel } from '@/lib/local/geo-cascade';

const PAGE_SIZE = 24;

export const BR_STATES: Record<string, string> = {
  'Acre': 'AC', 'AC': 'Acre',
  'Alagoas': 'AL', 'AL': 'Alagoas',
  'Amapá': 'AP', 'AP': 'Amapá',
  'Amazonas': 'AM', 'AM': 'Amazonas',
  'Bahia': 'BA', 'BA': 'Bahia',
  'Ceará': 'CE', 'CE': 'Ceará',
  'Distrito Federal': 'DF', 'DF': 'Distrito Federal',
  'Espírito Santo': 'ES', 'ES': 'Espírito Santo',
  'Goiás': 'GO', 'GO': 'Goiás',
  'Maranhão': 'MA', 'MA': 'Maranhão',
  'Mato Grosso': 'MT', 'MT': 'Mato Grosso',
  'Mato Grosso do Sul': 'MS', 'MS': 'Mato Grosso do Sul',
  'Minas Gerais': 'MG', 'MG': 'Minas Gerais',
  'Pará': 'PA', 'PA': 'Pará',
  'Paraíba': 'PB', 'PB': 'Paraíba',
  'Paraná': 'PR', 'PR': 'Paraná',
  'Pernambuco': 'PE', 'PE': 'Pernambuco',
  'Piauí': 'PI', 'PI': 'Piauí',
  'Rio de Janeiro': 'RJ', 'RJ': 'Rio de Janeiro',
  'Rio Grande do Norte': 'RN', 'RN': 'Rio Grande do Norte',
  'Rio Grande do Sul': 'RS', 'RS': 'Rio Grande do Sul',
  'Rondônia': 'RO', 'RO': 'Rondônia',
  'Roraima': 'RR', 'RR': 'Roraima',
  'Santa Catarina': 'SC', 'SC': 'Santa Catarina',
  'São Paulo': 'SP', 'SP': 'São Paulo',
  'Sergipe': 'SE', 'SE': 'Sergipe',
  'Tocantins': 'TO', 'TO': 'Tocantins',
};

// Modificado para suportar cursor em vez de page
export const adsSearchParamsSchema = z.object({
  cursor: z.string().optional(),
  page: z.coerce.number().min(1).catch(1).optional(), // Mantido temporariamente para retrocompatibilidade
  pais: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  estado: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  cidade: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  // Coordenadas da busca por raio em KM — ver getAdsListagemComFallbackGeografico.
  // String->number manual (em vez de z.coerce.number()) porque precisa
  // tratar entrada ausente/inválida como "sem coordenada" (undefined),
  // nunca como 0 — z.coerce.number() sozinho aceita '' como 0 (coerção do
  // JS), o que apontaria pro Golfo da Guiné em vez de "sem localização".
  lat: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val)
    .transform(val => {
      if (!val) return undefined;
      const n = Number(val);
      return Number.isFinite(n) && n >= -90 && n <= 90 ? n : undefined;
    }).optional(),
  lng: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val)
    .transform(val => {
      if (!val) return undefined;
      const n = Number(val);
      return Number.isFinite(n) && n >= -180 && n <= 180 ? n : undefined;
    }).optional(),
  // Raio em KM escolhido manualmente pelo usuário (AdsSidebar.tsx) —
  // sobrescreve a escada automática 100km->300km com um único valor.
  // Faixa 1-2000km: acima disso não é mais "raio", é praticamente
  // "qualquer lugar do Mercosul", sem sentido prático.
  raio: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val)
    .transform(val => {
      if (!val) return undefined;
      const n = Number(val);
      return Number.isFinite(n) && n > 0 && n <= 2000 ? n : undefined;
    }).optional(),
  categoria: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  subcategoria: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  finalidade: z.union([z.string(), z.array(z.string())]).transform(val => Array.isArray(val) ? val[0] : val).optional(),
  seller_id: z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i).optional().catch(undefined),
  // BUG CORRIGIDO (varredura completa de filtros pedida pelo usuário):
  // diferente de `ordem`/`page` (que já têm `.catch()`), preco_min/max sem
  // fallback fazia um valor não-numérico na URL (ex.: ?preco_min=abc,
  // editado manualmente) estourar ZodError sem tratamento — a página
  // inteira caía na tela de erro genérica (error.tsx) em vez de só
  // ignorar o filtro inválido. Mesmo padrão de `.catch()` de `page` acima:
  // input ausente OU inválido vira `undefined` (sem filtro de preço),
  // nunca derruba a página.
  preco_min: z.coerce.number().optional().catch(undefined),
  preco_max: z.coerce.number().optional().catch(undefined),
  moeda: z.enum(MOEDAS_ANUNCIO).optional().catch(undefined),
  busca: z.union([z.string(), z.array(z.string())])
    .transform(val => Array.isArray(val) ? val[0] : val)
    .transform(val => val?.trim().slice(0, 200)) // máximo 200 chars — previne sobrecarga do parser FTS
    .optional(),
  // Padrão: destaque pago primeiro (decisão do dono, 30/12/2026) -- é o que os planos prometem.
  ordem: z.enum(['recent', 'price_asc', 'price_desc', 'featured']).catch('featured'),
  destaque: z.enum(['true', 'false']).optional().catch(undefined),
  negociavel: z.enum(['true', 'false']).optional().catch(undefined),
});

export type AdsSearchParams = z.infer<typeof adsSearchParamsSchema>;

export const adSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title_pt: z.string(),
  title_es: z.string().nullable().optional(),
  price: z.number().nullable().optional(),
  currency: z.string().nullable().optional(),
  price_unit_pt: z.string().nullable().optional(),
  price_unit_es: z.string().nullable().optional(),
  negotiable: z.boolean().nullable().optional(),
  country: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  location_text: z.string().nullable().optional(),
  images: z.array(z.string()).nullable().optional(),
  tags_pt: z.array(z.string()).nullable().optional(),
  tags_es: z.array(z.string()).nullable().optional(),
  status: z.string().nullable().optional(),
  featured: z.boolean().nullable().optional(),
  created_at: z.string(),
  category_id: z.string().nullable().optional(),
});

export const adsResponseSchema = z.array(adSchema);
export type AdValidated = z.infer<typeof adSchema>;

// Uso interno (getAdsListagemComFallbackGeografico abaixo).
type Raio = { lat: number; lng: number; km: number };
const comparaPreco = (p: AdsSearchParams) => p.preco_min !== undefined || p.preco_max !== undefined || p.ordem === 'price_asc' || p.ordem === 'price_desc';

type ContextoGeo = { pais?: string | null; estado?: string | null; cidade?: string | null; lat?: number | null; lng?: number | null };

export async function getAdsListagem(params: AdsSearchParams, geoContext: ContextoGeo, raio?: Raio, ampla = false): Promise<{ ads: Ad[]; total: number; nextCursor: string | undefined }> {
  const sb = await createClient();

  // A função devolve linhas de `ads`, com as mesmas regras de acesso: os filtros, a contagem e
  // as páginas abaixo valem igual. Antes a lista de ids vinha cortada nos 300 mais próximos.
  const origem = (raio
    ? sb.rpc('ads_no_raio', { p_lat: raio.lat, p_lng: raio.lng, p_raio_km: raio.km }, { count: 'exact' })
    : sb.from('ads')) as ReturnType<typeof sb.from>;

  let q = origem
    // BUG CORRIGIDO (achado durante a validação do zero de i18n): a
    // migration 20260827100000_i18n_colunas_es.sql adicionou price_unit_es
    // e tags_es especificamente pra AdCard.tsx poder mostrar essas colunas
    // em espanhol (mesmo padrão já usado pra title_es) — mas este select
    // explícito nunca as buscava, então a listagem sempre caía no fallback
    // _pt, mesmo pra anúncios com tradução real preenchida.
    // count 'exact' (2026-12-26): com 'estimated', acima de 1.000 anúncios o
    // total vinha de uma estimativa ("1001 encontrados" com 1.206 no ar) e as
    // últimas páginas ficavam inalcançáveis. Contar poucos milhares de linhas
    // leva milissegundos; reavaliar se a tabela passar de ~50 mil.
    .select('id, slug, title_pt, title_es, price, currency, price_unit_pt, price_unit_es, negotiable, country, state, city, location_text, images, tags_pt, tags_es, status, featured, created_at, category_id', { count: 'exact' })
    .eq('status', 'active');

  // Filtros geográficos e de categoria
  if (params.categoria) q = q.eq('category_id', params.categoria);
  // Subcategoria aceita múltipla seleção no filtro (lista separada por
  // vírgula na URL, ex.: ?subcategoria=sub-a,sub-b) — usa .in() em vez de
  // .eq() pra cobrir tanto o caso de 1 quanto o de várias raças escolhidas.
  if (params.subcategoria) q = q.in('subcategory_id', params.subcategoria.split(',').filter(Boolean));
  if (params.finalidade) q = q.eq('purpose', params.finalidade);
  if (params.seller_id) q = q.eq('user_id', params.seller_id);
  
  const pais = params.pais || geoContext.pais;
  if (pais && pais !== 'todos') q = q.ilike('country', pais);
  
  const estado = params.estado || geoContext.estado;
  if (estado) {
    const altState = BR_STATES[estado];
    if (altState) {
      q = q.in('state', [estado, altState]);
    } else {
      q = q.ilike('state', estado);
    }
  }
  
  const cidade = params.cidade || geoContext.cidade;
  if (cidade) q = q.ilike('city', cidade);

  // Filtros de valor e status
  if (params.preco_min !== undefined) q = q.gte('price', params.preco_min);
  if (params.preco_max !== undefined) q = q.lte('price', params.preco_max);
  // Preços só se comparam na mesma moeda (a tela diz qual e deixa trocar).
  if (comparaPreco(params)) q = q.eq('currency', moedaDeComparacao(params.moeda, pais));
  if (params.destaque === 'true') q = q.eq('featured', true);
  if (params.negociavel === 'true') q = q.eq('negotiable', true);
  
  // search_vector é gravado sem acentos e inclui cidade/estado (ver lib/anuncios/busca-texto.ts)
  if (params.busca) {
    q = q.textSearch('search_vector', ampla ? consultaAmpla(params.busca) : consultaDeBusca(params.busca), { config: 'portuguese' });
  }

  // Ordenação e Cursor Pagination
  const ordem = params.ordem;
  if (ordem === 'price_asc') {
    // BUG CORRIGIDO (varredura cruzada de cenários): sem nullsFirst
    // explícito, o Postgres usa o default de ORDER BY ASC (NULLS LAST) pra
    // 'Menor Preço' mas NULLS FIRST pra 'Maior Preço' — um anúncio com
    // price=null ('Sob consulta') aparecia como se fosse o MAIS CARO em
    // 'Maior Preço'. Fixando nullsFirst:false nos dois sentidos, "Sob
    // consulta" sempre fica no final, independente da direção.
    q = q.order('price', { ascending: true, nullsFirst: false });
    // Cursor para preços precisaria de lógica complexa (preço + id), fallback para id/created_at se possível
  } else if (ordem === 'price_desc') {
    q = q.order('price', { ascending: false, nullsFirst: false });
  } else if (ordem === 'recent') {
    q = q.order('created_at', { ascending: false });
  } else {
    q = q.order('featured', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
  }
  // Desempate: sem ele, anúncios com a mesma data podem se repetir ou sumir entre páginas.
  q = q.order('id');

  // Paginação - Se houver cursor e for uma busca simples por created_at
  if (params.cursor && ordem === 'recent') {
     // Apenas retorna anúncios criados antes do cursor (que será a data de criação do último item)
     q = q.lt('created_at', params.cursor);
     q = q.limit(PAGE_SIZE);
  } else {
     // Fallback para offset pagination
     const page = params.page || 1;
     const from = (page - 1) * PAGE_SIZE;
     q = q.range(from, from + PAGE_SIZE - 1);
  }

  const { data, count, error } = await q;

  if (error) {
    // BUG CORRIGIDO (varredura cruzada de cenários): a paginação por offset
    // (.range()) nunca checava se `from` ultrapassava o total de linhas
    // existentes. Quando isso acontece (ex.: navegar pra além da última
    // página real), o PostgREST responde com erro "Range Not Satisfiable"
    // (PGRST103) em vez de um array vazio — o catch acima então derrubava a
    // página inteira na tela de erro genérica, em vez do estado vazio
    // "Nenhum anúncio encontrado" que já existe e funciona bem pra busca
    // sem resultado. Reproduzido ao vivo navegando pra uma página além da
    // última com resultados.
    if (error.code === 'PGRST103') {
      // BUG CORRIGIDO (varredura completa de filtros pedida pelo usuário):
      // `count` desestruturado de uma resposta de ERRO do PostgREST vem
      // null/undefined — `count ?? 0` sempre virava 0, perdendo o total
      // REAL (ex.: 34 anúncios válidos nas páginas 1-2) e fazendo a página
      // renderizar "0 encontrados" + sugerir remover um filtro que na
      // verdade tem dezenas de resultados válidos, sem link nenhum pra
      // voltar. Refaz a MESMA busca (mesmos filtros, reconstruídos do zero
      // a partir de `params` pela própria recursão) forçando page=1 — que
      // nunca dispara PGRST103 (offset 0 nunca fica "além" do total, mesmo
      // com 0 linhas) — só pra extrair o `total` real; os `ads` dessa
      // página 1 são descartados de propósito (ver AdsBrowser.tsx) pra não
      // mostrar conteúdo da página 1 "disfarçado" de página 3 — a página
      // pedida continua vazia (honesto), mas agora com total correto e
      // navegação de volta funcionando via ListagemPagination.
      if ((params.page ?? 1) !== 1) {
        const { total: realTotal } = await getAdsListagem({ ...params, page: 1, cursor: undefined }, geoContext, raio, ampla);
        return { ads: [], total: realTotal, nextCursor: undefined };
      }
      return { ads: [], total: count ?? 0, nextCursor: undefined };
    }
    logError(error, { context: 'getAdsListagem', params, raioKm: raio?.km });
    throw new Error('Falha ao carregar anúncios.');
  }

  // Type Safety: Validação do payload retornado do BD
  const validatedAds = adsResponseSchema.parse(data || []);

  // Determinar o próximo cursor
  let nextCursor = undefined;
  if (validatedAds.length === PAGE_SIZE && ordem === 'recent') {
    nextCursor = validatedAds[validatedAds.length - 1].created_at;
  } else if (validatedAds.length === PAGE_SIZE) {
     nextCursor = String((params.page || 1) + 1); // Passa a próxima page disfarçada de cursor para fallback
  }

  return {
    ads: validatedAds as Ad[], // cast to compat with existing Ad interface
    total: count || 0,
    nextCursor,
  };
}

type ListagemAmpliavel = Awaited<ReturnType<typeof getAdsListagem>> & { geoFallback: GeoFallbackInfo | null; buscaAmpliada: boolean; buscaCorrigida?: string };

// BUG CORRIGIDO (achado ao vivo pelo usuário): cidade sem nenhum anúncio
// caía direto na tela vazia "Nenhum anúncio encontrado" — sem sugerir nada,
// mesmo já existindo anúncios no estado/país. getAdsListagem (acima) fica
// intocado (outras chamadas, como vendedor/[slug]/page.tsx, continuam
// funcionando exatamente como antes) — este wrapper tenta cidade→estado→
// país→tudo, em ordem, parando no primeiro nível que encontrar pelo menos 1
// anúncio, e informa em `geoFallback` se (e o quanto) a busca precisou
// ampliar, pra a página mostrar um aviso em vez de silenciosamente trocar
// os resultados. Local ESCOLHIDO pela pessoa só amplia quando está vazio; local
// detectado sozinho amplia também quando há poucos anúncios (MINIMO_PERTO).
export async function getAdsListagemComFallbackGeografico(entrada: AdsSearchParams, geoContext: ContextoGeo): Promise<ListagemAmpliavel> {
  // A moeda sai do país pedido, antes de a escada tirar o país da consulta.
  const params = comparaPreco(entrada) ? { ...entrada, moeda: moedaDeComparacao(entrada.moeda, entrada.pais || geoContext.pais) } : entrada;
  const cidade: string | undefined = params.cidade || geoContext.cidade!;
  const estado: string | undefined = params.estado || geoContext.estado!;
  const pais: string | undefined = params.pais || geoContext.pais!;
  // BUG CORRIGIDO (plano cascata+raio): quando a localização do visitante
  // tem coordenadas (GPS ou IP-geo — ver lib/hooks/useGeoLocation.ts/geoip.ts),
  // raio em KM substitui o match exato de cidade como critério padrão de
  // "Perto de você" — cidade é uma fronteira administrativa arbitrária,
  // alguém a poucos km fora do limite não deveria ficar de fora. Sem
  // coordenadas, cai na escada de texto (cidade→estado→país→tudo) de antes.
  const lat = params.lat ?? geoContext.lat ?? undefined;
  const lng = params.lng ?? geoContext.lng ?? undefined;
  const temCoordenadas = typeof lat === 'number' && typeof lng === 'number';

  // Escolher país/estado/cidade nos filtros limpa lat/lng, e escolher km grava `raio`:
  // com coordenadas e sem `raio`, ou sem local nenhum na URL, ninguém escolheu.
  const detectadoSozinho = !params.raio && (temCoordenadas || !(params.cidade || params.estado || params.pais));
  const minimo = detectadoSozinho ? MINIMO_PERTO : 1;

  type Tentativa = { nivel: GeoFallbackLevel; rotulo: string | null; pais?: string; estado?: string; cidade?: string; raioKm?: number };

  const tentativas: Tentativa[] = [];
  if (temCoordenadas && params.raio) {
    // BUG CORRIGIDO (achado ao vivo pelo usuário): raio escolhido
    // manualmente (botões em AdsSidebar.tsx) usa só esse valor — o
    // usuário já decidiu, não faz sentido a escada automática
    // 100km->300km por cima. Ainda cai pra estado/país/tudo se vier
    // vazio (rede de segurança, mesmo espírito do resto da escada).
    tentativas.push({ nivel: 'radius_close', rotulo: cidade || estado || null, raioKm: params.raio });
  } else if (temCoordenadas) {
    tentativas.push({ nivel: 'radius_close', rotulo: cidade || estado || null, raioKm: RADIUS_CLOSE_KM });
    tentativas.push({ nivel: 'radius_wide', rotulo: `até ${RADIUS_WIDE_KM}km`, raioKm: RADIUS_WIDE_KM });
  } else if (cidade) {
    tentativas.push({ nivel: 'city', rotulo: cidade, pais, estado, cidade });
  }
  if (estado) tentativas.push({ nivel: 'state', rotulo: estado, pais, estado });
  if (pais && pais !== 'todos') tentativas.push({ nivel: 'country', rotulo: pais, pais });
  tentativas.push({ nivel: 'all', rotulo: null });

  const nivelOriginal = tentativas[0].nivel;
  const rotuloOriginal = tentativas[0].rotulo;

  let resultado: Awaited<ReturnType<typeof getAdsListagem>> | null = null;
  let nivelEncontrado: GeoFallbackLevel = 'all';
  let rotuloEncontrado: string | null = null;

  const consultarNivel = async (tentativa: Tentativa): Promise<Awaited<ReturnType<typeof getAdsListagem>> | null> => {
    if (tentativa.nivel === 'radius_close' || tentativa.nivel === 'radius_wide') {
      try {
        return await getAdsListagem({ ...params, pais: undefined, estado: undefined, cidade: undefined }, {}, { lat: lat!, lng: lng!, km: tentativa.raioKm! });
      } catch {
        // Já registrado em getAdsListagem. Raio indisponível não derruba a página: vale o próximo nível.
        return null;
      }
    }
    return getAdsListagem(
      { ...params, pais: tentativa.pais, estado: tentativa.estado, cidade: tentativa.cidade },
      { pais: tentativa.pais, estado: tentativa.estado, cidade: tentativa.cidade }
    );
  };

  // O primeiro nível vai sozinho (é o caso comum, custa uma consulta só). Se
  // vier vazio, os demais vão JUNTOS e vale o primeiro com resultado, na mesma
  // ordem de antes. Em série, um visitante de cidade sem anúncios pagava uma
  // ida ao banco (~130 ms, outro continente) por degrau da escada.
  const primeiro = await consultarNivel(tentativas[0]);
  const respostas: PromiseSettledResult<Awaited<ReturnType<typeof consultarNivel>>>[] = [{ status: 'fulfilled', value: primeiro }];
  if (!(primeiro && primeiro.total >= minimo) && tentativas.length > 1) {
    // allSettled: a falha de um nível só importa se a escada chegar até ele.
    respostas.push(...await Promise.allSettled(tentativas.slice(1).map(consultarNivel)));
  }
  for (const [i, resposta] of respostas.entries()) {
    if (resposta.status === 'rejected') {
      if (resultado && resultado.total > 0) break; // já há o que mostrar
      throw resposta.reason;
    }
    const tentativa = tentativas[i];
    const res = resposta.value;
    if (!res) continue;
    // Ampliar sem ganhar nada só trocaria o que é perto pelo que é longe.
    if (!resultado || res.total > resultado.total) {
      resultado = res;
      nivelEncontrado = tentativa.nivel;
      rotuloEncontrado = tentativa.rotulo;
    }
    if (resultado.total >= minimo) break;
  }

  const geoFallback = (nivelOriginal !== 'all' && nivelEncontrado !== nivelOriginal && resultado && resultado.total > 0 && rotuloOriginal)
    ? { level: nivelEncontrado, fromLabel: rotuloOriginal, toLabel: rotuloEncontrado, ...(primeiro?.total ? { poucos: primeiro.total } : {}) }
    : null;

  if (resultado!.total === 0 && params.busca) {
    // Letra trocada ou faltando ("tratro"): busca a palavra certa, e a tela diz qual foi.
    const corrigida = corrigirBusca(params.busca);
    if (corrigida) {
      const r = await getAdsListagemComFallbackGeografico({ ...params, busca: corrigida }, geoContext);
      if (r.total > 0 && !r.buscaAmpliada) return { ...r, buscaCorrigida: corrigida };
    }
  }

  // Nada com todas as palavras, em lugar nenhum: mostra parecidos, e a tela avisa.
  if (resultado!.total === 0 && params.busca && consultaAmpla(params.busca)) {
    const parecidos = await getAdsListagem({ ...params, pais: undefined, estado: undefined, cidade: undefined }, {}, undefined, true);
    if (parecidos.total > 0) return { ...parecidos, geoFallback: null, buscaAmpliada: true };
  }

  return { ...resultado!, geoFallback, buscaAmpliada: false };
}
