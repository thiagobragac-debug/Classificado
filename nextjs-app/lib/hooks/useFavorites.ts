'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { rpcToggleFav, getSession, getMyFavoriteIds } from '../supabase';
import { showToast } from '../toast';
import { useLang } from '../idioma/lang-context';
import { localizedPath } from '../idioma/locale';

const FAV_KEY = 'tc_favorites';
// Marcados sem login: sobem para a conta no primeiro acesso logado.
const FAV_KEY_VISITANTE = 'tc_favorites_visitante';

const FAV_TOAST = {
  pt: 'Adicionado aos favoritos! Acesse seu painel para não perder esta oferta.',
  es: '¡Añadido a favoritos! Accede a tu panel para no perder esta oferta.',
} as const;

const FAV_TOAST_GUEST = {
  pt: 'Salvo só neste aparelho. Entre na sua conta para guardar de vez.',
  es: 'Guardado solo en este dispositivo. Entra en tu cuenta para conservarlo.',
} as const;

const ENTRAR = { pt: 'Entrar', es: 'Ingresar' } as const;

const FAV_SYNC_ERROR = {
  pt: 'Não foi possível atualizar seus favoritos agora. Tente de novo.',
  es: 'No fue posible actualizar tus favoritos ahora. Intenta de nuevo.',
} as const;

type Mapa = Record<string, boolean>;
const VAZIO: Mapa = {};

// Estado único da página: cards, laterais e painel veem o mesmo coração. Antes
// cada componente lia só o navegador; em outro aparelho o coração vinha apagado
// e "marcar" na verdade desmarcava na conta.
let mapa: Mapa = VAZIO;
let donoCarregado: string | null | undefined;
let carregando: Promise<void> | null = null;
const ouvintes = new Set<() => void>();
const emAndamento = new Set<string>();

function lerLista(chave: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(chave) || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch { return []; }
}

function gravar(chave: string, ids: string[]) {
  try { localStorage.setItem(chave, JSON.stringify(ids)); } catch { /* sem armazenamento */ }
}

function publicar(novo: Mapa) {
  mapa = novo;
  gravar(FAV_KEY, Object.keys(novo));
  ouvintes.forEach(f => f());
}

const deLista = (ids: string[]): Mapa => Object.fromEntries(ids.map(id => [id, true]));

/** O painel remove direto na conta: mantém os corações da página em dia. */
export function definirFavorito(adId: string, marcado: boolean) {
  const novo = { ...mapa };
  if (marcado) novo[adId] = true; else delete novo[adId];
  publicar(novo);
}

async function carregar() {
  const session = await getSession();
  const dono: string | null = session?.user.id ?? null;
  if (dono === donoCarregado) return;
  if (!dono) {
    donoCarregado = null;
    // Quem já tinha favoritos sem conta, antes desta separação, não os perde.
    if (localStorage.getItem(FAV_KEY_VISITANTE) === null) gravar(FAV_KEY_VISITANTE, lerLista(FAV_KEY));
    publicar(deLista(lerLista(FAV_KEY_VISITANTE)));
    return;
  }
  const ids = new Set(await getMyFavoriteIds());
  // A função do banco alterna: só chama para o que ainda não está na conta.
  const pendentes: string[] = [];
  // Todos juntos: um por vez fazia a pessoa esperar a cada coração marcado antes de entrar.
  await Promise.all(lerLista(FAV_KEY_VISITANTE).filter(id => !ids.has(id)).map(async id => {
    try { if (await rpcToggleFav(id)) ids.add(id); } catch { pendentes.push(id); }
  }));
  gravar(FAV_KEY_VISITANTE, pendentes);
  donoCarregado = dono;
  publicar(deLista([...ids]));
}

/** Leva para a conta o que foi marcado antes de entrar. Quem lista os favoritos espera por isto. */
export function garantirCarga() {
  carregando ??= carregar()
    .catch(err => console.warn('[favoritos] não foi possível carregar da conta:', err?.message))
    .finally(() => { carregando = null; });
  return carregando;
}

const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

export function useFavorites() {
  const { lang } = useLang();
  const favs = useSyncExternalStore(assinar, () => mapa, () => VAZIO);

  useEffect(() => {
    // Enquanto a conta não responde, pinta o último estado conhecido.
    if (donoCarregado === undefined && mapa === VAZIO) {
      const ids = lerLista(FAV_KEY);
      if (ids.length > 0) { mapa = deLista(ids); ouvintes.forEach(f => f()); }
    }
    void garantirCarga();
  }, []);

  const toggleFav = useCallback(async (adId: string) => {
    // Clique duplo alternaria duas vezes na conta.
    if (emAndamento.has(adId)) return;
    emAndamento.add(adId);
    const antes = !!mapa[adId];
    try {
      const session = await getSession();
      if (!session) {
        definirFavorito(adId, !antes);
        const visitante = lerLista(FAV_KEY_VISITANTE).filter(id => id !== adId);
        gravar(FAV_KEY_VISITANTE, antes ? visitante : [...visitante, adId]);
        if (!antes) {
          const voltar = encodeURIComponent(window.location.pathname + window.location.search);
          showToast(FAV_TOAST_GUEST[lang], 'success', 8000, { texto: ENTRAR[lang], href: `${localizedPath('/login', lang)}?redirectTo=${voltar}` });
        }
        return;
      }
      await garantirCarga();
      const eraFavorito = !!mapa[adId];
      // A carga pode ter mostrado que já era favorito: o clique quis marcar, e já está.
      if (eraFavorito !== antes) return;
      definirFavorito(adId, !eraFavorito);
      const ficou = await rpcToggleFav(adId);
      // Vale o que a conta respondeu (outro aparelho pode ter mudado antes).
      definirFavorito(adId, !!ficou);
      if (ficou) showToast(FAV_TOAST[lang], 'success');
    } catch (err) {
      console.error('Erro ao favoritar no backend', err);
      definirFavorito(adId, antes);
      showToast(FAV_SYNC_ERROR[lang], 'error');
    } finally {
      emAndamento.delete(adId);
    }
  }, [lang]);

  return { favs, toggleFav };
}
