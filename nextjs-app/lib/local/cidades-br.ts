// Cidades de um estado brasileiro, pela lista pública do IBGE.
import { siglaDoEstado } from './estados';

const guardadas = new Map<string, Promise<string[] | null>>();

/** Nomes das cidades do estado ("Minas Gerais"), ou null se a lista não puder ser lida. */
export function carregarCidades(estado: string): Promise<string[] | null> {
  const uf = siglaDoEstado(estado);
  if (!/^[A-Z]{2}$/.test(uf)) return Promise.resolve(null);
  const pedida = guardadas.get(uf);
  if (pedida) return pedida;
  const nova = (async () => {
    try {
      const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios?view=nivelado`, { signal: AbortSignal.timeout(6000) });
      const dados: unknown = res.ok ? await res.json() : null;
      const nomes = Array.isArray(dados) ? dados.map(d => d?.['municipio-nome']).filter((n): n is string => typeof n === 'string' && n !== '') : [];
      if (nomes.length === 0) throw new Error(`lista vazia (${res.status})`);
      return nomes.sort((a, b) => a.localeCompare(b, 'pt-BR'));
    } catch (e) {
      console.warn('[cidades] lista do IBGE indisponível:', e);
      guardadas.delete(uf); // tenta de novo na próxima vez
      return null;
    }
  })();
  guardadas.set(uf, nova);
  return nova;
}

const semSinais = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** O nome como está na lista, ignorando acento, maiúscula e hífen; null se a cidade não é do estado. */
export function acharCidade(cidades: string[], digitada: string): string | null {
  const alvo = semSinais(digitada);
  return cidades.find(c => semSinais(c) === alvo) ?? null;
}
