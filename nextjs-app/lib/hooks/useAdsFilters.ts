import { useCallback, useEffect, useMemo, useRef, useTransition } from 'react';
import { clearGeoCookie } from './useGeoLocation';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useDebounce } from 'use-debounce';
import { moedaDeComparacao } from '@/lib/currency';
import { janelaNoHistorico } from '@/lib/telas/voltar-fecha';

export interface AdsFilters {
  busca: string;
  categoria: string;
  subcategoria: string;
  finalidade: string;
  pais: string;
  estado: string;
  cidade: string;
  // Coordenadas da busca por raio em KM — só viajam junto quando a
  // localização foi auto-detectada com coordenadas (ver lib/hooks/useAutoGeo.ts).
  // String (não number) pelo mesmo motivo de precoMin/precoMax: espelham
  // direto o valor cru da URLSearchParams. Escolher manualmente um
  // país/estado/cidade nos selects de AdsSidebar.tsx limpa os dois — ver
  // comentário lá.
  lat: string;
  lng: string;
  // Raio em KM escolhido manualmente pelo usuário (ver AdsSidebar.tsx) —
  // sobrescreve a escada automática 100km->300km com um valor só. Vazio =
  // usa a escada padrão (ver getAdsListagemComFallbackGeografico).
  raio: string;
  precoMin: string;
  precoMax: string;
  // Vazio = moeda do país filtrado (ver moedaDeComparacao em lib/currency.ts).
  moeda: string;
  ordem: string;
  destaque: boolean;
  negociavel: boolean;
  page: number;
}

export type InitialGeo = { pais: string | null; estado: string | null; cidade: string | null; lat?: number | null; lng?: number | null };

const coordStr = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? String(n) : '');

