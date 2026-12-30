import { useState, useEffect, useRef, useCallback } from 'react';
import { useGeoLocation, normalizeStr, clearGeoCache, geoFoiLimpo, geoToFilter, writeGeoCookie, type GeoLoc } from './useGeoLocation';

const TRANSLATIONS = {
  pt: {
    nearYou: (place: string) => `Perto de você — ${place}`,
    yourState: (place: string) => `Seu estado — ${place}`,
    yourCountry: (place: string) => `Seu país — ${place}`,
  },
  es: {
    nearYou: (place: string) => `Cerca de ti — ${place}`,
    yourState: (place: string) => `Tu provincia — ${place}`,
    yourCountry: (place: string) => `Tu país — ${place}`,
  }
};

// BUG CORRIGIDO (plano cascata+raio): não sobrevive a NaN/undefined
// silenciosamente — vira '' (ausência), nunca "0" (Golfo da Guiné).
function coordToParam(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? String(n) : '';
}

type FiltrosGeo = { pais?: string; estado?: string; cidade?: string; lat?: string; lng?: string; raio?: string };
type GeoInicial = { pais?: string | null; estado?: string | null; cidade?: string | null; lat?: number | null; lng?: number | null };

export function useAutoGeo(
  pais: string, setPais: (v: string) => void,
  estado: string, setEstado: (v: string) => void,
  cidade: string, setCidade: (v: string) => void,
  applyFilters: (overrides: FiltrosGeo, opts?: { replace?: boolean }) => void,
  initialGeo: GeoInicial | null | undefined,
  searchParams: URLSearchParams,
  disabled?: boolean,
  lang?: string
) {
  const T = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt;
  // BUG CORRIGIDO (propagação de idioma na geolocalização): lang não era repassado pro hook.
  const { geo, loading: geoLoading } = useGeoLocation(lang);
  const geoAppliedRef = useRef(false);
  // Guarda exatamente o que o auto-geo aplicou, pra distinguir de uma
  // mudança manual do usuário (ver efeito de sincronização abaixo).
  const autoAppliedRef = useRef<{ pais: string; estado: string; cidade: string } | null>(null);
  // BUG CORRIGIDO (revalidação do zero da auditoria de i18n): doGeoFill e
  // advanceGeoLevel setam autoAppliedRef.current com os valores NOVOS de
  // forma síncrona, mas a atualização real de pais/estado/cidade (props,
  // vindos de useSearchParams() via applyFilters -> router.push) é
  // assíncrona. Na janela entre as duas coisas, o efeito de sincronização
  // abaixo via pais/estado/cidade (ainda com os valores ANTIGOS) diferindo
  // de autoAppliedRef.current (já com os valores NOVOS) e concluía —
  // errado — que o usuário tinha mudado algo manualmente, apagando
  // geoLabel/autoAppliedRef ANTES da URL sequer terminar de atualizar. Como
  // geoAppliedRef.current já ficava true, o efeito principal nunca rodava
  // de novo pra re-setar o rótulo — o texto traduzido "Perto de você — X"/
  // "Cerca de ti — X" nunca chegava a aparecer de verdade, mesmo com o
  // filtro aplicado corretamente. Esta ref marca "acabei de aplicar, ainda
  // esperando a URL confirmar" — enquanto pendente, o efeito de
  // sincronização só CONFIRMA (limpa a pendência) quando os props baterem
  // com o que foi aplicado, sem nunca tratar o descompasso transitório como
  // mudança manual.
  const autoApplyPendingRef = useRef(false);
  // BUG CORRIGIDO (revisão do processo de filtro cascata, 2026-08-27): ao
  // limpar todo o filtro de localização (seja pelo último passo da cascata
  // "Remover filtro de <país>", seja por "Limpar Todos"), a URL fica sem
  // pais/estado/cidade — mas `geo` (detectado via IP/GPS em useGeoLocation,
  // guardado em memória desde o mount) continua preenchido, e o efeito
  // abaixo interpretava a ausência de filtro manual como "usuário ainda não
  // escolheu localização" e reaplicava a mesma geo automaticamente. Este
  // ref marca que o usuário limpou intencionalmente, suprimindo a
  // reaplicação pro resto do ciclo de vida deste componente.
  const suppressedRef = useRef(false);
  // O que veio do cookie (initialGeo) no momento em que foi pintado — usado
  // só pra conferir, quando a detecção do navegador terminar, se o cookie
  // estava desatualizado (ver efeito "região do cookie desatualizada").
  const initialSnapshotRef = useRef<{ pais: string; estado: string; cidade: string } | null>(null);

  const [geoLabel, setGeoLabel] = useState<string | null>(null);
  const [geoLevel, setGeoLevel] = useState<'radius'|'city'|'state'|'country'|null>(null);
  const [geoReady, setGeoReady] = useState(false);

  // BUG CORRIGIDO (varredura completa de filtros pedida pelo usuário): um
  // link compartilhado só com lat/lng/raio (ex.: alguém manda "olha esse
  // raio de busca perto de X", sem país/estado/cidade explícitos na URL)
  // não contava como localização manual — assim que `geo` (auto-detectada
  // via IP/GPS de quem ABRE o link) resolvia, doGeoFill() sobrescrevia
  // silenciosamente lat/lng/raio do link pela localização de quem clicou,
  // sem o visitante perceber que a busca já tinha mudado de lugar.
  const hasSpecificManualLoc = !!(searchParams.get('pais') || searchParams.get('estado') || searchParams.get('cidade') || searchParams.get('lat') || searchParams.get('lng') || searchParams.get('raio'));

  // Aplica a região detectada no navegador (IP/GPS) como filtro automático:
  // ajusta o chip, espelha no cookie (pra a próxima renderização do servidor
  // já vir filtrada) e troca a URL uma única vez, sem criar histórico.
  const applyDetectedGeo = useCallback((detected: GeoLoc) => {
    const f = geoToFilter(detected);
    const newPais = f.pais;
    const newEstado = f.estado;
    const newCidade = f.cidade;
    // BUG CORRIGIDO (plano cascata+raio): geo.lat/lng (GPS ou IP-geo, ver
    // lib/hooks/useGeoLocation.ts/geoip.ts) nunca eram repassados pro filtro —
    // sem eles, a busca por raio em KM (lib/services/ads.service.ts) não
    // tem como saber onde o visitante está, mesmo quando a fonte de
    // localização tinha coordenada disponível.
    const newLat = coordToParam(f.lat);
    const newLng = coordToParam(f.lng);
    const temCoordenadas = !!newLat && !!newLng;

    autoAppliedRef.current = { pais: newPais, estado: newEstado, cidade: newCidade };
    autoApplyPendingRef.current = true;

    if (temCoordenadas && newCidade) {
      setGeoLabel(T.nearYou(newCidade));
      setGeoLevel('radius');
    } else if (newCidade) {
      setGeoLabel(T.nearYou(newCidade));
      setGeoLevel('city');
    } else if (newEstado) {
      setGeoLabel(T.yourState(newEstado));
      setGeoLevel('state');
    } else {
      setGeoLabel(T.yourCountry(newPais));
      setGeoLevel('country');
    }

    // `force`: reaplicar a região de propósito reativa o cookie mesmo que o
    // usuário o tenha limpado antes nesta sessão (ver writeGeoCookie).
    writeGeoCookie(detected, { force: true });

    // LENTIDÃO CORRIGIDA (medido ao vivo em produção, 2026-12-24): aqui
    // havia setPais()/setEstado()/setCidade() antes deste applyFilters().
    // Cada um desses setters JÁ É um applyFilters → router.push (ver
    // lib/hooks/useAdsFilters.ts), então todo clique em "Anúncios" gerava 5 renders
    // completos da listagem no servidor (1 inicial + ?pais → +estado →
    // +cidade → +lat/lng), 4 deles jogados fora, e 4 entradas a mais no
    // histórico (era preciso apertar Voltar 5 vezes). Agora é uma troca só,
    // com replace (região automática não deve criar entrada no histórico).
    applyFilters({ pais: newPais, estado: newEstado, cidade: newCidade, lat: newLat, lng: newLng }, { replace: true });
    setGeoReady(true);
  }, [applyFilters, T]);

  useEffect(() => {
    // Ex: página de um vendedor específico — a listagem já é escopada por
    // esse vendedor, geolocalização automática do visitante não deveria se
    // aplicar (ver comentário em AdsBrowser.tsx).
    if (disabled) {
      setGeoReady(true);
      return;
    }
    // geoFoiLimpo(): o "Limpar" da barra lateral não passa por este hook, e a
    // região voltava sozinha ("trator" > Limpar > só 5 anúncios da cidade).
    if (suppressedRef.current || (geoFoiLimpo() && !initialGeo)) {
      setGeoReady(true);
      return;
    }
    if (hasSpecificManualLoc) {
      setGeoReady(true);
      return;
    }
    if (!geoLoading && !geo && !initialGeo) {
      setGeoReady(true);
      return;
    }
    // initialGeo só chega quando o SERVIDOR aplicou a região do cookie nesta
    // renderização (URL sem localização nenhuma). Por isso este ramo vem antes
    // do "já apliquei" abaixo: ao apertar Voltar pra uma listagem sem
    // parâmetros, a etiqueta "Perto de você" tinha sido limpa pelo efeito de
    // sincronização (a URL muda um instante antes de initialGeo voltar) e
    // precisa ser reposta — a lista já está filtrada pela região de novo.
    if (initialGeo && (initialGeo.cidade || initialGeo.estado || initialGeo.pais)) {
      geoAppliedRef.current = true;
      if (autoAppliedRef.current) { setGeoReady(true); return; }
      autoAppliedRef.current = { pais: initialGeo.pais || '', estado: initialGeo.estado || '', cidade: initialGeo.cidade || '' };
      initialSnapshotRef.current = { ...autoAppliedRef.current };
      // Com coordenadas no cookie o servidor já buscou por raio (mesma regra
      // do applyDetectedGeo abaixo) — o nível tem que refletir isso pra o
      // "x" do chip subir direto pra estado, como no fluxo sem cookie.
      const cookieTemCoordenadas = typeof initialGeo.lat === 'number' && typeof initialGeo.lng === 'number';
      if (initialGeo.cidade) {
        setGeoLabel(T.nearYou(initialGeo.cidade));
        setGeoLevel(cookieTemCoordenadas ? 'radius' : 'city');
      } else if (initialGeo.estado) {
        setGeoLabel(T.yourState(initialGeo.estado));
        setGeoLevel('state');
      } else if (initialGeo.pais) {
        setGeoLabel(T.yourCountry(initialGeo.pais));
        setGeoLevel('country');
      }
      setGeoReady(true);
      return;
    }

    if (geoAppliedRef.current) return;
    if (!geo) return;

    // Região detectada no navegador, sem cookie ainda (primeira visita) e
    // sem localização manual na URL.
    geoAppliedRef.current = true;
    applyDetectedGeo(geo);

  }, [geo, geoLoading, hasSpecificManualLoc, initialGeo, applyDetectedGeo, disabled, T]);

  // Região do cookie desatualizada (viajou, trocou de rede, trocou de idioma
  // e os nomes mudaram): o servidor pintou a lista com o cookie, mas a
  // detecção do navegador terminou com outra região. Corrige UMA vez, e só
  // enquanto o que está aplicado ainda é exatamente o que veio do cookie —
  // se o usuário já mexeu no chip ou nos filtros de localização, a escolha
  // dele vale.
  useEffect(() => {
    if (disabled || suppressedRef.current || hasSpecificManualLoc) return;
    if (geoLoading || !geo) return;
    const snap = initialSnapshotRef.current;
    const auto = autoAppliedRef.current;
    if (!snap || !auto) return;
    if (auto.pais !== snap.pais || auto.estado !== snap.estado || auto.cidade !== snap.cidade) return;
    const fresh = geoToFilter(geo);
    const igual = normalizeStr(fresh.pais) === normalizeStr(snap.pais)
      && normalizeStr(fresh.estado) === normalizeStr(snap.estado)
      && normalizeStr(fresh.cidade) === normalizeStr(snap.cidade);
    if (igual) return;
    initialSnapshotRef.current = null;
    applyDetectedGeo(geo);
  }, [geo, geoLoading, hasSpecificManualLoc, disabled, applyDetectedGeo]);

  // BUG CORRIGIDO (reteste do site, 2026-08-25): o chip "Perto de você — X"
  // ficava preso no valor autodetectado mesmo depois do usuário trocar
  // manualmente país/estado/cidade nos selects do filtro de Localização —
  // a URL e os resultados ficavam certos, só o chip visível é que mentia.
  // Sempre que pais/estado/cidade atuais não baterem mais com o que o
  // auto-geo de fato aplicou, o rótulo deixa de ser válido — limpamos aqui
  // pra getActiveFilters() (ActiveFiltersList.tsx) cair no branch de
  // localização MANUAL (que já existe e mostra o valor certo).
  useEffect(() => {
    if (!geoLabel || !autoAppliedRef.current) return;
    const auto = autoAppliedRef.current;
    const matches = pais === auto.pais && estado === auto.estado && cidade === auto.cidade;
    if (autoApplyPendingRef.current) {
      // Ainda esperando a navegação assíncrona (applyFilters/router.push)
      // atualizar pais/estado/cidade pra bater com o que acabamos de
      // aplicar — não é uma mudança manual do usuário, só a URL ainda não
      // alcançou o estado. Só confirma (encerra a pendência) quando bater;
      // enquanto não bate, não trata como mudança manual nem limpa nada.
      if (matches) autoApplyPendingRef.current = false;
      return;
    }
    if (!matches) {
      setGeoLabel(null);
      setGeoLevel(null);
      autoAppliedRef.current = null;
    }
  }, [pais, estado, cidade, geoLabel]);

  // Ao digitar um termo, a região que entrou sozinha sai da URL. Uma região
  // escolhida pelo visitante não tem geoLabel e continua valendo.
  const buscando = !!searchParams.get('busca');
  useEffect(() => {
    if (!buscando || !geoLabel || !autoAppliedRef.current || autoApplyPendingRef.current) return;
    autoAppliedRef.current = null;
    setGeoLabel(null);
    setGeoLevel(null);
    if (hasSpecificManualLoc) {
      applyFilters({ pais: '', estado: '', cidade: '', lat: '', lng: '', raio: '' }, { replace: true });
    }
  }, [buscando, geoLabel, hasSpecificManualLoc, applyFilters]);

  const advanceGeoLevel = useCallback(() => {
    if (geoLevel === 'radius') {
      // BUG CORRIGIDO (plano cascata+raio): raio colapsa direto pra estado
      // num clique só (não dois) — diferente do nível 'city' (texto), que
      // some com CADA nível decrescente virando uma etapa própria, o "raio"
      // já representa 2 tentativas internas (100km/300km, ver
      // getAdsListagemComFallbackGeografico); pedir 2 cliques pra sair dele
      // pareceria quebrado pro usuário.
      setGeoLevel('state');
      setGeoLabel(estado ? T.yourState(estado) : null);
      autoAppliedRef.current = { pais, estado, cidade: '' };
      autoApplyPendingRef.current = true;
      applyFilters({ cidade: '', lat: '', lng: '', raio: '' });
    }
    else if (geoLevel === 'city') {
      setGeoLevel('state');
      setGeoLabel(estado ? T.yourState(estado) : null);
      // Mantém a ref em sincronia com o novo nível — senão o efeito de
      // sincronização acima ia achar que isto também foi uma mudança
      // "manual" e apagar o rótulo "Seu estado — X" que acabamos de setar.
      autoAppliedRef.current = { pais, estado, cidade: '' };
      autoApplyPendingRef.current = true;
      applyFilters({ cidade: '' });
    }
    else if (geoLevel === 'state') {
      setGeoLevel('country');
      setGeoLabel(pais ? T.yourCountry(pais) : null);
      autoAppliedRef.current = { pais, estado: '', cidade: '' };
      autoApplyPendingRef.current = true;
      applyFilters({ estado: '', cidade: '', lat: '', lng: '', raio: '' });
    }
    else if (geoLevel === 'country') {
      setGeoLevel(null); setGeoLabel(null);
      autoAppliedRef.current = null;
      suppressedRef.current = true;
      // Delete the geo cookies so the server won't re-inject geo from cookie on next request.
      // Mesmo padrão do cookie 'tc_lang' (proxy.ts: sameSite: 'lax') — Secure só
      // quando https, senão o atributo impediria a escrita em dev local (http).
      try {
        const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `user_geo_v1=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${secure}`;
        clearGeoCache();
      } catch { /* ignore */ }
      applyFilters({ pais: '', estado: '', cidade: '', lat: '', lng: '', raio: '' });
    }
  }, [geoLevel, pais, estado, applyFilters, T]);

  const suppressAutoGeo = useCallback(() => { suppressedRef.current = true; }, []);

  return { geoLabel, advanceGeoLevel, geoReady, suppressAutoGeo };
}
