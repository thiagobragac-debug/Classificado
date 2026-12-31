import { terminoPorExtenso } from '@/lib/leiloes/termino';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AppImage as Image } from '@/components/AppImage';
import { ShareButton } from '@/components/ads/ShareButton';
import { FichaAnimal } from '@/components/animal/FichaAnimal';
import ContagemLeilao from '@/components/auctions/ContagemLeilao';
import { GaleriaDoLote } from '@/components/auctions/GaleriaDoLote';
import { ContatoClicavel } from '@/components/auctions/ContatoClicavel';
import type { LotData } from '@/components/auctions/LotBiddingModal';
import { QuadroDoLote } from '@/components/auctions/QuadroDoLote';
import { WhatsAppLeiloeira } from '@/components/auctions/WhatsAppLeiloeira';
import styles from '@/components/auctions/lote.module.css';
import { acharLote, caminhoDoLote } from '@/lib/leiloes/caminho-lote';
import { formatPrice } from '@/lib/currency';
import { escapeJsonLd } from '@/lib/seguranca/json-ld';
import { compararLotes } from '@/lib/leiloes/lance-minimo';
import { buildHreflangAlternates, localizedPath, SITE_URL } from '@/lib/idioma/locale';
import { getLocale } from '@/lib/idioma/locale-server';
import { nomeDoSite } from '@/lib/leiloes/site-leiloeira';
import { isSafeExternalUrl } from '@/lib/seguranca/safe-url';
import { rotuloLote, stripLabelPrefix } from '@/lib/leiloes/rotulo-lote';
import { imageUrl, SEM_FOTO } from '@/lib/anuncios/storage';
import { createClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

const TEXTO = {
  pt: {
    leiloes: 'Leilões', trilha: 'Você está em', inicio: 'Início',
    situacao: { live: 'Ao vivo agora', scheduled: 'Agendado', closed: 'Leilão encerrado', cancelled: 'Leilão cancelado' } as Record<string, string>,
    quando: (data: string, h: string, min: string) => `${data}, às ${Number(h)}h${min === '00' ? '' : min}`,
    contato: (org: string) => `Contato ${org ? `de ${org}` : 'da leiloeira'}:`,
    responsabilidade: (org: string) => `O Tauze Class divulga este leilão e não é a leiloeira. O lote, o pagamento e a entrega são de responsabilidade ${org ? `de ${org}` : 'da leiloeira e do vendedor'}.`,
    site: 'Site da leiloeira:',
    sobre: 'Sobre o lote', outros: 'Outros lotes deste leilão', todos: 'Ver todos os lotes',
    descricao: (leilao: string, valor: string) => `${valor}. ${leilao}, no Tauze Class.`,
    atual: 'Lance atual', inicial: 'Lance inicial',
  },
  es: {
    leiloes: 'Remates', trilha: 'Estás en', inicio: 'Inicio',
    situacao: { live: 'En vivo ahora', scheduled: 'Programado', closed: 'Remate finalizado', cancelled: 'Remate cancelado' } as Record<string, string>,
    quando: (data: string, h: string, min: string) => `${data}, a las ${h}:${min} h`,
    contato: (org: string) => `Contacto ${org ? `de ${org}` : 'de la casa de remates'}:`,
    responsabilidade: (org: string) => `Tauze Class publica este remate y no es la casa de remates. El lote, el pago y la entrega son responsabilidad ${org ? `de ${org}` : 'de la casa de remates y del vendedor'}.`,
    site: 'Sitio web de la casa de remates:',
    sobre: 'Sobre el lote', outros: 'Otros lotes de este remate', todos: 'Ver todos los lotes',
    descricao: (leilao: string, valor: string) => `${valor}. ${leilao}, en Tauze Class.`,
    atual: 'Puja actual', inicial: 'Puja inicial',
  },
} as const;

type Lote = LotData & { images: string[] };

// cache: metadados e página compartilham as mesmas consultas na requisição.
const carregar = cache(async (slug: string) => {
  const supabase = await createClient();
  const { data: leilao, error } = await supabase.from('auction_events')
    .select('id, slug, title, title_es, date, ends_at, status, step, accepts_bids, organizer, organizer_contact, organizer_whatsapp, organizer_site')
    .eq('slug', slug).maybeSingle();
  if (error) throw new Error(`[leiloes/lote] ${error.message}`);
  if (!leilao) return null;
  const { data: lotes, error: erroLotes } = await supabase.from('auction_lots')
    .select('id, lot_number, title, title_es, description, description_es, image, images, video, sire, sire_es, dam, dam_es, min_bid, current_bid, auction_id, ficha_animal')
    .eq('auction_id', leilao.id);
  if (erroLotes) throw new Error(`[leiloes/lote] ${erroLotes.message}`);
  return { leilao, lotes: (lotes as unknown as Lote[]).sort(compararLotes) };
});

async function buscar(params: Promise<{ slug: string; lote: string }>) {
  const { slug, lote: param } = await params;
  const lang = await getLocale();
  const dados = await carregar(slug);
  if (!dados) notFound();
  const { leilao, lotes } = dados;
  const lote = acharLote(lotes, param);
  // Lote renumerado ou retirado: o leilão ainda é útil para quem tem o link antigo.
  if (!lote) redirect(localizedPath(`/leiloes/${leilao.slug}`, lang));
  const caminho = caminhoDoLote(leilao.slug, lote, lotes);
  // Os e-mails e "Meus lances" chegam pelo id.
  if (caminho !== `/leiloes/${slug}/${param}`) redirect(localizedPath(caminho, lang));

  const es = lang === 'es';
  const titulo = (es && lote.title_es) || lote.title;
  const fotos = [...new Set([lote.image, ...(lote.images ?? [])].filter((f): f is string => !!f).map(f => imageUrl(f)))];
  return { lang, leilao, lotes, lote, caminho, titulo, fotos, tituloLeilao: (es && leilao.title_es) || leilao.title };
}

type Props = { params: Promise<{ slug: string; lote: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, lote, caminho, titulo, fotos, tituloLeilao } = await buscar(params);
  const T = TEXTO[lang];
  const nome = `${titulo}, ${rotuloLote(lote.lot_number)}`;
  const descricao = T.descricao(tituloLeilao, `${lote.current_bid ? T.atual : T.inicial}: ${formatPrice(lote.current_bid || lote.min_bid || 0, 'BRL', lang)}`);
  const url = `${SITE_URL}${localizedPath(caminho, lang)}`;
  const imagem = fotos[0]?.startsWith('http') ? fotos[0] : `${SITE_URL}/assets/hero_farm.webp`;
  return {
    title: nome,
    description: descricao,
    alternates: { canonical: url, languages: buildHreflangAlternates(SITE_URL, caminho) },
    openGraph: { title: nome, description: descricao, url, type: 'website', locale: lang === 'es' ? 'es_AR' : 'pt_BR', images: [{ url: imagem, alt: nome }] },
    twitter: { card: 'summary_large_image', title: nome, description: descricao, images: [imagem] },
  };
}

export default async function PaginaDoLote({ params }: Props) {
  const { lang, leilao, lotes, lote, caminho, titulo, fotos, tituloLeilao } = await buscar(params);
  const T = TEXTO[lang];
  const es = lang === 'es';
  const { data: { user } } = await (await createClient()).auth.getUser();

  const inicio = new Date(leilao.date);
  const [hora, minuto] = inicio.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).split(':');
  const quando = T.quando(inicio.toLocaleDateString(es ? 'es-AR' : 'pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }), hora, minuto);
  const url = `${SITE_URL}${localizedPath(caminho, lang)}`;
  const caminhoLeilao = localizedPath(`/leiloes/${leilao.slug}`, lang);
  const rotulo = rotuloLote(lote.lot_number);
  const org = leilao.organizer || '';
  const descricao = (es && lote.description_es) || lote.description;
  const posicao = lotes.indexOf(lote);
  // Os seguintes primeiro; no fim da lista, volta ao começo.
  const outros = [...lotes.slice(posicao + 1), ...lotes.slice(0, posicao)].slice(0, 6);

  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [[T.inicio, '/'], [T.leiloes, '/leiloes'], [tituloLeilao, `/leiloes/${leilao.slug}`], [`${rotulo}: ${titulo}`, caminho]]
      .map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE_URL}${localizedPath(path, lang)}` })),
  };

  return (
    <div className={styles.pagina}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLd) }} />
      <div className="container">
        <nav className={styles.trilha} aria-label={T.trilha}>
          <Link href={localizedPath('/leiloes', lang)}>{T.leiloes}</Link><span aria-hidden="true">/</span>
          <Link href={caminhoLeilao}>{tituloLeilao}</Link><span aria-hidden="true">/</span>
          <span aria-current="page">{rotulo}</span>
        </nav>

        <div className={styles.topo}>
          <GaleriaDoLote key={lote.id} fotos={fotos} video={lote.video} titulo={titulo} lang={lang} />
          <aside className={`${styles.cartao} ${styles.lado}`}>
            <span className={leilao.status === 'live' ? `${styles.situacao} ${styles.aoVivo}` : styles.situacao}>{T.situacao[leilao.status] ?? T.situacao.scheduled}</span>
            <h1>{titulo}</h1>
            <p className={styles.sub}>
              {rotulo}, {tituloLeilao}
              {leilao.status === 'scheduled' && <><span>{quando}</span><span><ContagemLeilao data={leilao.date} /></span></>}
              {['live', 'scheduled'].includes(leilao.status) && leilao.ends_at && <span>{terminoPorExtenso(leilao.ends_at, lang)}</span>}
            </p>
            <hr className={styles.linha} />
            <QuadroDoLote key={lote.id} lotes={[lote]} situacao={leilao.status} aceitaLances={leilao.accepts_bids !== false} step={leilao.step || 0}
              auctionId={leilao.id} organizador={org} userId={user?.id} caminho={localizedPath(caminho, lang)}>
              {leilao.organizer_whatsapp && <WhatsAppLeiloeira numero={leilao.organizer_whatsapp} lang={lang} assunto={`${rotulo} (${titulo})`} url={url} className={styles.botao} />}
              <ShareButton title={titulo} text={`${rotulo}, ${tituloLeilao}`} url={url} lang={lang} className={styles.botao}
                style={{ justifyContent: 'center', gap: '0.5rem', padding: undefined, border: '1px solid #cbd5e1', color: '#0f172a', background: '#fff', fontSize: '0.95rem', fontWeight: 700 }} />
              {!leilao.organizer_whatsapp && leilao.organizer_contact && <p className={styles.nota}>{T.contato(org)} <ContatoClicavel texto={leilao.organizer_contact} /></p>}
              {isSafeExternalUrl(leilao.organizer_site) && <p className={styles.nota}>{T.site} <a href={leilao.organizer_site} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>{nomeDoSite(leilao.organizer_site)}</a></p>}
              <p className={styles.nota}>{T.responsabilidade(org)}</p>
            </QuadroDoLote>
          </aside>
        </div>

        <FichaAnimal ficha={lote.ficha_animal} lang={lang}
          extra={{ pai: stripLabelPrefix((es && lote.sire_es) || lote.sire), mae: stripLabelPrefix((es && lote.dam_es) || lote.dam) }} />

        {descricao && <section className={`${styles.cartao} ${styles.secao}`}><h2>{T.sobre}</h2><p>{descricao}</p></section>}

        {outros.length > 0 && (
          <section className={styles.outros}>
            <h2>{T.outros}</h2>
            <ul>
              {outros.map(o => (
                <li key={o.id}>
                  <Link href={localizedPath(caminhoDoLote(leilao.slug, o, lotes), lang)}>
                    <figure><Image miniatura src={imageUrl(o.image, SEM_FOTO)} alt="" fill sizes="150px" style={{ objectFit: 'cover' }} /></figure>
                    <span><small>{rotuloLote(o.lot_number)}</small><b>{(es && o.title_es) || o.title}</b>{formatPrice(o.current_bid || o.min_bid || 0, 'BRL', lang)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {lotes.length > outros.length + 1 && <p className={styles.trilha}><Link href={caminhoLeilao}>{T.todos}</Link></p>}
          </section>
        )}
      </div>
    </div>
  );
}
