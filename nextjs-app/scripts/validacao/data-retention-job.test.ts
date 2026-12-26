import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Roda o código real da Edge Function (Deno) com Supabase simulado.
const fonte = readFileSync(fileURLToPath(new URL('../../supabase/functions/data-retention-job/index.ts', import.meta.url)), 'utf8')
  .replace(/^import .*$/gm, '');
const js = ts.transpileModule(fonte, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

const BASE = 'https://p.supabase.co/storage/v1/object/public/ad-images/';
let linhas: any[] = [];
let erro: any = null;
let chamadas = 0;
let fotos: string[] = [];
const cliente = {
  rpc: async () => { chamadas++; return { data: erro ? null : linhas, error: erro }; },
  storage: { from: () => ({ remove: async (p: string[]) => { fotos.push(...p); return { error: null }; } }) },
};

let tratar!: (r: Request) => Promise<Response>;
new Function('serve', 'createClient', 'Deno', js)((h: typeof tratar) => { tratar = h; }, () => cliente, { env: { get: (k: string) => (k === 'EDGE_CRON_SECRET' ? 's' : 'v') } });
const rodar = (auth = 'Bearer s') => tratar(new Request('http://x', { method: 'POST', headers: { Authorization: auth } }));

describe('data-retention-job', () => {
  beforeEach(() => { erro = null; chamadas = 0; fotos = []; linhas = [{ anuncio_id: 'a', fotos_sem_uso: [`${BASE}u/1.v2.webp`, `${BASE}u/antiga.webp`, 'https://images.unsplash.com/x'] }]; });

  it('apaga as fotos que o banco liberou, com as miniaturas', async () => {
    expect((await (await rodar()).json()).processedIds).toEqual(['a']);
    expect(fotos).toEqual(['u/1.v2.webp', 'u/1.v2.thumb.webp', 'u/antiga.webp', 'u/antiga.webp.thumb.webp']);
  });
  it('banco falhou: nenhuma foto é apagada', async () => {
    erro = new Error('x');
    expect((await rodar()).status).toBe(400);
    expect(fotos).toEqual([]);
  });
  it('sem o segredo é recusado e nada é tocado', async () => {
    expect((await rodar('Bearer errado')).status).toBe(401);
    expect(chamadas).toBe(0);
  });
});
