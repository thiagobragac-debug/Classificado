import { exigirLeitura } from '@/lib/dados/exigir-leitura';
import { fimDoLeilao, terminoPorExtenso } from '@/lib/leiloes/termino';
import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
// AppImage (não next/image direto) — ver components/AppImage.tsx: deixa o
// Image Transformations do Supabase pronto pra ativar no futuro só com env
// var + upgrade de plano, sem editar este arquivo de novo.
import { AppImage as Image } from '@/components/AppImage';
import { createClient, createAnonClient } from '@/lib/supabase-server';
import { isSafeExternalUrl } from '@/lib/seguranca/sanitize';
import { AdBanner } from '@/components/AdBanner';
import LotGrid from '@/components/auctions/LotGrid';
import ContagemLeilao from '@/components/auctions/ContagemLeilao';
import styles from './topo.module.css';
import { ContatoClicavel } from '@/components/auctions/ContatoClicavel';
import { LotData } from '@/components/auctions/LotBiddingModal';
import { WhatsAppLeiloeira } from '@/components/auctions/WhatsAppLeiloeira';
import { imageUrl, STORAGE_BASE } from '@/lib/anuncios/storage';
import { idsDoYoutube, playerDoYoutube } from '@/lib/leiloes/youtube';
import { escapeJsonLd } from '@/lib/seguranca/json-ld';
import { organizadorJsonLd } from '@/lib/leiloes/organizador-json-ld';
import { nomeDoSite } from '@/lib/leiloes/site-leiloeira';
import { getLocale } from '@/lib/idioma/locale-server';
import { localizedPath, buildHreflangAlternates, SITE_URL } from '@/lib/idioma/locale';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
// 2026-09-26): og:image/twitter:image viravam array VAZIO (sem imagem
// nenhuma) quando o leilão não tem capa cadastrada — array vazio é
// truthy em JS, mas o Google trata image:[] como campo ausente/inválido,
// quebrando o card de compartilhamento no WhatsApp/Facebook/Twitter.
// Mesmo fallback já usado em anuncio/[slug]/page.tsx, categoria/[slug]/
// page.tsx e vendedor/[slug]/page.tsx.
const FALLBACK_IMG_ABSOLUTE = `${SITE_URL}/assets/hero_farm.webp`;

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27 — confirmado ao vivo
// contra o servidor real, inspecionando os headers da resposta): esta rota
// combina generateStaticParams() com `revalidate`, o que faz o Next.js
// cachear o HTML gerado (ISR, x-nextjs-cache: HIT / x-nextjs-prerender: 1)
// e servir o MESMO HTML pra todo mundo dentro da janela de revalidação,
// independente do cookie tc_lang de quem está pedindo a página — a leitura
// de cookies() aqui (generateMetadata e no corpo da página) fica presa no
// idioma de quem quer que tenha disparado a última regeneração. Confirmado:
// /leiloes/[id] alternava PT/ES de forma inconsistente entre navegações
// enquanto /leiloes (sem generateStaticParams, sempre dinâmica por causa de
// searchParams) trocava de idioma corretamente em toda navegação. Trocar
// pra force-dynamic garante que cookies() seja lido de verdade a cada
// request, igual ao comportamento documentado do Next — troca o ganho de
// prerender por corretude de i18n (que é o que esta rodada existe pra
// garantir). generateStaticParams() continua declarado abaixo, mas deixa de
// disparar prerender/ISR nesta config.
export const dynamic = 'force-dynamic';

