// Mensagens da cascata automática de localização (ver
// getAdsListagemComFallbackGeografico em lib/services/ads.service.ts).
// Isomorfo (sem next/headers, sem Node-only APIs) — importável tanto do
// lado servidor (ads.service.ts) quanto de componentes cliente, se algum
// dia precisar montar a mesma mensagem fora do server.

export type GeoFallbackLevel = 'radius_close' | 'radius_wide' | 'city' | 'state' | 'country' | 'all';

// Escada de raio em KM — só usada quando a localização do visitante tem
// coordenadas (GPS ou IP-geo, ambos passam a carregar lat/lng — ver
// lib/hooks/useGeoLocation.ts / lib/local/geoip.ts). Substitui o match exato de cidade
// como critério padrão de "Perto de você"; sem coordenadas, cai na escada
// de texto (cidade→estado→país→tudo) como antes.
export const RADIUS_CLOSE_KM = 100;
export const RADIUS_WIDE_KM = 300;

// Localização detectada sozinha (a pessoa não escolheu cidade): com menos anúncios
// que isto por perto, a busca amplia. "Equinos" abria com 2 de 110.
export const MINIMO_PERTO = 12;

export interface GeoFallbackInfo {
  level: GeoFallbackLevel;
  fromLabel: string;
  toLabel: string | null;
  /** Quantos havia no local de origem, quando a busca ampliou por haver poucos. */
  poucos?: number;
}

type Lang = 'pt' | 'es';

const MESSAGES: Record<Lang, {
  toPlace: (inicio: string, to: string) => string;
  toAll: (inicio: string) => string;
  nenhum: (from: string) => string;
  poucos: (from: string, n: number) => string;
}> = {
  pt: {
    toPlace: (inicio, to) => `${inicio} — exibindo resultados de ${to}`,
    toAll: (inicio) => `${inicio} — exibindo todos os anúncios`,
    nenhum: (from) => `Nenhum anúncio em ${from}`,
    poucos: (from, n) => `Só ${n} ${n === 1 ? 'anúncio' : 'anúncios'} perto de ${from}`,
  },
  es: {
    toPlace: (inicio, to) => `${inicio} — mostrando resultados de ${to}`,
    toAll: (inicio) => `${inicio} — mostrando todos los anuncios`,
    nenhum: (from) => `Ningún anuncio en ${from}`,
    poucos: (from, n) => `Solo ${n} ${n === 1 ? 'anuncio' : 'anuncios'} cerca de ${from}`,
  },
};

// BUG CORRIGIDO (varredura completa de filtros pedida pelo usuário): busca
// por raio sem cidade (só estado, ex.: link/coordenada sem endereço) usa o
// nome do ESTADO como rótulo de origem (ver getAdsListagemComFallbackGeografico
// em ads.service.ts, `cidade || estado`) — quando o fallback também aterrissa
// nesse mesmo estado, a frase ficava "Nenhum anúncio em Pará — exibindo
// resultados de Pará" (mesma palavra nos dois lados, sem sentido pro
// usuário). Nesse caso específico, usa a mensagem neutra (sem repetir nome
// nenhum) em vez da que nomeia origem e destino.
export function buildGeoFallbackMessage(info: GeoFallbackInfo, lang: Lang = 'pt'): string {
  const T = MESSAGES[lang] || MESSAGES.pt;
  const inicio = info.poucos ? T.poucos(info.fromLabel, info.poucos) : T.nenhum(info.fromLabel);
  if (info.level === 'all' || !info.toLabel || info.fromLabel === info.toLabel) return T.toAll(inicio);
  return T.toPlace(inicio, info.toLabel);
}
