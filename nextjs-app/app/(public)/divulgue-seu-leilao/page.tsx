import type { Metadata } from 'next';
import Link from 'next/link';
import { AppImage as Image } from '@/components/AppImage';
import { buildHreflangAlternates, localizedPath, SITE_URL } from '@/lib/idioma/locale';
import { getLocale } from '@/lib/idioma/locale-server';
import { imageUrl } from '@/lib/anuncios/storage';
import { createAnonClient } from '@/lib/supabase-server';
import { FormDivulgarLeilao } from './FormDivulgarLeilao';
import styles from './divulgue.module.css';

const TEXTO = {
  pt: {
    titulo: 'Divulgue seu leilão no Tauze Class',
    chamada: 'Seu leilão ganha uma página com data, vídeo ao vivo, catálogo e uma ficha para cada lote.',
    nota: 'O leilão continua sendo seu: você define as regras, o pagamento e a entrega.',
    exemplo: 'Veja um exemplo', aoVivo: 'Ao vivo', lotes: (n: number) => (n === 1 ? '1 lote' : `${n} lotes`),
  },
  es: {
    titulo: 'Publicá tu remate en Tauze Class',
    chamada: 'Tu remate tiene una página con fecha, video en vivo, catálogo y una ficha para cada lote.',
    nota: 'El remate sigue siendo tuyo: vos definís las reglas, el pago y la entrega.',
    exemplo: 'Mirá un ejemplo', aoVivo: 'En vivo', lotes: (n: number) => (n === 1 ? '1 lote' : `${n} lotes`),
  },
} as const;

const CAMINHO = '/divulgue-seu-leilao';

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLocale();
  const T = TEXTO[lang];
  const url = `${SITE_URL}${localizedPath(CAMINHO, lang)}`;
  return {
    title: T.titulo.replace(/ (no|en) Tauze Class$/, ''),
    description: T.chamada,
    alternates: { canonical: url, languages: buildHreflangAlternates(SITE_URL, CAMINHO) },
    openGraph: { title: T.titulo, description: T.chamada, url, type: 'website', images: [{ url: `${SITE_URL}/assets/hero_farm.webp`, alt: T.titulo }] },
  };
}

/** Um leilão do site como exemplo: ao vivo primeiro, senão o próximo. */
async function buscarExemplo() {
  const supabase = createAnonClient();
  const { data, error } = await supabase.from('auction_events')
    .select('id, slug, title, title_es, cover, status').in('status', ['live', 'scheduled']).not('cover', 'is', null).order('date', { ascending: true }).limit(20);
  if (error) console.error('[divulgue-seu-leilao]', error.message);
  const leilao = data?.find(l => l.status === 'live') ?? data?.[0];
  if (!leilao) return null;
  const { data: lotes } = await supabase.from('auction_lots').select('id').eq('auction_id', leilao.id);
  return { ...leilao, lotes: lotes?.length ?? 0 };
}

export default async function DivulgueSeuLeilao() {
  const lang = await getLocale();
  const T = TEXTO[lang];
  const exemplo = await buscarExemplo();

  return (
    <div className={styles.pagina}>
      <div className={`container ${styles.colunas}`}>
        <div>
          <h1>{T.titulo}</h1>
          <p className={styles.chamada}>{T.chamada}</p>
          {exemplo && (
            <Link href={localizedPath(`/leiloes/${exemplo.slug}`, lang)} className={styles.exemplo}>
              <figure><Image src={imageUrl(exemplo.cover)} alt="" fill sizes="(max-width: 900px) 100vw, 560px" style={{ objectFit: 'cover', objectPosition: 'center 15%' }} priority /></figure>
              <span className={styles.dados}>
                {exemplo.status === 'live' && <span className={styles.aoVivo}>{T.aoVivo}</span>}
                <b>{(lang === 'es' && exemplo.title_es) || exemplo.title}</b>
                <span className={styles.rodape}>{exemplo.lotes > 0 && <span>{T.lotes(exemplo.lotes)}</span>}<u>{T.exemplo}</u></span>
              </span>
            </Link>
          )}
          <p className={styles.nota}>{T.nota}</p>
        </div>
        <FormDivulgarLeilao />
      </div>
    </div>
  );
}
