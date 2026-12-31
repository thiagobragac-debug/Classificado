import { describe, it, expect, vi, beforeEach } from 'vitest';

const BASE = 'https://p.supabase.co/storage/v1/object/public/ad-images/';
let linhas: any[] = [];
let erroRpc: any = null;
let erroFotos: any = null;
let soltos: any[] = [];
let erroSoltos: any = null;
const rpc = vi.fn(async (nome?: string) => nome === 'arquivos_sem_uso' ? { data: soltos, error: erroSoltos } : { data: linhas, error: erroRpc });
const remove = vi.fn(async (_p: string[]) => ({ error: erroFotos }));
const removeVideo = vi.fn(async (_p: string[]) => ({ error: null }));
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ rpc, storage: { from: (b: string) => ({ remove: b === 'ad-videos' ? removeVideo : remove }) } }) }));

import { GET } from './route';
const rodar = (auth = 'Bearer s') => GET(new Request('http://x', { headers: { authorization: auth } }));

describe('arquivamento diário', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 's'; erroRpc = null; erroFotos = null; soltos = []; erroSoltos = null; removeVideo.mockClear(); rpc.mockClear(); remove.mockClear();
    linhas = [{ anuncio_id: 'a', fotos_sem_uso: [`${BASE}u/1.v2.webp`, 'https://images.unsplash.com/x'] }, { anuncio_id: 'b', fotos_sem_uso: [] }];
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  it('apaga só as fotos sem uso do nosso Storage, com a miniatura', async () => {
    expect(await (await rodar()).json()).toEqual({ arquivados: 2, fotos: 1, videos: 0, semUso: 0, falhas: 0 });
    expect(remove).toHaveBeenCalledExactlyOnceWith(['u/1.v2.webp', 'u/1.v2.thumb.webp']);
  });
  it('apaga o vídeo do anúncio arquivado', async () => {
    linhas[0].video_sem_uso = 'https://p.supabase.co/storage/v1/object/public/ad-videos/draft/u/v.mp4';
    expect((await (await rodar()).json()).videos).toBe(1);
    expect(removeVideo).toHaveBeenCalledExactlyOnceWith(['draft/u/v.mp4']);
  });
  it('nada a arquivar: não toca no Storage', async () => {
    linhas = [];
    expect(await (await rodar()).json()).toEqual({ arquivados: 0, fotos: 0, videos: 0, semUso: 0, falhas: 0 });
    expect(remove).not.toHaveBeenCalled();
  });
  it('apaga os arquivos que o banco diz não ter uso, cada um na sua pasta', async () => {
    linhas = []; soltos = [{ balde: 'ad-images', nome: 'u/9.v2.webp' }, { balde: 'ad-videos', nome: 'draft/u/9.mp4' }];
    expect(await (await rodar()).json()).toMatchObject({ semUso: 2, falhas: 0 });
    expect([remove.mock.calls, removeVideo.mock.calls]).toEqual([[[['u/9.v2.webp']]], [[['draft/u/9.mp4']]]]);
    erroSoltos = { message: 'x' };
    expect(await (await rodar()).json()).toMatchObject({ falhas: 1 });
  });
  it('falha do Storage aparece no corpo, para o cron avisar', async () => {
    erroFotos = { message: 'x' };
    expect((await (await rodar()).json()).falhas).toBe(1);
  });
  it('falha do banco responde 500 e não apaga foto', async () => {
    erroRpc = { message: 'x' };
    expect((await rodar()).status).toBe(500);
    expect(remove).not.toHaveBeenCalled();
  });
  it('sem o segredo certo é recusado', async () => {
    expect((await rodar('Bearer outro')).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
});
