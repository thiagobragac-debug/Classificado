import { prenderTab } from '@/lib/telas/prender-tab';
import { useVoltarFecha } from '@/lib/telas/voltar-fecha';
import { useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CampoValor } from '@/components/CampoValor';
import { useDebouncedCallback } from 'use-debounce';
import { AdBanner } from '@/components/AdBanner';
import { COUNTRY_FLAGS } from './AdCard';
import { useAdsFilter } from './AdsFilterContext';
import { getCurrencySymbol } from '@/lib/currency';
import { clearGeoCache } from '@/lib/hooks/useGeoLocation';
import { getPurposeOptions, getSubcategoryLabels } from '@/lib/anuncios/purposeOptions';
import { RADIUS_CLOSE_KM, RADIUS_WIDE_KM, buildGeoFallbackMessage } from '@/lib/local/geo-cascade';

const TRANSLATIONS = {
  pt: {
    filters: 'Filtros', clear: 'Limpar', search: 'Buscar anúncios...',
    category: 'Categoria', allCats: 'Todas as Categorias',
    purpose: 'Finalidade', allPurposes: 'Todas as Finalidades',
    clearSelection: 'Limpar seleção',
    location: 'Localização', allCountries: 'Todos os Países',
    allStates: 'Todos os Estados', allCities: 'Todas as Cidades',
    radiusLabel: 'Raio de busca', radiusAria: 'Raio de busca em quilômetros',
    priceRange: 'Faixa de Preço', min: 'Mínimo', max: 'Máximo', upTo: 'Até',
    offerType: 'Tipo de Oferta', onlyFeatured: 'Apenas Destaques',
    negotiable: 'Negociável', closeFilters: 'Fechar filtros',
    searchPlaceholder: 'Buscar raça, marca...', priceShortcutsAria: 'Atalhos de preço',
    verResultados: (n: number) => n === 1 ? 'Ver 1 anúncio' : `Ver ${n.toLocaleString('pt-BR')} anúncios`,
    precoInvertido: 'O mínimo está maior que o máximo. Corrija para filtrar.'
  },
  es: {
    filters: 'Filtros', clear: 'Limpiar', search: 'Buscar anuncios...',
    category: 'Categoría', allCats: 'Todas las Categorías',
    purpose: 'Finalidad', allPurposes: 'Todas las Finalidades',
    clearSelection: 'Limpiar selección',
    location: 'Ubicación', allCountries: 'Todos los Países',
    allStates: 'Todos los Estados', allCities: 'Todas las Ciudades',
    radiusLabel: 'Radio de búsqueda', radiusAria: 'Radio de búsqueda en kilómetros',
    priceRange: 'Rango de Precio', min: 'Mínimo', max: 'Máximo', upTo: 'Hasta',
    offerType: 'Tipo de Oferta', onlyFeatured: 'Solo Destacados',
    negotiable: 'Negociable', closeFilters: 'Cerrar filtros',
    searchPlaceholder: 'Buscar raza, marca...', priceShortcutsAria: 'Atajos de precio',
    verResultados: (n: number) => n === 1 ? 'Ver 1 anuncio' : `Ver ${n.toLocaleString('es-AR')} anuncios`,
    precoInvertido: 'El mínimo es mayor que el máximo. Corrígelo para filtrar.'
  }
};

function FilterGroup({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="filter-group">
      <button className="filter-group-title" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span>{title}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      {open && <div className="filter-options">{children}</div>}
    </div>
  );
}

const precoInvertido = (min: string, max: string) => !!min && !!max && Number(min) > Number(max);

