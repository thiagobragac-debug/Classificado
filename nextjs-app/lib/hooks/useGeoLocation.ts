/**
 * useGeoLocation — detecção em cascata idêntica ao ambiente 8080 original.
 * Provedor 1: GPS do dispositivo + Nominatim (mais preciso, pede permissão)
 * Provedor 2: API de IP (server-side, sem CORS, sem permissão)
 * Race strategy: tenta GPS primeiro, se demorar usa IP.
 */
'use client';

import { useState, useEffect } from 'react';
import { lerConsentimento } from '@/lib/seguranca/cookie-consent';

export interface GeoLoc {
  city:      string | null;
  state:     string | null;
  stateCode: string | null;
  country:   string | null;
  // Coordenadas opcionais — nem toda fonte tem (ver detectIp/detectGps
  // abaixo). Usadas pela busca por raio em KM (lib/hooks/useAutoGeo.ts repassa
  // pra lib/services/ads.service.ts via query params).
  lat?:      number | null;
  lng?:      number | null;
  _source?:  string;
}

// Cache agora é indexado por lang.
const CACHE_KEY = (lang: string) => `user_loc_v9_${lang}`;
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24h — validade do valor pra pintar a tela na hora

// O CACHE_TTL de 24h não era só "validade pra pintar rápido" — enquanto estivesse dentro desse prazo,
// detectLocation() nem tentava uma checagem nova por IP, então uma mudança real de cidade ficava
// invisível até o cache expirar de vez. Este segundo intervalo, bem mais curto, controla só a
// REVALIDAÇÃO em segundo plano (sessionStorage, por aba): o valor cacheado continua pintando a tela
// instantaneamente, mas uma checagem fresca por IP roda de qualquer forma no máximo 1x a cada 15min
// por aba — se a cidade real mudou, o valor exibido é atualizado sem precisar limpar nada manualmente.
const REVALIDATE_KEY = (lang: string) => `user_loc_v9_${lang}_revalidated_at`;
const REVALIDATE_INTERVAL = 15 * 60 * 1000; // 15min

// A chave real de cache virou versionada por idioma (user_loc_v9_pt/es), mas 3 outros pontos do app
// que limpam esse cache manualmente (ao usuário remover o filtro de país/localização) continuavam
// removendo a chave morta 'user_loc_v8' — o cache real nunca era apagado, reabrindo o bug de auto-geo
// reaplicar sozinho a localização após o usuário limpá-la. Centralizado aqui pra não divergir de novo
// na próxima mudança de versão. ─── Cookie user_geo_v1
// ───────────────────────────────────────────────── LENTIDÃO O servidor
// (lib/anuncios/listagem-utils.ts → getGeoParams) sempre soube ler este cookie pra já renderizar
// /listagem e /categoria filtradas pela região do visitante, mas NENHUM ponto do app o gravava (só
// lia/apagava). Sem ele, todo clique em "Anúncios" renderizava a lista sem região, o navegador
// detectava a região e navegava de novo — duas renderizações completas por clique, com a lista
// trocando debaixo do usuário. Agora a região detectada (IP/GPS) é espelhada aqui sempre que é
// (re)detectada, em qualquer página, e a primeira resposta do servidor já vem certa. Mesmo formato dos
// parâmetros de URL (pais/estado/cidade/lat/lng). É apagado junto do cache quando o usuário limpa a
// localização.
export const GEO_COOKIE = 'user_geo_v1';
const GEO_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 dias; regravado a cada detecção

/** Converte a localização detectada no formato usado pelos filtros/URL. */
export function geoToFilter(loc: GeoLoc) {
  const finite = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
  const lat = finite(loc.lat);
  const lng = finite(loc.lng);
  return {
    pais: loc.country || 'Brasil',
    estado: loc.state || '',
    cidade: loc.city || '',
    lat: lat !== null && lng !== null ? lat : null,
    lng: lat !== null && lng !== null ? lng : null,
  };
}

// A região só fica guardada no aparelho (cookie e localStorage) de quem aceitou todos os
// cookies. Sem isso, vale só para esta aba (sessionStorage).
const podeGuardar = () => lerConsentimento() === 'todos';

function lerCache(lang: string): GeoLoc | null {
  try {
    const { ts, loc } = JSON.parse((podeGuardar() ? localStorage : sessionStorage).getItem(CACHE_KEY(lang)) || 'null') ?? {};
    return loc && (loc.city || loc.state || loc.country) && Date.now() - ts < CACHE_TTL ? loc as GeoLoc : null;
  } catch { return null; }
}

