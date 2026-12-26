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
let falhaArquivo = '';
let falhaExclusao = '';

const cliente = {
  from: (tabela: string) => {
    if (tabela === 'platform_settings') return { select: async () => ({ data: [{ key: 'retention_strategy', value: estrategia }] }) };
    if (tabela === 'ads_archive') return { insert: async (l: any) => { if (l.id === falhaArquivo) return { error: new Error('x') }; ordem.push(`arquiva ${l.id}`); arquivados.push(l); return { error: null }; } };
    const q: any = {};
    for (const m of ['select', 'in', 'lt']) q[m] = () => q;
    q.limit = async () => ({ data: anuncios, error: null });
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
    estrategia = 'metadata'; ordem = []; arquivados = []; fotos = []; falhaArquivo = ''; falhaExclusao = '';
    anuncios = [{ id: 'a', images: [`${BASE}u/1.v2.webp`, `${BASE}u/antiga.webp`, 'https://images.unsplash.com/x'] }];
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('arquiva, exclui e só então apaga foto e miniatura', async () => {
    expect((await rodar()).status).toBe(200);
    expect(ordem).toEqual(['arquiva a', 'exclui a', 'fotos ad-images']);
    expect(fotos).toEqual(['u/1.v2.webp', 'u/1.v2.thumb.webp', 'u/antiga.webp']);
  });
  it('falha ao arquivar ou excluir preserva as fotos e segue para o próximo', async () => {
    anuncios = ['a', 'b', 'c'].map((id) => ({ id, images: [`${BASE}${id}.webp`] }));
    falhaArquivo = 'a'; falhaExclusao = 'b';
    expect((await (await rodar()).json()).processedIds).toEqual(['c']);
    expect(fotos).toEqual(['c.webp']);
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