export default function AdsSidebar() {
  const {
    total, lang, categories, subcategories, subcategoryCounts, countries, states, cities,
    hasFilters, clearFilters, applyFilters, handleSearch,
    busca, categoria, subcategoria, toggleSubcategoria, finalidade,
    pais, estado, cidade,
    lat, lng, raio, setRaio,
    precoMin, precoMax, moeda,
    destaque, negociavel,
    geoFallback,
  } = useAdsFilter();

  const pathname = usePathname();
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  const purposeOptions = getPurposeOptions(categoria);
  const subcategoryLabels = getSubcategoryLabels(categoria);
  const selectedSubcategorias = subcategoria ? subcategoria.split(',') : [];

  // BUG CORRIGIDO (varredura cruzada de cenários): o campo de busca chamava
  // handleSearch (-> applyFilters -> router.push) a CADA tecla digitada, sem
  // nenhum debounce real — o hook importa useDebounce só pra derivar
  // `debouncedBusca` (usado internamente pra decidir hasFilters), nunca pra
  // decidir QUANDO navegar. Resultado: cada caractere disparava uma
  // navegação/query completa contra o Supabase (confirmado ao vivo:
  // digitar 5 letras gerou 5 requisições distintas, todas completando).
  // Estado local dá feedback visual instantâneo; a navegação de verdade só
  // dispara 350ms depois de parar de digitar.
  const [buscaInput, setBuscaInput] = useState(busca);
  useEffect(() => { setBuscaInput(busca); }, [busca]);
  const debouncedSearch = useDebouncedCallback((v: string) => handleSearch(v), 350);

  // Mesmo BUG CORRIGIDO acima, só que na faixa de preço: os inputs chamavam
  // setPrecoMin/setPrecoMax (que já disparam applyFilters/router.push) a
  // cada dígito. Mesma solução: estado local pro feedback instantâneo,
  // navegação de verdade só 500ms depois de parar de digitar.
  const [precoMinInput, setPrecoMinInput] = useState(precoMin);
  const [precoMaxInput, setPrecoMaxInput] = useState(precoMax);
  useEffect(() => { setPrecoMinInput(precoMin); }, [precoMin]);
  useEffect(() => { setPrecoMaxInput(precoMax); }, [precoMax]);
  const debouncedPriceApply = useDebouncedCallback((min: string, max: string) => { if (!precoInvertido(min, max)) applyFilters({ precoMin: min, precoMax: max }); }, 500);

  // Mobile FAB state
  const [mobileOpen, setMobileOpen] = useState(false);
  // No celular o botão gruda sob o cabeçalho: some ao rolar para baixo (sobra tela
  // para os cartões) e volta ao rolar para cima ou no topo.
  const [escondido, setEscondido] = useState(false);
  useEffect(() => {
    let anterior = window.scrollY;
    const aoRolar = () => {
      const y = window.scrollY;
      if (Math.abs(y - anterior) < 12) return;
      setEscondido(y > anterior && y > 200);
      anterior = y;
    };
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => window.removeEventListener('scroll', aoRolar);
  }, []);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  // O voltar do celular fecha os filtros. Cada filtro escolhido muda o endereço: a parada é refeita.
  useVoltarFecha(mobileOpen, closeMobile, false, useSearchParams().toString());
  const gavetaRef = useRef<HTMLDivElement>(null);
  const fecharRef = useRef<HTMLButtonElement>(null);
  const abrirRef = useRef<HTMLButtonElement>(null);
  // Quem usa teclado entra na gaveta ao abrir e volta ao botão ao fechar.
  useEffect(() => {
    if (!mobileOpen) return;
    const abrir = abrirRef.current;
    fecharRef.current?.focus();
    return () => abrir?.focus();
  }, [mobileOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMobile();
      prenderTab(e, gavetaRef.current);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, closeMobile]);

  // Prevent body scroll when drawer is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  const filterContent = (
    <>
      <div className="filter-header">
        <h2 className="filter-title">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          {t.filters}
        </h2>
        {hasFilters && <button className="filter-clear" onClick={clearFilters} id="clear-filters-btn">{t.clear}</button>}
      </div>

      <div className="filter-group" style={{ paddingBottom: '1.5rem' }}>
        <div className="location-group" style={{ display: 'flex', alignItems: 'center', paddingLeft: 'var(--sp-3)' }}>
          <span className="search-icon" style={{ color: 'var(--clr-text-muted)', display: 'flex', alignItems: 'center' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          </span>
          <input type="search" className="filter-select-clean" placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder}
            value={buscaInput} onChange={e => { setBuscaInput(e.target.value); debouncedSearch(e.target.value); }} />
        </div>
      </div>

      {/* BUG CORRIGIDO (usuário pediu ao vivo, print da listagem): escolher
          uma categoria deixava a lista inteira de categorias aberta, o
          usuário precisava rolar pra descobrir a seção de subcategoria (que
          já abre sozinha logo abaixo, ver key={`sub-${categoria}`}). key
          muda a cada categoria escolhida — remonta o grupo já fechado
          (defaultOpen segue a mesma regra: só fica aberto quando nada foi
          escolhido ainda, "Todas as Categorias"). */}
      <FilterGroup key={`cat-group-${categoria}`} title={t.category} defaultOpen={categoria === ''}>
        <label className="filter-option category-option">
          <input type="radio" name="category" value="" checked={categoria === ''} onChange={() => { applyFilters({ categoria: '', subcategoria: '', finalidade: '' }); }} />
          <span className="cat-icon-wrap" style={{ color: 'var(--clr-text-muted)', fontSize: '14px' }}>🗂️</span>
          <span>{t.allCats}</span>
        </label>
        {/* BUG CORRIGIDO (auditoria de SEO, 2026-09-08): cada opção de
            categoria era só um <input type="radio"> com onChange — sem
            nenhum <a href> por trás, um crawler que não simula clique não
            descobre essas URLs sozinho (diferente de /categoria/[slug], que
            já é linkado no rodapé e no sitemap, mas cobre só categoria
            isolada). Envolve com um <Link> real (display:contents não afeta
            o layout do label/input por dentro) — clique continua 100% via
            JS (preventDefault + mesma lógica de sempre), mas agora existe um
            href de verdade pro Google seguir. */}
        {categories.map(cat => (
          <Link
            key={cat.id}
            href={`${pathname}?categoria=${cat.id}`}
            onClick={(e) => { e.preventDefault(); applyFilters({ categoria: cat.id, subcategoria: '', finalidade: '' }); }}
            style={{ display: 'contents' }}
          >
            <label className="filter-option category-option">
              <input type="radio" name="category" value={cat.id} checked={categoria === cat.id} onChange={() => { applyFilters({ categoria: cat.id, subcategoria: '', finalidade: '' }); }} />
              {/* BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): cat.icon é
                  um emoji de texto (admin limita a 2 caracteres) — nunca precisou
                  de dangerouslySetInnerHTML. Um admin comprometido gravando HTML
                  arbitrário nesse campo afetaria todo visitante da listagem. */}
              <span className="cat-icon-wrap" style={{ color: cat.color || 'var(--clr-text-muted)' }}>{cat.icon || '🗂️'}</span>
              <span>{lang === 'es' ? cat.name_es : cat.name_pt}</span>
            </label>
          </Link>
        ))}
      </FilterGroup>

      {categoria && subcategories.length > 0 && (
        // key={categoria}: remonta o grupo (e reseta o acordeão pra aberto)
        // sempre que a categoria muda — sem isso, o grupo aparecia fechado
        // e o usuário precisava notar e clicar pra descobrir que existia.
        <FilterGroup key={`sub-${categoria}`} title={lang === 'es' ? subcategoryLabels.label_es : subcategoryLabels.label_pt} defaultOpen={true}>
          {selectedSubcategorias.length > 0 && (
            <button type="button" className="filter-clear" style={{ marginBottom: '8px' }} onClick={() => { applyFilters({ subcategoria: '' }); }}>
              {t.clearSelection}
            </button>
          )}
          {subcategories.map(sub => (
            <label key={sub.id} className="filter-option category-option">
              <input type="checkbox" name="subcategory" value={sub.id} checked={selectedSubcategorias.includes(sub.id)} onChange={() => toggleSubcategoria(sub.id)} />
              <span>{lang === 'es' && sub.name_es ? sub.name_es : sub.name_pt} ({subcategoryCounts[sub.id] || 0})</span>
            </label>
          ))}
        </FilterGroup>
      )}

      {categoria && purposeOptions.length > 0 && (
        <FilterGroup key={`purpose-${categoria}`} title={t.purpose} defaultOpen={true}>
          <label className="filter-option category-option">
            <input type="radio" name="purpose" value="" checked={finalidade === ''} onChange={() => { applyFilters({ finalidade: '' }); }} />
            <span>{t.allPurposes}</span>
          </label>
          {purposeOptions.map(p => (
            <label key={p.value} className="filter-option category-option">
              <input type="radio" name="purpose" value={p.value} checked={finalidade === p.value} onChange={() => { applyFilters({ finalidade: p.value }); }} />
              <span>{lang === 'es' ? p.label_es : p.label_pt}</span>
            </label>
          ))}
        </FilterGroup>
      )}

      {/* BUG CORRIGIDO (varredura completa de filtros pedida pelo usuário):
          "Localização" começava sempre fechada (defaultOpen padrão = false
          em FilterGroup) — a mensagem de fallback geográfico adicionada
          logo abaixo (buildGeoFallbackMessage) ficava tecnicamente presente
          no DOM, mas invisível até o usuário clicar pra abrir a seção, o
          que ia direto contra o motivo de existir: avisar que a busca
          ampliou sozinha. Auto-abre quando há geoFallback pra a explicação
          aparecer sem esforço extra do usuário. */}
      <FilterGroup key={`loc-group-${geoFallback?.level || 'none'}`} title={t.location} defaultOpen={!!geoFallback}>
        <div className="location-group">
          <div className="location-select-wrapper">
            <select className="filter-select-clean" aria-label={t.allCountries}
              value={pais} onChange={e => { 
                const val = e.target.value;
                // Sem setPais/setEstado/setCidade aqui: cada setter já é um
                // router.push; o applyFilters abaixo leva tudo de uma vez
                // (antes eram 4 navegações por troca de país).
                if (val) {
                  // BUG CORRIGIDO (plano cascata+raio): escolher manualmente
                  // desliga o modo raio — lat/lng/raio só fazem sentido junto da
                  // localização auto-detectada que os originou.
                  applyFilters({ pais: val, estado: '', cidade: '', lat: '', lng: '', raio: '' });
                } else {
                  // User chose "Todos os Países" — delete cookies so server doesn't re-inject geo
                  try {
                    document.cookie = 'user_geo_v1=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
                    clearGeoCache();
                  } catch { /* ignore */ }
                  applyFilters({ pais: '', estado: '', cidade: '', lat: '', lng: '', raio: '' });
                }
              }}>
              <option value="">{t.allCountries}</option>
              {countries.map(c => <option key={c} value={c}>{COUNTRY_FLAGS[c] || '🌎'} {c}</option>)}
            </select>
          </div>
          <div className="location-divider"></div>
          <div className="location-select-wrapper">
            <select className="filter-select-clean" aria-label={t.allStates} disabled={!pais}
              value={estado} onChange={e => { applyFilters({ estado: e.target.value, cidade: '', lat: '', lng: '', raio: '' }); }}>
              <option value="">{t.allStates}</option>
              {states.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="location-divider"></div>
          <div className="location-select-wrapper">
            <select className="filter-select-clean" aria-label={t.allCities} disabled={!estado}
              value={cidade} onChange={e => { applyFilters({ cidade: e.target.value, lat: '', lng: '', raio: '' }); }}>
              <option value="">{t.allCities}</option>
              {cities.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        {/* GAP CORRIGIDO (achado ao vivo pelo usuário, plano cascata+raio):
            a busca por raio em KM já funcionava por baixo dos panos (ver
            lib/services/ads.service.ts), mas sem controle nenhum pro
            usuário ajustar — só aparece quando há coordenada (lat/lng),
            ou seja, só faz sentido junto do modo "Perto de você"
            auto-detectado; escolher um país/estado/cidade manualmente
            já limpa lat/lng (ver onChange dos selects acima) e some com
            este bloco junto, sem ficar um controle "morto" na tela. */}
        {lat && lng && (
          <div className="radius-shortcuts" role="group" aria-label={t.radiusAria} style={{ marginTop: '12px' }}>
            <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: 'var(--clr-text-muted, #6b7280)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{t.radiusLabel}</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {['50', '100', '200', '300'].map(km => {
                // BUG CORRIGIDO (usuário achou ao vivo, print da listagem):
                // sem escolha explícita, este botão sempre destacava 100km
                // (degrau inicial da escada) mesmo quando a busca de
                // verdade já tinha superado QUALQUER raio (caiu pra
                // estado/país/tudo — ver geoFallback, calculado em
                // getAdsListagemComFallbackGeografico) — dava a entender
                // que os resultados ainda estavam restritos a 100km de
                // Belo Horizonte, quando na prática vinham do Brasil
                // inteiro. Agora usa o nível que REALMENTE funcionou:
                // radius_wide destaca 300km, estado/país/tudo não destaca
                // nenhum (raio deixou de valer).
                const nivelAlcancado = geoFallback?.level;
                const raioQueFuncionou = nivelAlcancado === 'radius_wide' ? String(RADIUS_WIDE_KM)
                  : (!nivelAlcancado || nivelAlcancado === 'radius_close') ? String(RADIUS_CLOSE_KM)
                  : null; // 'state' | 'country' | 'all' | 'city' — raio não é mais o que está valendo
                const isActive = raio ? raio === km : km === raioQueFuncionou;
                return (
                  <button
                    key={km}
                    type="button"
                    className="price-shortcut"
                    aria-pressed={isActive}
                    onClick={() => setRaio(km)}
                    style={isActive ? { background: 'var(--clr-primary)', color: '#fff', borderColor: 'var(--clr-primary)' } : undefined}
                  >
                    {km} km
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {/* BUG CORRIGIDO (achado na varredura completa de filtros pedida pelo
            usuário): o aviso de fallback geográfico só aparecia aqui na
            sidebar quando havia lat/lng (fallback por raio) — o caminho MAIS
            COMUM de fallback (cidade→estado→país escolhidos manualmente
            pelos próprios selects acima, sem nenhuma coordenada) deixava a
            sidebar muda, mesmo o topo/banner central avisando. Movido pra
            fora do bloco `lat && lng`, então aparece em QUALQUER fallback
            (com ou sem coordenada), não só o de raio. */}
        {geoFallback && geoFallback.level !== 'radius_close' && geoFallback.level !== 'radius_wide' && (
          <p style={{ fontSize: '0.78rem', color: 'var(--clr-text-muted)', marginTop: '12px', lineHeight: 1.4 }}>
            {buildGeoFallbackMessage(geoFallback, lang as 'pt' | 'es')}
          </p>
        )}
      </FilterGroup>

      {/* O filtro compara só anúncios nesta moeda; dá para trocar acima da lista. */}
      <FilterGroup title={`${t.priceRange} (${getCurrencySymbol(moeda)})`}>
        <div className="price-input-group">
          <CampoValor className="price-input-clean" placeholder={t.min} aria-label={t.min} centavosFixos={false}
            value={precoMinInput} onValueChange={v => { setPrecoMinInput(v); debouncedPriceApply(v, precoMaxInput); }} />
          <div className="price-divider"></div>
          <CampoValor className="price-input-clean" placeholder={t.max} aria-label={t.max} centavosFixos={false}
            value={precoMaxInput} onValueChange={v => { setPrecoMaxInput(v); debouncedPriceApply(precoMinInput, v); }} />
        </div>
        {precoInvertido(precoMinInput, precoMaxInput) && <p role="alert" style={{ margin: '0 0 .6rem', color: '#b91c1c', fontSize: '.85rem' }}>{t.precoInvertido}</p>}
        <div className="price-shortcuts" role="group" aria-label={t.priceShortcutsAria}>
          <button className="price-shortcut" onClick={() => { applyFilters({ precoMin: '', precoMax: '5000' }); }}>{t.upTo} 5 mil</button>
          <button className="price-shortcut" onClick={() => { applyFilters({ precoMin: '5000', precoMax: '20000' }); }}>5 a 20 mil</button>
          <button className="price-shortcut" onClick={() => { applyFilters({ precoMin: '20000', precoMax: '100000' }); }}>20 a 100 mil</button>
          <button className="price-shortcut" onClick={() => { applyFilters({ precoMin: '100000', precoMax: '' }); }}>+ de 100 mil</button>
        </div>
      </FilterGroup>

      <FilterGroup title={t.offerType}>
        <label className="filter-option" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input type="checkbox" checked={destaque} onChange={e => { applyFilters({ destaque: e.target.checked }); }} />
          <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--clr-accent-pale)" stroke="var(--clr-accent)" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          {t.onlyFeatured}
        </label>
        <label className="filter-option" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input type="checkbox" checked={negociavel} onChange={e => { applyFilters({ negociavel: e.target.checked }); }} />
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--clr-primary-mid)" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
          {t.negotiable}
        </label>
      </FilterGroup>

      {/* GAP CORRIGIDO (auditoria de usabilidade): o botão "Aplicar Filtros"
          era um placebo — todo setter acima (radios, checkboxes, selects)
          já chama applyFilters()/router.push() internamente assim que o
          usuário interage, e os campos de texto/preço têm seu próprio
          debounce (ver buscaInput/precoMinInput acima). Clicar no botão
          nunca fazia nada que o comportamento já não tivesse feito sozinho;
          removido para não sugerir uma etapa manual que não existe. */}

      {/* Ad Banner dinâmico da Sidebar */}
      <AdBanner position="listagem_sidebar" />
    </>
  );

  return (
    <>
      {/* Desktop sidebar — always visible */}
      <div className="ads-sidebar-desktop">
        {filterContent}
      </div>

      {/* Botão que abre os filtros no celular */}
      <button
        ref={abrirRef}
        className={`ads-sidebar-fab${escondido ? ' ads-sidebar-fab--escondido' : ''}`}
        aria-label={t.filters}
        aria-expanded={mobileOpen}
        aria-controls="ads-sidebar-drawer"
        onClick={() => setMobileOpen(prev => !prev)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
        {t.filters}
        {hasFilters && <span className="ads-sidebar-fab-badge" aria-hidden="true" />}
      </button>

      {/* Mobile overlay — closes drawer when clicked outside */}
      {mobileOpen && (
        <div
          className="ads-sidebar-overlay"
          aria-hidden="true"
          onClick={closeMobile}
        />
      )}

      {/* Mobile drawer */}
      <div
        ref={gavetaRef}
        id="ads-sidebar-drawer"
        className={`ads-sidebar-drawer${mobileOpen ? ' ads-sidebar-drawer--open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={t.filters}
      >
        <div className="ads-sidebar-drawer-header">
          <span className="ads-sidebar-drawer-title">{t.filters}</span>
          <button
            ref={fecharRef}
            className="ads-sidebar-drawer-close"
            aria-label={t.closeFilters}
            onClick={closeMobile}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div className="ads-sidebar-drawer-body">
          {filterContent}
        </div>
        <div className="ads-sidebar-drawer-footer">
          <button type="button" className="btn btn--primary" onClick={closeMobile}>{t.verResultados(total)}</button>
        </div>
      </div>
    </>
  );
}
