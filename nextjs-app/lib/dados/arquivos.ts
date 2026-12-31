import { getSupabase } from '@/lib/dados/cliente'
import { getSession } from '@/lib/dados/conta'

// BUG CORRIGIDO (auditoria de segurança, 2026-08-30): a extensão vinha direto
// de `file.name` (controlado pelo cliente — dá pra construir um File com
// qualquer `name` via JS) sem sanitização, ao contrário do fluxo de KYC
// (VerificacaoClient.tsx), que já normaliza. Sem isso, um nome de arquivo sem
// nenhum '.' faz `.split('.').pop()` devolver o nome inteiro como "extensão"
// — incluindo `/` ou `..` — compondo o path final do objeto de storage com
// segmentos não previstos. Mesma sanitização do fluxo de KYC, agora
// centralizada para os demais pontos de upload (ad-images, ad-videos,
// profile-banners, banners do admin).
export function safeFileExt(fileName: string, fallback = 'jpg'): string {
  const raw = fileName.split('.').pop() || fallback;
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '') || fallback;
}

// Comprime no servidor (app/api/upload-ad-image, sharp -> WebP) em vez de
// subir o arquivo cru pro Storage — ver comentário na rota pra detalhes e
// números reais de redução. `folder` e o path final (uid/<folder>/arquivo)
// são decididos ali, não aqui; esta função só entrega o arquivo autenticado.
/** Com `aoAvancar` usa XMLHttpRequest: fetch não informa quanto já subiu. */
function enviarFoto(formData: FormData, aoAvancar?: (porcento: number) => void): Promise<Response> {
  if (!aoAvancar) return fetch('/api/upload-ad-image', { method: 'POST', body: formData });
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload-ad-image');
    xhr.upload.onprogress = e => { if (e.lengthComputable && e.total > 0) aoAvancar(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => resolve(new Response(xhr.responseText || null, { status: xhr.status }));
    xhr.onerror = () => reject(new TypeError('Failed to fetch'));
    xhr.onabort = xhr.onerror;
    xhr.send(formData);
  });
}

export async function uploadAdImage(file: File, folder = 'draft', aoAvancar?: (porcento: number) => void): Promise<string | null> {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);

  // 503: o servidor converte uma foto por vez e a fila encheu. Passa em segundos.
  let res = await enviarFoto(formData, aoAvancar);
  for (let i = 1; res.status === 503 && i <= 5; i++) {
    await new Promise(r => setTimeout(r, i * 2000));
    res = await enviarFoto(formData, aoAvancar);
  }
  if (!res.ok) {
    if (res.status === 401) throw new Error('Not authenticated');
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Upload failed');
  }

  const { url } = await res.json();
  return url ?? null;
}

// BUG CORRIGIDO (achado em auditoria de imagens): remover uma foto no
// wizard (ou trocar a galeria inteira ao editar um anúncio) só tirava a URL
// do array `images` — o objeto já enviado ao bucket nunca era apagado,
// ficando órfão pra sempre. Best-effort de propósito (chamador não deve
// travar o fluxo principal por causa disso): filtra só URLs que são de fato
// deste bucket (nunca tenta apagar uma URL externa) antes de chamar remove().
export async function deleteAdImages(urls: string[]): Promise<void> {
  const paths = urls
    .map(url => url.split('/ad-images/')[1])
    .filter((p): p is string => !!p);
  if (paths.length === 0) return;
  // Junto com cada foto vai a miniatura dela (ver lib/anuncios/ad-image-variants.ts).
  const { comMiniaturas } = await import('@/lib/anuncios/ad-image-variants');
  const { error } = await getSupabase().storage.from('ad-images').remove(comMiniaturas(paths));
  if (error) console.error('[deleteAdImages] Falha ao limpar fotos removidas:', error.message);
}

// Bucket `ad-videos` já existia provisionado (50MB, mp4/webm) antes desta
// função — a promessa de "vídeo no anúncio" (planos PRO/Premium) nunca
// tinha upload de verdade, só o campo de exibição em AdGallery. A checagem
// de plano (has_video) é reforçada no banco (enforce_ad_media_plan_limits,
// supabase/migrations/20260825150300) — aqui só sobe o arquivo.
export async function uploadAdVideo(file: File, folder = 'draft'): Promise<string | null> {
  const session = await getSession();
  if (!session) throw new Error('Not authenticated');

  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria, 2026-09-25):
  // upload direto do client pro Storage, sem rota de API no meio — nenhum
  // rate limit existia (loop em console do navegador consumia storage/
  // egress sem teto). Mesmo padrão já usado em rpc_check_message_rate_limit
  // (RPC amarra o bucket ao próprio auth.uid(), não aceita bucket livre).
  const { data: dentroDoLimite, error: rateLimitError } = await getSupabase().rpc('rpc_check_video_upload_rate_limit');
  if (rateLimitError) {
    console.warn('[uploadAdVideo] rpc_check_video_upload_rate_limit falhou, seguindo sem pré-check client-side:', rateLimitError.message);
  } else if (dentroDoLimite === false) {
    throw new Error('Muitos vídeos enviados em pouco tempo. Tente de novo em 10 minutos.');
  }

  const ext = safeFileExt(file.name);
  const fileName = `${folder}/${session.user.id}/${Date.now()}_${Math.random().toString(36).substring(2)}.${ext}`;

  const { error } = await getSupabase().storage.from('ad-videos').upload(fileName, file, {
    cacheControl: '31536000',
    upsert: false
  });

  if (error) throw error;

  const { data: { publicUrl } } = getSupabase().storage.from('ad-videos').getPublicUrl(fileName);
  return publicUrl;
}

// BUG CORRIGIDO: mesmo problema de deleteAdImages, só que pro vídeo do
// anúncio (bucket ad-videos) — trocar ou remover o vídeo nunca limpava o
// arquivo anterior.
export async function deleteAdVideo(url: string | null | undefined): Promise<void> {
  const path = url?.split('/ad-videos/')[1];
  if (!path) return;
  const { error } = await getSupabase().storage.from('ad-videos').remove([path]);
  if (error) console.error('[deleteAdVideo] Falha ao limpar vídeo removido:', error.message);
}
