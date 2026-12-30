import { getSupabase } from '@/lib/dados/cliente'

// ─── BANNERS ────────────────────────────────────────────────────

// Mapa bidirecional UF <-> nome completo do estado — mesmo conteúdo de
// BR_STATES em lib/services/ads.service.ts (server-only, não pode ser
// importado por este arquivo client-safe) e da cópia local em
// app/(public)/anunciar/_components/StepLocation.tsx. Duplicado aqui de
// propósito, seguindo o mesmo padrão já usado nesses dois arquivos.
const BR_STATES: Record<string, string> = {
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
  // Membros plenos do Mercosul — usado pelo alvo 'mercosul' (banner regional,
  // sem target_location próprio, ver app/(admin)/admin/banners/page.tsx).
  const MERCOSUL_COUNTRIES = new Set(['brasil', 'argentina', 'uruguai', 'paraguai']);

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
      // BUG CRITICO CORRIGIDO (teste completo de monetizacao de banners,
      // 2026-09-01): a UI de cadastro so permite digitar a UF (2 letras, ex.
      // "SP") neste campo, mas userLoc.state (useGeoLocation/lib/local/geoip.ts)
      // vem como o NOME COMPLETO do estado (ex. "Sao Paulo") - a UF nunca
      // batia com o nome completo e nenhum banner de cidade jamais era
      // exibido a ninguem. Corrigido com o MESMO criterio ja usado pela
      // pagina de listagem (getAdsListagem em lib/services/ads.service.ts):
      // expande o valor salvo nos dois sentidos via BR_STATES (UF -> nome
      // completo e vice-versa) e aceita casar com qualquer uma das duas
      // formas. O lookup precisa ser feito ANTES de normalizar (chaves de
      // BR_STATES sao exatas, ex. "SP"/"Sao Paulo"), so normalizando o
      // resultado da busca.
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
