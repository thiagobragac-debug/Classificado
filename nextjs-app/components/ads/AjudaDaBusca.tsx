'use client';

import { useAdsFilter } from './AdsFilterContext';
import { nomesParecidos, valorNaBusca } from '@/lib/anuncios/ajuda-busca';
import { corrigirBusca } from '@/lib/anuncios/busca-texto';
import { formatPrecoAnuncio } from '@/lib/currency';

const TEXTOS = {
  pt: { quisDizer: 'Você procura por', ate: (v: string) => `Ver anúncios até ${v}` },
  es: { quisDizer: '¿Buscas', ate: (v: string) => `Ver anuncios hasta ${v}` },
} as const;

const SEM_FILTROS = { categoria: '', subcategoria: '', finalidade: '', pais: '', estado: '', cidade: '', lat: '', lng: '', raio: '', precoMin: '', precoMax: '', destaque: false, negociavel: false };

/** Atalhos para quem buscou e não achou: palavra ou categoria parecida e, se digitou um valor, o filtro de preço. */
export default function AjudaDaBusca() {
  const { busca, lang: idioma, categories, subcategories, applyFilters, hasFilters, moeda } = useAdsFilter();
  const lang = idioma === 'es' ? 'es' : 'pt';
  const T = TEXTOS[lang];
  if (!busca.trim() || !hasFilters) return null;

  const nome = (i: { name_pt: string; name_es?: string | null }) => (lang === 'es' && i.name_es) || i.name_pt;
  const preco = valorNaBusca(busca);
  const certa = preco ? null : corrigirBusca(busca);
  const opcoes = preco ? [] : [
    ...(certa ? [{ id: 'certa', texto: certa, ir: () => applyFilters({ ...SEM_FILTROS, busca: certa }) }] : []),
    ...nomesParecidos(busca, subcategories, nome).map(s => ({ id: s.id, texto: nome(s), ir: () => applyFilters({ busca: '', subcategoria: s.id }) })),
    ...nomesParecidos(busca, categories, nome).map(c => ({ id: c.id, texto: nome(c), ir: () => applyFilters({ ...SEM_FILTROS, busca: '', categoria: c.id }) })),
  ].slice(0, 4);
  if (!preco && opcoes.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)', justifyContent: 'center', alignItems: 'center', marginBottom: 'var(--sp-6)' }}>
      {preco && (
        <button type="button" className="btn btn--primary" onClick={() => applyFilters({ busca: '', precoMin: '', precoMax: preco.valor, moeda: preco.moeda || moeda })}>
          {T.ate(formatPrecoAnuncio(Number(preco.valor), preco.moeda || moeda, lang))}
        </button>
      )}
      {opcoes.length > 0 && <span style={{ color: 'var(--clr-text-muted)', fontSize: 'var(--fs-sm)' }}>{T.quisDizer}</span>}
      {opcoes.map(o => <button key={o.id} type="button" className="btn btn--outline" onClick={o.ir}>{o.texto}</button>)}
      {opcoes.length > 0 && <span style={{ color: 'var(--clr-text-muted)', fontSize: 'var(--fs-sm)' }}>?</span>}
    </div>
  );
}
