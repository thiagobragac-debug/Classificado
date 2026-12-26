import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Roda o código real da Edge Function (Deno) com Supabase simulado: ela apaga
// anúncios e fotos, e só existiria outra forma de testá-la em um projeto real.
const fonte = readFileSync(fileURLToPath(new URL('../../supabase/functions/data-retention-job/index.ts', import.meta.url)), 'utf8')
  .replace(/^import .*$/gm, '');
const js = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

const BASE = 'https://p.supabase.co/storage/v1/object/public/ad-images/';
let estrategia = 'metadata';
let anuncios: any[] = [];
let ordem: string[] = [];
let arquivados: any[] = [];
let fotos: string[] = [];
let emUso: string[] = [];
let falhaUso = false;
let falhaArquivo = '';
let falhaExclusao = '';

const cliente = {
  from: (tabela: string) => {
    if (tabela === 'platform_settings') return { select: async () => ({ data: [{ key: 'retention_strategy', value: estrategia }] }) };
    if (tabela === 'ads_archive') return { upsert: async (l: any) => { if (l.id === falhaArquivo) return { error: new Error('x') }; ordem.push(`arquiva ${l.id}`); arquivados.push(l); return { error: null }; } };
    const q: any = {};
    for (const m of ['select', 'in', 'lt']) q[m] = () => q;
    q.limit = async () => ({ data: anuncios, error: null });
    q.contains = (_c: string, [url]: string[]) => ({ limit: async () => (falhaUso ? { data: null, error: new Error('x') } : { data: emUso.includes(url) ? [{ id: 'outro' }] : [], error: null }) });
    q.delete = () => ({ eq: async (_c: string, id: string) => { if (id === falhaExclusao) return { error: new Error('x') }; ordem.push(`exclui ${id}`); return { error: null }; } });
    return q;
  },
  storage: { from: (b: string) => ({ remove: async (p: string[]) => { ordem.push(`fotos ${b}`); fotos.push(...p); return { error: null }; } }) },
};

let tratar!: (r: Request) => Promise<Response>;
new Function('serve', 'createClient', 'Deno', js)((h: typeof tratar) => { tratar = h; }, () => cliente, { env: { get: (k: string) => (k === 'EDGE_CRON_SECRET' ? 's' : 'v') } });
const rodar = (auth = 'Bearer s') => tratar(new Request('http://x', { method: 'POST', headers: { Authorization: auth } }));

describe('data-retention-job', () => {
  beforeEach(() => {
    estrategia = 'metadata'; ordem = []; arquivados = []; fotos = []; emUso = []; falhaUso = false; falhaArquivo = ''; falhaExclusao = '';
    anuncios = [{ id: 'a', fts: 'calculada', images: [`${BASE}u/1.v2.webp`, `${BASE}u/antiga.webp`, 'https://images.unsplash.com/x'] }];
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('arquiva, exclui e só então apaga foto e miniatura', async () => {
    expect((await rodar()).status).toBe(200);
    expect(ordem).toEqual(['arquiva a', 'exclui a', 'fotos ad-images']);
    expect(arquivados[0]).not.toHaveProperty('fts');
    expect(fotos).toEqual(['u/1.v2.webp', 'u/1.v2.thumb.webp', 'u/antiga.webp', 'u/antiga.webp.thumb.webp']);
  });
  it('foto usada por outro anúncio não é apagada', async () => {
    emUso = [`${BASE}u/antiga.webp`];
    await rodar();
    expect(fotos).toEqual(['u/1.v2.webp', 'u/1.v2.thumb.webp']);
  });
  it('se não dá para saber se a foto está em uso, ela fica', async () => {
    falhaUso = true;
    await rodar();
    expect(ordem).toContain('exclui a');
    expect(fotos).toEqual([]);
  });
  it('falha ao arquivar ou excluir preserva as fotos e segue para o próximo', async () => {
    anuncios = ['a', 'b', 'c'].map((id) => ({ id, images: [`${BASE}${id}.webp`] }));
    falhaArquivo = 'a'; falhaExclusao = 'b';
    expect((await (await rodar()).json()).processedIds).toEqual(['c']);
    expect(fotos).toEqual(['c.webp', 'c.webp.thumb.webp']);
  });
  it('cold_storage não apaga fotos, porque a cópia não existe', async () => {
    estrategia = 'cold_storage';
    await rodar();
    expect(fotos).toEqual([]);
    expect(arquivados[0].cold_storage_url).toBeNull();
    expect(arquivados[0].archived_media_logs[0].moved_to_cold_storage).toBe(false);
  });
  it('sem o segredo é recusado e nada é tocado', async () => {
    expect((await rodar('Bearer errado')).status).toBe(401);
    expect(ordem).toEqual([]);
  });
});
