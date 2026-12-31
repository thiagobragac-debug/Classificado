import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { createClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback';
import { EnvioLento, lerBytesLimitados } from '@/lib/seguranca/read-limited-body';
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin';
import { cabeNaMemoria, comVagaDeEnvio, ehFotoDeVerdade, FilaCheia, naFilaDeImagem } from '@/lib/anuncios/fila-imagem';
import { aplicarMarcaDagua } from '@/lib/anuncios/marca-dagua';
import { AD_IMAGE_V2_SUFFIX, AD_IMAGE_THUMB_SUFFIX, AD_THUMB_MAX_PX } from '@/lib/anuncios/ad-image-variants';

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_PHOTO_SIZE = 10 * 1024 * 1024; // 10 MB, mesmo limite de StepPhotos.tsx e do bucket ad-images
// Uma conexão parada não segura a vaga. 10 MB em 3 minutos = 450 kbps; a tela já manda a foto reduzida.
const PRAZO_DE_ENVIO_MS = 180_000;
const MAX_CORPO = MAX_PHOTO_SIZE + 64 * 1024;
const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 78;
// Capas de leilão e de evento, enviadas pelo admin: sem marca d'água.
const PASTAS_SEM_MARCA = new Set(['auctions', 'eventos']);

async function converter(bytes: Buffer, folder: string): Promise<{ compressed: Buffer; miniatura: Buffer | null }> {
  const reduzida = sharp(bytes)
    .rotate() // aplica orientação EXIF (fotos de celular via upload direto, sem passar por canvas) antes de descartar os metadados
    .resize(MAX_DIMENSION, MAX_DIMENSION, { fit: 'inside', withoutEnlargement: true });
  let compressed: Buffer;
  if (PASTAS_SEM_MARCA.has(folder)) {
    compressed = await reduzida.webp({ quality: WEBP_QUALITY }).toBuffer();
  } else {
    // PNG sem compressão no meio do caminho: só a gravação final perde qualidade.
    const { data, info } = await reduzida.png({ compressionLevel: 0 }).toBuffer({ resolveWithObject: true });
    compressed = await (await aplicarMarcaDagua(data, info.width, info.height)).webp({ quality: WEBP_QUALITY }).toBuffer();
  }
  const miniatura = await sharp(compressed)
    .resize(AD_THUMB_MAX_PX, AD_THUMB_MAX_PX, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 72 })
    .toBuffer()
    .catch(() => null);
  return { compressed, miniatura };
}

// Comprime toda foto que entra em ad-images no servidor (sharp), em vez de
// confiar só na compressão client-side (StepPhotos.tsx usa canvas.toBlob,
// que devolve JPEG/PNG — nunca WebP, porque canvas.toBlob('image/webp') não
// é confiável entre navegadores, ex.: Safari < 16.4 volta PNG em silêncio).
// Validado ao vivo em fotos reais do catálogo: reencodar pra WebP (mesmo
// sobre fotos já reduzidas pelo canvas) ainda corta ~55% do tamanho, sem
// perda visível de qualidade. Resolve o estouro do limite de Storage do
// Supabase Free (1GB) sem trocar de provedor nem pagar nada.
export async function POST(request: NextRequest) {
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  // A gravação é feita pelo servidor (ver abaixo), então a regra do banco que barra a conta
  // bloqueada não se aplica: confere aqui.
  const { data: bloqueado, error: bloqueioErr } = await supabase.rpc('usuario_bloqueado');
  if (bloqueioErr) return NextResponse.json({ error: 'Upload failed' }, { status: 503 });
  if (bloqueado) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  // Única rota de mutação autenticada do app sem NENHUM rate limit, mesmo processando imagem no
  // servidor (sharp: resize+reencode, CPU real) e gravando no Storage — diferente de toda outra rota
  // de mutação autenticada (checkout, contact-seller, tokenize-card etc., todas com
  // dentroDoLimiteFallback). Limite generoso o bastante pra cobrir o wizard de anúncio inteiro (até 30
  // fotos do plano Premium) num único fôlego, mas barra um loop automatizado. Contado só com a vaga
  // garantida: a tela repete o envio quando o servidor está ocupado, e cada repetição gastava uma foto
  // do limite.
  const dentroDoLimite = () => dentroDoLimiteFallback({
    bucket: `upload_ad_image_${user.id}`,
    limit: 40,
    windowSeconds: 600,
    logPrefix: 'upload-ad-image',
  });
  const ehAdmin = async () => (await supabase.rpc('is_admin')).data === true;

  // Sem content-length não dá para saber: reserva o máximo.
  const tamanho = Number(request.headers.get('content-length')) || MAX_CORPO;
  try {
    return await comVagaDeEnvio(user.id, Math.min(tamanho, MAX_CORPO), async () => (await dentroDoLimite())
      ? receber(request, user.id, ehAdmin)
      : NextResponse.json({ error: 'Too Many Requests' }, { status: 429 }));
  } catch (e) {
    if (e instanceof FilaCheia) return NextResponse.json({ error: 'Busy' }, { status: 503, headers: { 'Retry-After': '5' } });
    throw e;
  }
}

