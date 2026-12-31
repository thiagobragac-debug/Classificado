import { getSupabase } from '@/lib/dados/cliente'
import { BR_STATES } from '@/lib/local/estados'

// ─── BANNERS ────────────────────────────────────────────────────

// Fisher-Yates — usado pra alternar impressão entre banners concorrentes
// (mesma posição + mesmo alvo geográfico) em vez de sempre exibir o mesmo.
function shuffleBanners<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

interface Banner {
  id: string;
  image_url: string;
  link_url: string | null;
  name: string;
  target_type: string | null;
  target_location: string | null;
}

export async function getBanners(position: string, userLoc: { city?: string | null; state?: string | null; country?: string | null } | null = null) {
  const { data } = await getSupabase()
    .from('banners')
    .select('id, image_url, link_url, name, target_type, target_location')
    .eq('position', position)
    .eq('status', 'active')
    .limit(20);
  const allBanners: Banner[] = data || [];
  if (!userLoc) return shuffleBanners(allBanners);
  const norm = (s?: string | null) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const locCity = norm(userLoc.city);
  const locState = norm(userLoc.state);
  const locCountry = norm(userLoc.country);
  // Países do Mercosul em que o site atua — usado pelo alvo 'mercosul' (banner regional,
  // sem target_location próprio, ver app/(admin)/admin/banners/page.tsx).
  const MERCOSUL_COUNTRIES = new Set(['brasil', 'argentina', 'uruguai', 'paraguai', 'bolivia']);

  const cityB: Banner[] = [], stateB: Banner[] = [], countryB: Banner[] = [], mercosulB: Banner[] = [], globalB: Banner[] = [];
  for (const b of allBanners) {
    const type = b.target_type || 'global';
    const loc = norm(b.target_location);
    if (type === 'city') {
      // Separador '|' (não '-'): nomes reais de município têm hífen (ex.:
      // Embu-Guaçu/SP), o que quebrava tanto a UI de cadastro quanto este
      // parsing quando ambos usavam '-'.
      const rawParts = (b.target_location || '').split('|');
      const targetCity = norm(rawParts[0] || '');
      // A UI de cadastro so permite digitar a UF (2 letras, ex. "SP") neste campo, mas userLoc.state
      // (useGeoLocation/lib/local/geoip.ts) vem como o NOME COMPLETO do estado (ex. "Sao Paulo") - a
      // UF nunca batia com o nome completo e nenhum banner de cidade jamais era exibido a ninguem.
      // Corrigido com o MESMO criterio ja usado pela pagina de listagem (getAdsListagem em
      // lib/services/ads.service.ts): expande o valor salvo nos dois sentidos via BR_STATES (UF ->
      // nome completo e vice-versa) e aceita casar com qualquer uma das duas formas. O lookup precisa
      // ser feito ANTES de normalizar (chaves de BR_STATES sao exatas, ex. "SP"/"Sao Paulo"), so
      // normalizando o resultado da busca.
      const rawTargetState = (rawParts[1] || '').trim();
      const targetStateAlt = BR_STATES[rawTargetState] || BR_STATES[rawTargetState.toUpperCase()] || '';
      const targetState = norm(rawTargetState);
      const targetStateAltNorm = norm(targetStateAlt);
      const stateMatches = targetState === locState || (!!targetStateAltNorm && targetStateAltNorm === locState);
      if (targetCity === locCity && stateMatches) cityB.push(b);
    }
    else if (type === 'state' && loc === locState) stateB.push(b);
    else if (type === 'country' && loc === locCountry) countryB.push(b);
    else if (type === 'mercosul' && MERCOSUL_COUNTRIES.has(locCountry)) mercosulB.push(b);
    else if (type === 'global') globalB.push(b);
  }
  const winner = cityB.length ? cityB : stateB.length ? stateB : countryB.length ? countryB : mercosulB.length ? mercosulB : globalB;
  return shuffleBanners(winner);
}
