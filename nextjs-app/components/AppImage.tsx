'use client';

import { useState } from 'react';
import Image, { type ImageProps, type ImageLoaderProps } from 'next/image';
import { adThumbUrl } from '@/lib/anuncios/ad-image-variants';

// Wrapper fino sobre next/image, criado pra responder a uma pergunta real do
// usuário: "dá pra deixar o Supabase Image Transformations pronto pro futuro
// sem precisar mexer em código de novo?" — o motivo de existir esse
// componente em vez de trocar `import Image from 'next/image'` direto pelo
// loader do Supabase em cada arquivo (13 usos hoje) é que o recurso de
// transformação de imagem do Supabase exige o plano Pro (confirmado ao vivo
// na documentação oficial — não existe no Free), e o projeto está no Free
// por restrição de orçamento no momento desta decisão. Ativar cedo demais
// quebraria toda foto do site (o endpoint /render/image/ simplesmente não
// funciona no Free). Por isso a escolha de loader mora aqui, atrás de UMA
// env var — todo componente que já usa <AppImage> (em vez de importar
// next/image direto) muda de otimizador OS DOIS ao mesmo tempo só con upgrade
// de plano + uma variável no painel da Vercel + redeploy, nunca editando
// nenhum arquivo .tsx de novo.
//
// Continua usando o otimizador embutido do Vercel (Image Optimization,
// comportamento de hoje) enquanto NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORM não
// estiver definida como "true". Só se aplica a imagens cuja URL já é do
// Storage do Supabase (ver isSupabaseStorageUrl abaixo) — imagens locais
// (/assets/*) ou de outros hosts (avatar do Google, Unsplash, placehold.co)
// continuam pelo otimizador do Vercel sempre, com ou sem a env var, porque
// o endpoint de transformação do Supabase só existe pra arquivos que
// realmente moram no Storage dele.
const SUPABASE_TRANSFORM_ENABLED = process.env.NEXT_PUBLIC_SUPABASE_IMAGE_TRANSFORM === 'true';

// Formato real documentado pelo Supabase (supabase.com/docs/guides/storage/
// serving/image-transformations): troca só o segmento /object/ por
// /render/image/ na MESMA URL pública já usada hoje — bucket e path
// continuam idênticos, então nenhuma outra parte do código (imageUrl() em
// lib/anuncios/storage.ts, upload, etc.) precisa mudar.
function isSupabaseStorageUrl(src: string): boolean {
  return src.includes('/storage/v1/object/public/');
}

function supabaseTransformLoader({ src, width, quality }: ImageLoaderProps): string {
  const renderUrl = src.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
  const params = new URLSearchParams({
    width: String(width),
    quality: String(quality || 75),
    // 'contain' preserva a proporção original (sem cortar no servidor) —
    // o enquadramento final continua por conta do object-fit do CSS de cada
    // componente, exatamente como o otimizador do Vercel já se comporta hoje.
    resize: 'contain',
  });
  return `${renderUrl}?${params.toString()}`;
}

// O Unsplash já redimensiona pela URL: pedir o tamanho certo direto lá dispensa
// baixar e converter a foto no servidor do site.
function unsplashLoader({ src, width, quality }: ImageLoaderProps): string {
  const url = new URL(src);
  url.searchParams.set('auto', 'format');
  url.searchParams.set('fit', 'max');
  url.searchParams.set('w', String(width));
  url.searchParams.set('q', String(quality || 75));
  return url.toString();
}

// Fotos de anúncio NUNCA passam pelo otimizador do site (/_next/image): cada
// conversão roda no mesmo processo de 512 MB que atende as páginas, e a memória
// usada por elas não voltava — era o que derrubava o servidor (2026-12-26).
// - `miniatura` (cards e fotos pequenas): arquivo pronto de até 640 px;
//   se faltar, usa a foto principal.
// - sem `miniatura`: foto principal, já comprimida no envio.
// O mesmo vale para qualquer imagem de fora: só /assets é convertido aqui.
export function AppImage({ miniatura, onError, ...props }: ImageProps & { miniatura?: boolean }) {
  const src = typeof props.src === 'string' ? props.src : '';
  const [semMiniatura, setSemMiniatura] = useState<string | null>(null);
  const thumb = miniatura && semMiniatura !== src ? adThumbUrl(src) : null;
  if (thumb) {
    return <Image {...props} alt={props.alt} src={thumb} unoptimized onError={() => setSemMiniatura(src)} />;
  }
  if (SUPABASE_TRANSFORM_ENABLED && isSupabaseStorageUrl(src)) {
    return <Image {...props} alt={props.alt} onError={onError} loader={supabaseTransformLoader} />;
  }
  if (src.startsWith('https://images.unsplash.com/')) {
    return <Image {...props} alt={props.alt} onError={onError} loader={unsplashLoader} />;
  }
  return <Image {...props} alt={props.alt} onError={onError} unoptimized={props.unoptimized || /^https?:/.test(src)} />;
}