async function receber(request: NextRequest, userId: string, ehAdmin: () => Promise<boolean>): Promise<NextResponse> {
  // formData() guardaria o corpo inteiro na memória antes de conferir o tamanho.
  const corpo = await lerBytesLimitados(request, MAX_CORPO, PRAZO_DE_ENVIO_MS).catch(e => {
    if (e instanceof EnvioLento) return undefined;
    throw e;
  });
  if (corpo === undefined) return NextResponse.json({ error: 'Upload timeout' }, { status: 408 });
  if (corpo === null) {
    return NextResponse.json({ error: 'File too large' }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await new Response(corpo, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData();
  } catch {
    return NextResponse.json({ error: 'Missing file' }, { status: 400 });
  }
  const file = form.get('file');
  const folderRaw = form.get('folder');

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing file' }, { status: 400 });
  }
  if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
    return NextResponse.json({ error: 'Invalid file type' }, { status: 400 });
  }
  if (file.size > MAX_PHOTO_SIZE) {
    return NextResponse.json({ error: 'File too large' }, { status: 400 });
  }
  // 'folder' vira segmento de path (uid/<folder>/arquivo.webp) — nunca deve
  // conter '/' ou '..', senão o cliente escreveria fora da própria pasta que
  // a RLS do bucket (auth.uid() = path[1]) pretende isolar.
  const folder = (typeof folderRaw === 'string' ? folderRaw : '').replace(/[^a-zA-Z0-9_-]/g, '') || 'draft';
  // Só as capas do admin ficam sem marca d'água.
  if (PASTAS_SEM_MARCA.has(folder) && !(await ehAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Teto total de arquivos da conta. O administrador não tem.
  const admin = createAdminClient();
  const { data: cheia, error: tetoErr } = await admin.rpc('conta_no_teto_de_arquivos', { p_user: userId, p_bucket: 'ad-images' });
  if (tetoErr) console.error('[upload-ad-image] teto de arquivos não conferido:', tetoErr.message);
  if (cheia === true && !(await ehAdmin())) {
    return NextResponse.json({ error: 'Storage full' }, { status: 409 });
  }

  let compressed: Buffer;
  let miniatura: Buffer | null;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!ehFotoDeVerdade(bytes)) return NextResponse.json({ error: 'Invalid file type' }, { status: 400 });
    // O limite de 10 MB é do arquivo comprimido: poucos KB podem abrir centenas de MB.
    if (!(await cabeNaMemoria(bytes))) {
      return NextResponse.json({ error: 'Image too large' }, { status: 400 });
    }
    ({ compressed, miniatura } = await naFilaDeImagem(() => converter(bytes, folder)));
  } catch (e) {
    if (e instanceof FilaCheia) {
      return NextResponse.json({ error: 'Busy' }, { status: 503, headers: { 'Retry-After': '5' } });
    }
    return NextResponse.json({ error: 'Invalid image' }, { status: 400 });
  }

  // Enviar o Buffer cru gravava o arquivo ILEGÍVEL: dentro do servidor compilado, o fetch convertia os
  // bytes em texto UTF-8. Blob é enviado como arquivo, sem conversão.
  const comoArquivo = (b: Buffer) => new Blob([new Uint8Array(b)], { type: 'image/webp' });

  // Só o servidor grava em ad-images: se o vendedor pudesse enviar direto, trocaria a foto depois
  // de aprovada ou mandaria uma miniatura (a que aparece nos cards) diferente da foto conferida.
  const fotos = admin.storage.from('ad-images');
  const base = `${userId}/${folder}/${Date.now()}_${Math.random().toString(36).substring(2)}`;
  const opcoes = { cacheControl: '31536000', upsert: false, contentType: 'image/webp' };

  // Miniatura para os cards (ver lib/anuncios/ad-image-variants.ts). Sobe ANTES da
  // foto principal: o nome ".v2.webp" da principal é a promessa de que a
  // miniatura existe. Se gerar ou gravar a miniatura falhar, a foto sobe com
  // o nome antigo e o card usa a foto principal (ver AppImage) — a miniatura
  // nunca impede o upload.
  let fileName = `${base}.webp`;
  let thumbName: string | null = null;
  try {
    if (!miniatura) throw new Error('conversão falhou');
    const candidato = `${base}${AD_IMAGE_THUMB_SUFFIX}`;
    const { error: thumbErr } = await fotos.upload(candidato, comoArquivo(miniatura), opcoes);
    if (thumbErr) {
      console.error('[upload-ad-image] miniatura não gravada, seguindo sem ela:', thumbErr.message);
    } else {
      thumbName = candidato;
      fileName = `${base}${AD_IMAGE_V2_SUFFIX}`;
    }
  } catch (e) {
    console.error('[upload-ad-image] miniatura não gerada, seguindo sem ela:', e instanceof Error ? e.message : e);
  }

  const { error } = await fotos.upload(fileName, comoArquivo(compressed), opcoes);
  if (error) {
    // Não deixa a miniatura órfã se a principal não entrou.
    if (thumbName) await fotos.remove([thumbName]).catch(() => {});
    // A mensagem do Storage (nome de bucket, caminho, policy) fica só no log.
    console.error('[upload-ad-image] falha ao gravar no Storage:', error.message);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }

  const { data: { publicUrl } } = fotos.getPublicUrl(fileName);
  return NextResponse.json({ url: publicUrl });
}
