// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import sharp from 'sharp';

type Envio = { nome: string; bytes: Buffer };
let enviados: Envio[] = [];
let removidos: string[] = [];
let falharEm: (nome: string) => boolean = () => false;
let usuario: { id: string } | null = { id: 'uid-1' };
let bloqueado = false;
let admin = false;
let contados = 0;
let permitido = true;
let fila: string[] = []; // uma conta por pedido, quando os pedidos são simultâneos

let teto: { data: boolean | null; error: { message: string } | null } = { data: false, error: null };
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: fila.length ? { id: fila.shift()! } : usuario } }) },
    rpc: async (nome: string) => ({ data: nome === 'is_admin' ? admin : bloqueado, error: null }),
  }),
}));
// Quem grava é o servidor: o cliente da sessão, acima, nem tem storage.
vi.mock('@/lib/supabase-admin', () => ({
  createAdminClient: () => ({
    rpc: async () => teto,
    storage: { from: () => ({
      upload: async (nome: string, arquivo: Blob) => {
        // Buffer cru chegava ilegível ao Storage no servidor compilado: exige Blob.
        if (!(arquivo instanceof Blob)) throw new Error('upload precisa receber Blob');
        const bytes = Buffer.from(await arquivo.arrayBuffer());
        if (falharEm(nome)) return { error: { message: 'bucket interno xyz' } };
        enviados.push({ nome, bytes });
        return { error: null };
      },
      remove: async (nomes: string[]) => { removidos.push(...nomes); return { error: null }; },
      getPublicUrl: (nome: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/ad-images/${nome}` } }),
    }) },
  }),
}));
vi.mock('@/lib/seguranca/rate-limit-fallback', () => ({ dentroDoLimiteFallback: async () => { contados++; return permitido; } }));

import { POST } from './route';
import { comVagaDeEnvio } from '@/lib/anuncios/fila-imagem';
import { adThumbUrl } from '@/lib/anuncios/ad-image-variants';

const foto = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#3a7' } }).png().toBuffer();

async function enviar(bytes: Buffer, origem = 'https://www.tauzeclass.com.br', pasta = 'draft') {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(bytes)], 'f.png', { type: 'image/png' }));
  form.append('folder', pasta);
  // O navegador sempre manda o tamanho; o Request do teste não.
  const pedido = new Request('http://x/api/upload-ad-image', { method: 'POST', body: form, headers: { origin: origem } });
  pedido.headers.set('content-length', String((await pedido.clone().arrayBuffer()).byteLength));
  return POST(pedido as never);
}

describe('upload de foto de anúncio', () => {
  beforeEach(() => {
    teto = { data: false, error: null };
    enviados = []; removidos = []; falharEm = () => false; usuario = { id: 'uid-1' }; bloqueado = false; admin = false; contados = 0; permitido = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('grava a miniatura e a principal, e a URL devolvida aponta para uma foto com miniatura', async () => {
    const res = await enviar(await foto(2400, 1800));
    const { url } = await res.json();
    expect(res.status).toBe(200);
    expect(enviados.map((e) => e.nome.replace(/.*\.v2/, '.v2'))).toEqual(['.v2.thumb.webp', '.v2.webp']);
    expect(adThumbUrl(url)).toContain(enviados[0].nome);
    const [thumb, principal] = await Promise.all(enviados.map((e) => sharp(e.bytes).metadata()));
    expect([thumb.width, thumb.height]).toEqual([640, 480]);
    expect([principal.width, principal.height]).toEqual([1600, 1200]);
  });

  it('sem vaga responde 503 sem ler o arquivo, e volta a aceitar depois', async () => {
    let soltar = () => {};
    const segurar = () => comVagaDeEnvio('uid-1', 1, () => new Promise<void>((ok) => { const antes = soltar; soltar = () => { antes(); ok(); }; }));
    const presas = [segurar(), segurar()];
    const res = await enviar(await foto(10, 10));
    expect([res.status, res.headers.get('retry-after')]).toEqual([503, '5']);
    expect(contados).toBe(0); // a tentativa recusada não gasta uma das 40 fotos
    soltar(); await Promise.all(presas);
    expect((await enviar(await foto(10, 10))).status).toBe(200);
  });

  it('desenho SVG com nome de PNG é recusado sem ser aberto', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600"><rect width="9" height="9"/></svg>';
    for (const texto of [svg, `<?xml version="1.0"?>${svg}`, `\n ${svg}`, '%PDF-1.4', 'x']) {
      expect((await enviar(Buffer.from(texto))).status).toBe(400);
    }
    expect(enviados).toEqual([]);
  });

  it('JPEG, WebP e GIF seguem aceitos', async () => {
    const base = sharp({ create: { width: 20, height: 20, channels: 3, background: '#3a7' } });
    for (const b of [await base.jpeg().toBuffer(), await base.webp().toBuffer(), await base.gif().toBuffer()]) {
      expect((await enviar(b)).status).toBe(200);
    }
  });

  it('acima do limite de fotos recebe 429 e nada é gravado', async () => {
    permitido = false;
    expect((await enviar(await foto(10, 10))).status).toBe(429);
    expect(enviados).toEqual([]);
  });

  it.each(['auctions', 'eventos', 'eve/ntos'])('pasta sem marca d\'água (%s) é só do admin', async (pasta) => {
    expect((await enviar(await foto(10, 10), undefined, pasta)).status).toBe(403);
    admin = true;
    expect((await enviar(await foto(10, 10), undefined, pasta)).status).toBe(200);
  });

  it('conta no teto de arquivos: recusa, menos o administrador; sem resposta do banco, segue', async () => {
    teto = { data: true, error: null };
    const r = await enviar(await foto(10, 10));
    expect([r.status, await r.json(), enviados.length]).toEqual([409, { error: 'Storage full' }, 0]);
    admin = true;
    expect((await enviar(await foto(10, 10))).status).toBe(200);
    admin = false; teto = { data: null, error: { message: 'x' } };
    expect((await enviar(await foto(10, 10))).status).toBe(200);
  });

  it('conta bloqueada não envia foto', async () => {
    bloqueado = true;
    expect((await enviar(await foto(10, 10))).status).toBe(403);
    expect(enviados).toEqual([]);
  });

  it('miniatura falhou: a foto sobe com o nome antigo (o card usa a foto principal)', async () => {
    falharEm = (n) => n.includes('.thumb.');
    const res = await enviar(await foto(800, 600));
    const { url } = await res.json();
    expect(res.status).toBe(200);
    expect(enviados).toHaveLength(1);
    expect(url).toMatch(/(?<!\.v2)\.webp$/);
  });

  it('principal falhou: apaga a miniatura e não vaza a mensagem do Storage', async () => {
    falharEm = (n) => !n.includes('.thumb.');
    const res = await enviar(await foto(800, 600));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('xyz');
    expect(removidos).toEqual(enviados.map((e) => e.nome));
  });

  it('várias ao mesmo tempo: as que cabem na fila entram, as demais recebem 503 para tentar de novo', async () => {
    const bytes = await foto(1500, 1000);
    fila = Array.from({ length: 12 }, (_, i) => `uid-${i}`);
    const status = (await Promise.all(Array.from({ length: 12 }, () => enviar(bytes)))).map((r) => r.status);
    expect(status.filter((s) => s === 200).length).toBeGreaterThanOrEqual(7);
    expect(status.every((s) => s === 200 || s === 503)).toBe(true);
    expect((await enviar(bytes)).status).toBe(200);
  }, 30_000); // converte de verdade: com a máquina ocupada passa dos 5 s padrão

  it('recusa imagem acima do teto de pixels, origem estranha e visitante sem sessão', async () => {
    expect((await enviar(await foto(8000, 7000))).status).toBe(400);
    expect((await enviar(await foto(10, 10), 'https://evil.example')).status).toBe(403);
    usuario = null;
    expect((await enviar(await foto(10, 10))).status).toBe(401);
    expect(enviados).toHaveLength(0);
  });
});