/** Acompanha a escolha de cookies: aceitou, a região desta visita passa a ficar guardada; não aceitou, apaga a que houver. */
export function ajustarRegiaoAoConsentimento() {
  try {
    const guardar = podeGuardar();
    for (const lang of ['pt', 'es']) {
      const chave = CACHE_KEY(lang);
      const daVisita = sessionStorage.getItem(chave);
      if (!guardar) localStorage.removeItem(chave);
      else if (daVisita) { localStorage.setItem(chave, daVisita); sessionStorage.removeItem(chave); }
    }
    if (!guardar) apagarGeoCookie();
  } catch { /* ignore */ }
}

// Quando o usuário limpa a localização (clearGeoCookie/clearGeoCache), uma
// revalidação em segundo plano que termine logo depois não pode regravar o
// cookie por baixo dos panos — o próximo filtro clicado voltaria com a região
// que ele acabou de remover. Fica suprimido até a próxima carga completa da
// página ou até a região automática ser aplicada de novo de propósito
// (lib/hooks/useAutoGeo.ts, `force`), que é o mesmo momento em que ela voltava a
// valer antes de o cookie existir.
let geoCookieSuppressed = false;

export function writeGeoCookie(loc: GeoLoc, opts?: { force?: boolean }) {
  try {
    if (opts?.force) geoCookieSuppressed = false;
    if (geoCookieSuppressed || !podeGuardar()) return;
    if (!(loc.city || loc.state || loc.country)) return;
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const value = encodeURIComponent(JSON.stringify(geoToFilter(loc)));
    document.cookie = `${GEO_COOKIE}=${value}; path=/; max-age=${GEO_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch { /* ignore */ }
}

/** O visitante limpou a localização nesta página: não reaplicar sozinho. */
export const geoFoiLimpo = () => geoCookieSuppressed;

export function clearGeoCookie() {
  geoCookieSuppressed = true;
  apagarGeoCookie();
}

function apagarGeoCookie() {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${GEO_COOKIE}=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secure}`;
  } catch { /* ignore */ }
}

export function clearGeoCache() {
  clearGeoCookie();
  try {
    for (const guarda of [localStorage, sessionStorage]) {
      guarda.removeItem(CACHE_KEY('pt'));
      guarda.removeItem(CACHE_KEY('es'));
    }
    // Limpa junto o marcador de revalidação — sem isso, uma limpeza manual
    // logo após uma revalidação recente ficaria presa esperando os 15min
    // do REVALIDATE_INTERVAL antes de checar a localização de novo.
    sessionStorage.removeItem(REVALIDATE_KEY('pt'));
    sessionStorage.removeItem(REVALIDATE_KEY('es'));
  } catch { /* ignore */ }
}

export const normalizeStr = (s: string | null | undefined): string =>
  s ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() : '';

const withTimeout = <T>(promise: Promise<T>, ms: number) => 
  Promise.race([
    promise,
    new Promise<null>(res => setTimeout(() => res(null), ms))
  ]);