export function useAdsFilters(initialGeo?: InitialGeo) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const buscaRaw = searchParams.get('busca') || '';
  const [debouncedBusca] = useDebounce(buscaRaw, 350);

  const categoria = searchParams.get('categoria') || '';
  const subcategoria = searchParams.get('subcategoria') || '';
  const finalidade = searchParams.get('finalidade') || '';
  const pais = searchParams.get('pais') || initialGeo?.pais || '';
  const estado = searchParams.get('estado') || initialGeo?.estado || '';
  const cidade = searchParams.get('cidade') || initialGeo?.cidade || '';
  // initialGeo só chega quando a URL não tem localização nenhuma (região
  // automática vinda do cookie, ver lib/anuncios/listagem-utils.ts). As coordenadas
  // acompanham pais/estado/cidade pra que o próximo filtro aplicado (que
  // monta a URL a partir daqui) mantenha a mesma busca por raio que o
  // servidor já está mostrando.
  const lat = searchParams.get('lat') || coordStr(initialGeo?.lat);
  const lng = searchParams.get('lng') || coordStr(initialGeo?.lng);
  const raio = searchParams.get('raio') || '';
  const precoMin = searchParams.get('preco_min') || '';
  const precoMax = searchParams.get('preco_max') || '';
  const moeda = searchParams.get('moeda') || '';
  const ordem = searchParams.get('ordem') || 'featured';
  const destaque = searchParams.get('destaque') === 'true';
  const negociavel = searchParams.get('negociavel') === 'true';
  const page = Math.max(1, Math.floor(Number(searchParams.get('page'))) || 1);

  // Derivando filtros
  const filters = useMemo<AdsFilters>(() => ({
    busca: debouncedBusca,
    categoria,
    subcategoria,
    finalidade,
    pais,
    estado,
    cidade,
    lat,
    lng,
    raio,
    precoMin,
    precoMax,
    moeda,
    ordem,
    destaque,
    negociavel,
    page
  }), [debouncedBusca, categoria, subcategoria, finalidade, pais, estado, cidade, lat, lng, raio, precoMin, precoMax, moeda, ordem, destaque, negociavel, page]);

  const hasFilters = !!(categoria || subcategoria || finalidade || pais || estado || cidade || precoMin || precoMax || destaque || negociavel || debouncedBusca);

  // getPageUrl usava `filters` (derivado do useSearchParams() do React — uma snapshot do ÚLTIMO
  // RENDER) como base. Mudar dois filtros em sequência rápida — antes do router.push do primeiro
  // COMMITAR um re-render com searchParams atualizado — fazia a segunda chamada mesclar overrides
  // sobre uma snapshot desatualizada, descartando a primeira mudança em silêncio. Tentativa de ler
  // window.location.search fresco NÃO resolveu: o router.push dentro de startTransition não atualiza a
  // URL do navegador de forma síncrona, então mesmo lendo "ao vivo" a segunda chamada ainda via a URL
  // antiga. A solução real é uma ref mutável, atualizada SINCRONAMENTE a cada chamada — não depende de
  // re-render do React nem de quando o navegador de fato terminar de navegar.
  const latestFiltersRef = useRef<AdsFilters>(filters);
  useEffect(() => { latestFiltersRef.current = filters; }, [filters]);

  const montarUrl = useCallback((f: AdsFilters, p: number, overrides: Partial<AdsFilters> = {}) => {
    const params = new URLSearchParams();
    if (f.busca) params.set('busca', f.busca);
    if (f.categoria) params.set('categoria', f.categoria);
    if (f.subcategoria) params.set('subcategoria', f.subcategoria);
    if (f.finalidade) params.set('finalidade', f.finalidade);
    if (f.pais) params.set('pais', f.pais);
    if (f.estado) params.set('estado', f.estado);
    if (f.cidade) params.set('cidade', f.cidade);
    if (f.lat) params.set('lat', f.lat);
    if (f.lng) params.set('lng', f.lng);
    if (f.raio) params.set('raio', f.raio);
    if (f.precoMin) params.set('preco_min', f.precoMin);
    if (f.precoMax) params.set('preco_max', f.precoMax);
    if (f.moeda && (f.precoMin || f.precoMax || f.ordem.startsWith('price_'))) params.set('moeda', f.moeda);
    if (f.destaque) params.set('destaque', 'true');
    if (f.negociavel) params.set('negociavel', 'true');
    if (f.ordem && f.ordem !== 'featured') params.set('ordem', f.ordem);
    if (p > 1) params.set('page', p.toString());

    // Em /categoria/[slug] (e /es/categoria/[slug]), "Todas as Categorias" chamava setCategoria('')
    // que só limpava o QUERY PARAM `categoria` — mas a categoria dessa rota vem do SLUG na URL, não de
    // um query param, e resolveCategoryContext (app/(public)/categoria/[slug]/page.tsx) cai de volta
    // pro slug sempre que o override (`?categoria=`) vem vazio. Resultado: "Todas as Categorias" não
    // fazia nada, ficava preso na mesma categoria. Trocar para OUTRA categoria específica já funciona
    // (o override bate um id válido), só limpar pra vazio precisa sair da rota /categoria/[slug] de
    // vez — vai pra /listagem (preservando /es).
    //
    // ATENÇÃO: checa se `categoria` foi passado EXPLICITAMENTE vazio em
    // `overrides` (a intenção real de "limpar categoria" agora, nesta
    // chamada) — NUNCA o valor mesclado `f.categoria`. Em /categoria/[slug]
    // não existe `?categoria=` na URL (a categoria vem do slug), então
    // `f.categoria` já nasce vazio em QUALQUER chamada nessa rota — inclusive
    // o preenchimento automático de geolocalização (useAutoGeo.ts, que nem
    // toca em `categoria`) ou trocar só o preço/ordenação. Usar `f.categoria`
    // aqui redirecionava pra /listagem em toda interação da página de
    // categoria, não só ao limpar — regressão pior que o bug original.
    const isCategoriaSlugPage = pathname === '/categoria' || pathname.startsWith('/categoria/') || pathname === '/es/categoria' || pathname.startsWith('/es/categoria/');
    const explicitlyClearedCategoria = 'categoria' in overrides && !overrides.categoria;
    const basePath = (isCategoriaSlugPage && explicitlyClearedCategoria)
      ? (pathname.startsWith('/es/') ? '/es/listagem' : '/listagem')
      : pathname;

    return `${basePath}${params.toString() ? '?' + params.toString() : ''}`;
  }, [pathname]);

  // Links de Anterior/Próxima: nascem do endereço que está na tela. Lidos da ref, saíam com a ordem e
  // o preço de antes da última troca, porque ela só é atualizada depois do desenho.
  const getPageUrl = useCallback((p: number) => montarUrl({ ...filters, busca: buscaRaw }, p), [montarUrl, filters, buscaRaw]);

  // `replace`: usado só pela geolocalização automática (lib/hooks/useAutoGeo.ts).
  // Uma troca de URL que o visitante não pediu não deve criar entrada no
  // histórico — com push, "Voltar" a partir da listagem caía na mesma
  // listagem sem o filtro de região em vez de voltar pra página anterior.
  const applyFilters = useCallback((overrides: Partial<AdsFilters> = {}, opts?: { replace?: boolean }) => {
    startTransition(() => {
      const f = { ...latestFiltersRef.current, busca: buscaRaw, ...overrides, page: 1 };
      latestFiltersRef.current = f;
      const url = montarUrl(f, 1, overrides);
      // Com a gaveta de filtros aberta, a parada dela no histórico vira a do endereço novo.
      if (opts?.replace || janelaNoHistorico()) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    });
  }, [router, montarUrl, buscaRaw]);

  const clearFilters = useCallback(() => {
    // "Limpar" inclui a localização: sem apagar o cookie de região, o
    // servidor reaplicaria a região automática na URL limpa (ver
    // lib/anuncios/listagem-utils.ts → getGeoParams).
    clearGeoCookie();
    startTransition(() => {
      if (janelaNoHistorico()) router.replace(pathname, { scroll: false });
      else router.push(pathname, { scroll: false });
    });
  }, [pathname, router]);

  // Setters helpers
  const setBusca = useCallback((v: string) => applyFilters({ busca: v }), [applyFilters]);
  const setCategoria = useCallback((v: string) => applyFilters({ categoria: v, subcategoria: '', finalidade: '' }), [applyFilters]);
  const setSubcategoria = useCallback((v: string) => applyFilters({ subcategoria: v }), [applyFilters]);
  // Subcategoria (raça/tipo) aceita múltipla seleção no filtro — lista
  // separada por vírgula na URL (ex.: ?subcategoria=sub-a,sub-b). Diferente
  // do formulário de anúncio, onde continua sendo uma escolha só.
  const toggleSubcategoria = useCallback((id: string) => {
    const current = latestFiltersRef.current.subcategoria ? latestFiltersRef.current.subcategoria.split(',') : [];
    const next = current.includes(id) ? current.filter(v => v !== id) : [...current, id];
    applyFilters({ subcategoria: next.join(',') });
  }, [applyFilters]);
  const setFinalidade = useCallback((v: string) => applyFilters({ finalidade: v }), [applyFilters]);
  const setPais = useCallback((v: string) => applyFilters({ pais: v }), [applyFilters]);
  const setEstado = useCallback((v: string) => applyFilters({ estado: v }), [applyFilters]);
  const setCidade = useCallback((v: string) => applyFilters({ cidade: v }), [applyFilters]);
  const setRaio = useCallback((v: string) => applyFilters({ raio: v }), [applyFilters]);
  const setPrecoMin = useCallback((v: string) => applyFilters({ precoMin: v }), [applyFilters]);
  const setPrecoMax = useCallback((v: string) => applyFilters({ precoMax: v }), [applyFilters]);
  const setPrice = useCallback((min: string, max: string) => applyFilters({ precoMin: min, precoMax: max }), [applyFilters]);
  const setOrdem = useCallback((v: string) => applyFilters({ ordem: v }), [applyFilters]);
  const setDestaque = useCallback((v: boolean) => applyFilters({ destaque: v }), [applyFilters]);
  const setNegociavel = useCallback((v: boolean) => applyFilters({ negociavel: v }), [applyFilters]);
  const setPage = useCallback((p: number) => router.push(getPageUrl(p), { scroll: false }), [router, getPageUrl]);

  return {
    busca: buscaRaw, setBusca, debouncedBusca,
    categoria, setCategoria,
    subcategoria, setSubcategoria, toggleSubcategoria,
    finalidade, setFinalidade,
    pais, setPais,
    estado, setEstado,
    cidade, setCidade,
    lat, lng,
    raio, setRaio,
    precoMin, setPrecoMin,
    precoMax, setPrecoMax, setPrice,
    moeda: moedaDeComparacao(moeda, pais),
    ordem, setOrdem,
    destaque, setDestaque,
    negociavel, setNegociavel,
    page, setPage,
    filters,
    hasFilters,
    getPageUrl,
    applyFilters,
    clearFilters,
    handleSearch: setBusca,
    isPending
  };
}