// Strings de UI deste Server Component. Padrão pt/es puro (sem hooks —
// consistente com o dicionário local já usado em componentes client como
// components/ads/AdsSidebar.tsx), mas indexado direto por `lang` lido do
// cookie tc_lang (BUG CORRIGIDO — auditoria de i18n, 2026-08-26/27: a
// página inteira era 100% sem cookies(), sempre em português).
const TRANSLATIONS = {
  pt: {
    notFound: 'Leilão não encontrado',
    liveBadge: 'Ao vivo',
    scheduledBadge: 'Agendado',
    cancelledBadge: 'Leilão cancelado',
    closedBadge: 'Encerrado',
    downloadCatalog: 'Baixar Catálogo',
    when: 'Quando',
    now: 'Acontecendo agora',
    whenText: (data: string, h: string, min: string) => `${data}, às ${Number(h)}h${min === '00' ? '' : min}`,
    lotsCount: (n: number) => (n === 1 ? '1 lote neste leilão' : `${n} lotes neste leilão`),
    lotsCatalog: 'Catálogo de Lotes',
    liveVideoTitle: (title: string) => `Leilão ao vivo: ${title}`,
    recordedVideoTitle: (title: string) => `Vídeos gravados: ${title}`,
    recordedNote: 'Vídeos gravados, apenas para ilustração. Não é uma transmissão ao vivo e os animais não são os dos lotes abaixo.',
    recordedCredit: 'Ver autor e licença no YouTube',
    coverAlt: (title: string) => `Capa do leilão: ${title}`,
    descriptionText: (date: string, time: string) => `Leilão em ${date} às ${time}`,
    liveOgPrefix: (title: string) => `AO VIVO: ${title}`,
    organizedBy: 'Quem organiza',
    contact: 'Contato:',
    site: 'Site:',
    responsibility: (org: string) => `O Tauze Class divulga este leilão e não é a leiloeira. As regras do leilão, os lotes, o pagamento e a entrega são de responsabilidade ${org ? `de ${org}` : 'da leiloeira e dos vendedores'}. Confira os documentos antes de pagar.`,
    breadcrumbHome: 'Início',
    breadcrumbAuctions: 'Leilões',
  },
  es: {
    notFound: 'Remate no encontrado',
    liveBadge: 'En vivo',
    scheduledBadge: 'Programado',
    cancelledBadge: 'Remate cancelado',
    closedBadge: 'Finalizado',
    downloadCatalog: 'Descargar Catálogo',
    when: 'Cuándo',
    now: 'En curso ahora',
    whenText: (data: string, h: string, min: string) => `${data}, a las ${h}:${min} h`,
    lotsCount: (n: number) => (n === 1 ? '1 lote en este remate' : `${n} lotes en este remate`),
    lotsCatalog: 'Catálogo de Lotes',
    liveVideoTitle: (title: string) => `Remate en vivo: ${title}`,
    recordedVideoTitle: (title: string) => `Videos grabados: ${title}`,
    recordedNote: 'Videos grabados, solo a modo ilustrativo. No es una transmisión en vivo y los animales no son los de los lotes de abajo.',
    recordedCredit: 'Ver autor y licencia en YouTube',
    coverAlt: (title: string) => `Portada del remate: ${title}`,
    descriptionText: (date: string, time: string) => `Remate el ${date} a las ${time}`,
    liveOgPrefix: (title: string) => `EN VIVO: ${title}`,
    organizedBy: 'Quién organiza',
    contact: 'Contacto:',
    site: 'Sitio web:',
    responsibility: (org: string) => `Tauze Class publica este remate y no es la casa de remates. Las reglas del remate, los lotes, el pago y la entrega son responsabilidad ${org ? `de ${org}` : 'de la casa de remates y de los vendedores'}. Revisa los documentos antes de pagar.`,
    breadcrumbHome: 'Inicio',
    breadcrumbAuctions: 'Remates',
  },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: slugParam } = await params;
  const lang = await getLocale();
  const T = TRANSLATIONS[lang];

  const sb = createAnonClient(0);
  const { data, error } = await sb
    .from('auction_events')
    .select('slug, title, title_es, cover, date, status')
    .eq('slug', slugParam)
    .maybeSingle();

  // MIGRAÇÃO UUID→SLUG: /leiloes/[id] virou /leiloes/[slug]. Um link antigo
  // (indexado pelo Google ou compartilhado) aponta pro UUID cru — se o
  // parâmetro tem formato de UUID e não bate com nenhum slug, tenta achar o
  // leilão real por id e redireciona 301 pra URL de slug definitiva
  // (preserva o locale ativo).
  exigirLeitura('auction_events', error);
  if (!data) {
    if (UUID_REGEX.test(slugParam)) {
      const { data: byId, error: porIdErr } = await sb.from('auction_events').select('slug').eq('id', slugParam).maybeSingle();
      exigirLeitura('auction_events', porIdErr);
      if (byId) permanentRedirect(localizedPath(`/leiloes/${byId.slug}`, lang));
    }
    notFound();
  }

  const title = lang === 'es' && data.title_es ? data.title_es : data.title;

  const coverUrl = data.cover
    ? data.cover.startsWith('http')
      ? data.cover
      : `${STORAGE_BASE}${data.cover}`
    : undefined;

  const dateLocale = lang === 'es' ? 'es-AR' : 'pt-BR';
  // BUG CORRIGIDO (mesmo achado do AuctionsBrowser.tsx, 2026-09-25): sem
  // timeZone explícito, a hora exibida usa o fuso do processo que roda o
  // código (aqui o servidor, UTC), mostrando o horário errado do leilão
  // pro visitante real (fuso do Brasil).
  const description = T.descriptionText(
    new Date(data.date).toLocaleDateString(dateLocale, { timeZone: 'America/Sao_Paulo' }),
    new Date(data.date).toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
  );

  const isLive = data.status === 'live';
  const ogTitle = isLive ? T.liveOgPrefix(title) : title;

  // BUG CRÍTICO CORRIGIDO (migração de SEO): /es/leiloes/{slug} agora é uma
  // URL real e distinta (rewrite em proxy.ts), igual ao resto do site.
  const path = `/leiloes/${data.slug}`;
  const canonicalUrl = `${SITE_URL}${localizedPath(path, lang)}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: buildHreflangAlternates(SITE_URL, path),
    },
    openGraph: {
      title: ogTitle,
      description,
      url: canonicalUrl,
      type: 'website',
      locale: lang === 'es' ? 'es_AR' : 'pt_BR',
      alternateLocale: lang === 'es' ? 'pt_BR' : 'es_AR',
      images: coverUrl
        ? [{ url: coverUrl, width: 1200, height: 630, alt: title }]
        : [{ url: FALLBACK_IMG_ABSOLUTE, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      images: [coverUrl || FALLBACK_IMG_ABSOLUTE],
    },
  };
}

// Pré-renderizar os próximos 20 leilões agendados ou ao vivo
export async function generateStaticParams() {
  try {
    const sb = createAnonClient();
    const { data } = await sb
      .from('auction_events')
      .select('slug')
      .in('status', ['live', 'scheduled'])
      .order('date', { ascending: true })
      .limit(20);

    return (data || []).map(ev => ({ slug: ev.slug }));
  } catch {
    return [];
  }
}


export default async function AuctionPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const slugParam = params.slug;
  const lang = await getLocale();
  const T = TRANSLATIONS[lang];
  const dateLocale = lang === 'es' ? 'es-AR' : 'pt-BR';

  // Usar createClient para obter sessão do usuário (necessário para bids)
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const userId = user?.id;

  // Buscar o leilão por slug primeiro (fluxo normal).
  const { data: auction, error } = await supabase
    .from('auction_events')
    // BUG CORRIGIDO (3ª varredura): não buscava a coluna `step` — o valor
    // real de incremento mínimo exigido pelo servidor
    // (place_lot_bid_atomic: lance >= currentBid + step) nunca chegava à
    // UI, que calculava os "lances rápidos" só a partir do current_bid.
    // title_es: coluna nova (auditoria de i18n, 2026-08-26/27), fallback pra title.
    .select('id, slug, title, title_es, date, ends_at, cover, status, youtube, catalog, step, accepts_bids, organizer, organizer_contact, organizer_whatsapp, organizer_site')
    .eq('slug', slugParam)
    .maybeSingle();

  // MIGRAÇÃO UUID→SLUG: mesmo fallback de generateMetadata acima — um link
  // antigo por UUID ainda resolve, com 301 pro slug real.
  exigirLeitura('auction_events', error);
  if (!auction) {
    if (UUID_REGEX.test(slugParam)) {
      const { data: byId, error: porIdErr } = await supabase.from('auction_events').select('slug').eq('id', slugParam).maybeSingle();
      exigirLeitura('auction_events', porIdErr);
      if (byId) permanentRedirect(localizedPath(`/leiloes/${byId.slug}`, lang));
    }
    notFound();
  }

  const auctionId = auction.id;

  const { data: lots, error: lotsError } = await supabase
    .from('auction_lots')
    // BUG CORRIGIDO: pedia colunas que não existem (images, starting_bid,
    // status — nomes reais são image, min_bid; status nem existe nesta
    // tabela). PostgREST rejeita a consulta inteira com 400 quando um
    // select referencia uma coluna inexistente, então { data: lots } sempre
    // vinha vazio e a página mostrava "Nenhum lote cadastrado" mesmo
    // quando existiam lotes reais — o erro nem era logado, só a
    // desestruturação `{ data: lots }` descartava o error.
    // title_es/description_es/sire_es/dam_es: colunas novas (auditoria de
    // i18n, 2026-08-26/27) — LotGrid/LotBiddingModal (client) escolhem a
    // coluna certa sozinhos via useLang(), com fallback pras colunas _pt.
    .select('id, lot_number, title, title_es, description, description_es, image, video, sire, sire_es, dam, dam_es, min_bid, current_bid, auction_id, ficha_animal')
    .eq('auction_id', auctionId)
    .order('lot_number', { ascending: true });

  // BUG CORRIGIDO (varredura cruzada de cenários): erro real da query de
  // lotes era descartado (só `{ data: lots }` era desestruturado) — se essa
  // query falhasse por qualquer motivo, LotGrid mostrava "Nenhum lote
  // cadastrado", indistinguível de um leilão genuinamente sem lotes.
  if (lotsError) {
    console.error('[leiloes/slug] Failed to fetch lots:', lotsError.message);
  }

  const auctionTitle = lang === 'es' && auction.title_es ? auction.title_es : auction.title;

  const isLive = auction.status === 'live';
  const isScheduled = auction.status === 'scheduled';
  const isCancelled = auction.status === 'cancelled';
  // BUG CORRIGIDO (varredura cruzada de cenários): um leilão com
  // status='closed' não caía em nenhum dos 3 badges acima nem era passado
  // pra LotBiddingModal, que então mostrava a mesma mensagem genérica de
  // "ainda não está ao vivo" usada pra um leilão AGENDADO — as duas
  // situações (já terminou vs. ainda não começou) ficavam indistinguíveis
  // pro usuário. Mesmo padrão (badge cinza "ENCERRADO"/"FINALIZADO") já
  // usado na listagem /leiloes (AuctionsBrowser.tsx).
  const isClosed = auction.status === 'closed';

  // Extrai ID do YouTube com validação mais rigorosa
  const videos = idsDoYoutube(auction.youtube);
  const comVideo = isLive && videos.length > 0;
  // Vários vídeos em sequência são gravações: a página precisa dizer isso.
  const gravados = videos.length > 1;

  const inicio = new Date(auction.date);
  const termino = terminoPorExtenso(auction.ends_at, lang);
  const dataPorExtenso = inicio.toLocaleDateString(dateLocale, { dateStyle: 'long', timeZone: 'America/Sao_Paulo' });
  const [hora, minuto] = inicio.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).split(':');

  // JSON-LD Event — mesmo padrão @graph já usado em /leiloes (listagem, ver
  // app/(public)/leiloes/page.tsx), adaptado pra um item só. eventAttendanceMode
  // fica fixo em Online porque auction_events não tem coluna de localização
  // (mesma limitação já existente na listagem — ev.location lá também nunca
  // existe pra um auction_event, então cai sempre no ramo "online"); não dá
  // pra inventar um Place que não existe no banco.
  const jsonLdDateLocale = lang === 'es' ? 'es-AR' : 'pt-BR';
  const auctionUrl = `${SITE_URL}${localizedPath(`/leiloes/${auction.slug}`, lang)}`;
  const eventJsonLd = {
    '@type': 'Event',
    name: auctionTitle,
    startDate: new Date(auction.date).toISOString(),
    endDate: fimDoLeilao(auction).toISOString(),
    url: auctionUrl,
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    // Mesmo mapeamento da listagem: só 'cancelled' vira EventCancelled;
    // schema.org não tem um status "concluído" e 'closed' (encerrado
    // normalmente) não é semanticamente um cancelamento.
    eventStatus: auction.status === 'cancelled'
      ? 'https://schema.org/EventCancelled'
      : 'https://schema.org/EventScheduled',
    location: { '@type': 'VirtualLocation', url: auctionUrl },
    description: T.descriptionText(
      new Date(auction.date).toLocaleDateString(jsonLdDateLocale, { timeZone: 'America/Sao_Paulo' }),
      new Date(auction.date).toLocaleTimeString(jsonLdDateLocale, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    ),
    image: auction.cover
      ? auction.cover.startsWith('http')
        ? auction.cover
        : `${STORAGE_BASE}${auction.cover}`
      : `${SITE_URL}/assets/hero_farm.webp`,
    // Só o organizador informado: o Tauze Class divulga, não organiza.
    organizer: organizadorJsonLd(auction.organizer, auction.organizer_site || auction.organizer_contact),
  };
  // BUG CORRIGIDO (achado ao vivo via workflow de auditoria de SEO,
  // 2026-09-26): única página de detalhe do site sem BreadcrumbList
  // JSON-LD (nem breadcrumb visual) — anuncio/[slug], vendedor/[slug],
  // categoria/[slug] e eventos/[id] já emitem esse rich result. Mesmo
  // padrão @graph já usado em anuncio/[slug]/page.tsx.
  const breadcrumbJsonLd = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: T.breadcrumbHome, item: `${SITE_URL}${localizedPath('/', lang)}` },
      { '@type': 'ListItem', position: 2, name: T.breadcrumbAuctions, item: `${SITE_URL}${localizedPath('/leiloes', lang)}` },
      { '@type': 'ListItem', position: 3, name: auctionTitle, item: auctionUrl },
    ],
  };
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [eventJsonLd, breadcrumbJsonLd],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: escapeJsonLd(jsonLd) }}
      />
      <div className={styles.pagina}>
        {/* Topo: dados do leilão sobre a foto escurecida */}
        <section className={styles.topo}>
          <div className="banner-fundo">
            <Image src={imageUrl(auction.cover)} alt={T.coverAlt(auctionTitle)} fill sizes="(min-width: 769px) 640px, 100vw" priority />
          </div>
          <div className={`container ${styles.dados}`}>
            <div className={styles.titulo}>
            {isScheduled && <span className={`${styles.selo} ${styles.agendado}`}>{T.scheduledBadge}</span>}
            {isCancelled && <span className={`${styles.selo} ${styles.cancelado}`}>{T.cancelledBadge}</span>}
            {isClosed && <span className={`${styles.selo} ${styles.encerrado}`}>{T.closedBadge}</span>}
            <h1>{auctionTitle}</h1>
            </div>
            <dl className={isLive ? `${styles.fatos} ${styles.fatosAoVivo}` : styles.fatos}>
              {isLive ? (
                <div className={styles.quadroAoVivo}>
                  <dt>{T.liveBadge}</dt>
                  <dd>{T.now}{termino && <span>{termino}</span>}</dd>
                </div>
              ) : (
                <div>
                  <dt>{T.when}</dt>
                  <dd>
                    {T.whenText(dataPorExtenso, hora, minuto)}
                    {isScheduled && <span><ContagemLeilao data={auction.date} /></span>}
                    {isScheduled && termino && <span>{termino}</span>}
                  </dd>
                </div>
              )}
              {auction.organizer && (
                <div>
                  <dt>{T.organizedBy}</dt>
                  <dd>
                    {auction.organizer}
                    {auction.organizer_contact && <span>{T.contact} <ContatoClicavel texto={auction.organizer_contact} /></span>}
                    {isSafeExternalUrl(auction.organizer_site) && <span>{T.site} <a href={auction.organizer_site} target="_blank" rel="noopener noreferrer">{nomeDoSite(auction.organizer_site)}</a></span>}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        <div className={`container ${styles.conteudo}`}>
        {comVideo && (
          <div className={gravados ? `${styles.video} ${styles.gravado}` : styles.video}>
            <iframe
              src={playerDoYoutube(videos)}
              allow="autoplay; encrypted-media"
              allowFullScreen
              title={gravados ? T.recordedVideoTitle(auctionTitle) : T.liveVideoTitle(auctionTitle)}
            ></iframe>
          </div>
        )}
        {comVideo && gravados && (
          <p className={styles.videoNota}>
            {T.recordedNote}{' '}
            <a href={`https://www.youtube.com/watch?v=${videos[0]}`} target="_blank" rel="noopener noreferrer">{T.recordedCredit}</a>
          </p>
        )}

        {/* Lista de Lotes */}
        <div>
          <h2 className="section-title">{lots?.length ? T.lotsCount(lots.length) : T.lotsCatalog}</h2>
          <p style={{ color: 'var(--clr-text-muted)', fontSize: '0.9rem', lineHeight: 1.6, marginTop: '0.75rem', maxWidth: '760px' }}>{T.responsibility(auction.organizer || '')}</p>
          {auction.organizer_whatsapp && (
            <WhatsAppLeiloeira numero={auction.organizer_whatsapp} lang={lang} assunto={auctionTitle} url={auctionUrl} className={styles.catalogo} style={{ marginRight: '0.75rem' }} />
          )}
          {auction.catalog && (
            /* BUG CORRIGIDO (re-auditoria de segurança, 2026-08-30): href
               sem validação de protocolo — sem input de UI pra este campo
               hoje, mas fecha a lacuna por defesa em profundidade. */
            <a href={isSafeExternalUrl(auction.catalog) ? auction.catalog : '#'} target="_blank" rel="noopener noreferrer" className={styles.catalogo}>
              <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              {T.downloadCatalog}
            </a>
          )}
          <LotGrid
            lots={((lots || []) as unknown as LotData[])}
            isLive={isLive}
            aceitaLances={auction.accepts_bids !== false}
            isCancelled={isCancelled}
            isClosed={isClosed}
            userId={userId}
            step={auction.step || 0}
            auctionId={auctionId}
            organizador={auction.organizer || ''}
            leilaoSlug={auction.slug}
          />
        </div>

        {/* Banner do rodapé: ele mesmo já convida a patrocinar quando não há anunciante. */}
        <div style={{ marginTop: '3rem', minHeight: '120px' }}>
          <AdBanner position="leilao_footer" />
        </div>
        </div>
      </div>
    </>
  );
}