async function detectGps(lang: string = 'pt'): Promise<GeoLoc | null> {
  try {
    const coords = await withTimeout<{lat: number, lon: number} | null>(
      new Promise((res, rej) => {
        if (!navigator.geolocation) return rej(new Error('no geo'));
        navigator.geolocation.getCurrentPosition(
          pos => res({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
          err => rej(err),
          { timeout: 5000, maximumAge: 3600000 }
        );
      }),
      6000
    );

    if (!coords) return null;

    const geo: { address?: { city?: string; town?: string; village?: string; state?: string; country?: string } } | null = await withTimeout(
      fetch(`https://nominatim.openstreetmap.org/reverse?lat=${coords.lat}&lon=${coords.lon}&format=json&accept-language=${lang}`)
        .then(r => r.ok ? r.json() : null),
      5000
    );

    if (geo && geo.address) {
      return {
        city: geo.address.city || geo.address.town || geo.address.village || null,
        state: geo.address.state || null,
        stateCode: null, // fallback matching vai ser por nome no AdsBrowser
        country: geo.address.country || null,
        // Coords já estava disponível aqui (é o próprio GPS!) mas era descartado depois de montar a
        // URL do Nominatim — sem isso, a busca por raio em KM não tinha como funcionar nem quando o
        // usuário concede a localização precisa do navegador.
        lat: coords.lat,
        lng: coords.lon,
        _source: 'gps+nominatim'
      };
    }
  } catch { /* ignore */ }
  return null;
}

async function detectIp(lang: string = 'pt'): Promise<GeoLoc | null> {
  try {
    const res = await fetch(`/api/geoip?lang=${lang}`, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data: GeoLoc = await res.json();
      if (data && (data.city || data.state || data.country)) {
        data._source = 'api/geoip';
        return data;
      }
    }
  } catch { /* ignore */ }
  return null;
}

// LENTIDÃO A Home monta 4 componentes que usam useGeoLocation ao mesmo tempo; na primeira visita (sem
// cache) cada um disparava a sua própria detecção — 4 chamadas simultâneas a /api/geoip (cada uma
// passa pelo proxy + provedor de IP), 4 pedidos de GPS e até 4 consultas ao Nominatim, tudo pra mesma
// resposta. Chamadas concorrentes com os mesmos argumentos agora compartilham uma única detecção em
// andamento.
const inFlight = new Map<string, Promise<GeoLoc | null>>();

export function detectLocation(lang: string = 'pt', force: boolean = false): Promise<GeoLoc | null> {
  const key = `${lang}|${force ? 1 : 0}`;
  const running = inFlight.get(key);
  if (running) return running;
  const p = detectLocationUncached(lang, force).finally(() => { inFlight.delete(key); });
  inFlight.set(key, p);
  return p;
}

async function detectLocationUncached(lang: string, force: boolean): Promise<GeoLoc | null> {
  // 1. Região já guardada — pulada quando force=true (revalidação em
  // segundo plano da useGeoLocation abaixo, que precisa de uma checagem
  // de verdade por IP, não do valor já cacheado).
  if (!force) {
    const guardada = lerCache(lang);
    if (guardada) return guardada;
  }
  try {
    // Clean old caches
    ['user_loc_v8', 'user_loc_v7', 'user_loc_v6', 'user_loc_v5', 'user_loc_v4'].forEach(k => {
      try { localStorage.removeItem(k); } catch { /* ignore */ }
    });
  } catch { /* ignore */ }

  const save = (loc: GeoLoc): GeoLoc => {
    try { (podeGuardar() ? localStorage : sessionStorage).setItem(CACHE_KEY(lang), JSON.stringify({ ts: Date.now(), loc })); } catch { /* ignore */ }
    writeGeoCookie(loc);
    return loc;
  };

  // 2. Estratégia PARALELA com hierarquia de qualidade
  // O GPS tenta detectar (precisão de metros), mas pede permissão do browser
  // O IP é fallback imediato se o usuário negar o GPS ou se demorar mais de 2s
  try {
    const ipPromise = detectIp(lang).catch(() => null);
    const gpsPromise = detectGps(lang).catch(() => null);

    const winner = await Promise.race([
      gpsPromise,
      new Promise<GeoLoc | null>(res => setTimeout(async () => res(await ipPromise), 2000))
    ]);

    if (winner && (winner.city || winner.state || winner.country)) {
      return save(winner);
    }

    // Se a corrida do setTimeout ganhou mas o IP era nulo, tenta aguardar o GPS
    const lateGps = await gpsPromise;
    if (lateGps && (lateGps.city || lateGps.state || lateGps.country)) return save(lateGps);

    // Se GPS também falhou/foi negado, tenta aguardar o IP
    const lateIp = await ipPromise;
    if (lateIp && (lateIp.city || lateIp.state || lateIp.country)) return save(lateIp);

  } catch { /* ignore */ }

  return null;
}

/**
 * Hook que detecta a localização do usuário.
 * Retorna { geo, loading }.
 */
export function useGeoLocation(lang: string = 'pt') {
  const [geo, setGeo] = useState<GeoLoc | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let paintedFromCache = false;

    // Tenta cache instantâneo (só pra pintar a tela sem esperar rede).
    const guardada = lerCache(lang);
    if (guardada) {
      setGeo(guardada);
      setLoading(false);
      paintedFromCache = true;
      // Visitante que já tinha a região em cache antes deste cookie
      // existir (ou cujo cookie expirou): repõe a partir do cache.
      if (!document.cookie.includes(`${GEO_COOKIE}=`)) writeGeoCookie(guardada);
    }

    // Antes, ter cache "fresco" (< 24h) bloqueava qualquer checagem nova por IP. Agora a revalidação
    // em segundo plano roda de qualquer forma, no máximo 1x a cada REVALIDATE_INTERVAL por aba
    // (sessionStorage) — se a cidade real mudou, atualiza sozinho sem precisar limpar cache
    // manualmente.
    let shouldRevalidate = true;
    try {
      const lastCheck = sessionStorage.getItem(REVALIDATE_KEY(lang));
      if (lastCheck && Date.now() - Number(lastCheck) < REVALIDATE_INTERVAL) {
        shouldRevalidate = false;
      }
    } catch { /* ignore */ }

    if (paintedFromCache && !shouldRevalidate) {
      return;
    }

    try { sessionStorage.setItem(REVALIDATE_KEY(lang), String(Date.now())); } catch { /* ignore */ }

    detectLocation(lang, /* force */ paintedFromCache).then(loc => {
      if (cancelled) return;
      if (loc) {
        setGeo(loc);
      } else if (!paintedFromCache) {
        setGeo(null);
      }
      // Se a revalidação forçada falhar (loc null) mas já tínhamos pintado
      // do cache, mantém o valor cacheado na tela em vez de zerar pra
      // "sem localização" por causa de uma falha pontual de rede.
      setLoading(false);
    });

    return () => { cancelled = true; };
  }, [lang]);

  return { geo, loading };
}
