import type { NextConfig } from 'next';
import { API_CSP, SECURITY_HEADERS } from './lib/seguranca/security-headers';

const nextConfig: NextConfig = {
  // Não anuncia a tecnologia do servidor (cabeçalho x-powered-by).
  poweredByHeader: false,
  // BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24): sem
  // isso, `next start` no Render depende da árvore completa de
  // node_modules pra subir — no self-hosted (diferente da Vercel, que já
  // roda algo equivalente internamente), 'standalone' gera um server.js
  // mínimo que inicializa mais rápido. Reduz diretamente a janela de
  // cold-start (~50s+) a cada hibernação do Free Tier. Exige trocar o Start
  // Command no Render pra `node .next/standalone/server.js`.
  output: 'standalone',
  turbopack: {
    root: __dirname,
  },
  experimental: {
    // Necessário porque este projeto NÃO tem um app/layout.tsx compartilhado
    // -- app/(public)/layout.tsx e app/(admin)/layout.tsx cada um define seu
    // próprio <html>/<body> (múltiplos root layouts). Nesse cenário, um
    // app/not-found.tsx comum na raiz não cobre URLs totalmente fora de
    // qualquer rota (só cobre notFound() chamado dentro de uma rota já
    // resolvida) -- ver node_modules/next/dist/docs/01-app/03-api-reference/
    // 03-file-conventions/not-found.md, seção "global-not-found.js". Esta
    // flag habilita app/global-not-found.tsx para esse caso.
    globalNotFound: true,
    // Corpo que o Next guarda na memória quando o proxy roda, por pedido e antes de qualquer
    // conferência. O padrão é 10 MB. O maior corpo legítimo que passa pelo proxy é o da API de
    // anúncios (256 KB); fotos e avisos de pagamento ficam fora dele (ver matcher em proxy.ts).
    proxyClientMaxBodySize: '300kb',
    // Uma imagem de 1,5 MB pode ter 256 megapixels e gastar ~870 MB na conversão:
    // derruba o servidor de 512 MB. O upload pelo site grava no máximo 1600 px;
    // isto barra o arquivo enviado direto ao Storage. O padrão do Next é 268 milhões. Aqui não há
    // fila (até 4 conversões juntas), por isso o teto é baixo; acima dele o Next
    // entrega a imagem original, sem converter.
    imgOptMaxInputPixels: 3_000_000,
  },
  images: {
    // BUG CORRIGIDO (achado ao vivo, auditoria de lentidão 2026-09-24):
    // AVIF tirado da lista. Na Vercel a otimização de imagem roda numa
    // function separada da instância de SSR; aqui (Render self-hosted) o
    // Next processa via sharp DENTRO do mesmo processo pequeno (Free Tier =
    // CPU compartilhada) que atende todo o SSR — e AVIF é sensivelmente
    // mais caro de codificar que WebP. Fica só WebP (ainda bem mais leve
    // que JPEG/PNG cru, ver components/AppImage.tsx) até o processo de
    // otimização sair do processo Node (Supabase Image Transformations, já
    // preparado em AppImage.tsx, pendente de upgrade de plano do Storage).
    formats: ['image/webp'],
    // Menos variantes de largura (o padrão são 8 + 8): cada largura nova de
    // uma mesma foto é uma conversão a mais no sharp, dentro do processo de
    // 512 MB. 1920 é o teto — nenhuma tela do site mostra foto maior, e o
    // upload já limita o original a 1600 px.
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [64, 128, 256, 384],
    // Cache das imagens já convertidas por 1 dia (o padrão segue o da
    // origem, que pode ser curto): reconversão é o que estoura a memória.
    minimumCacheTTL: 86400,
    // Só arquivos do próprio site passam pelo otimizador: ele converte dentro do processo de
    // 512 MB e não tem limite de pedidos. O resto vai direto da origem (ver AppImage).
    localPatterns: [{ pathname: '/assets/**', search: '' }],
    remotePatterns: [],
  },
  async headers() {
    return [
      {
        // Baseline para todos os paths, inclusive os assets estáticos que o
        // matcher do proxy exclui. O Content-Security-Policy dinâmico (com
        // nonce por requisição) é aplicado por cima pelo proxy.ts.
        source: '/(.*)',
        headers: [...SECURITY_HEADERS],
      },
      {
        // O proxy não passa pelo envio de foto nem pelos avisos de pagamento.
        source: '/api/(.*)',
        headers: [{ key: 'Content-Security-Policy', value: API_CSP }],
      },

      {
        // Cache para arquivos de mídia públicos
        source: '/assets/(.*)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
        ],
      },
    ];
  },
  // NOTA: o redirect do antigo ?lang=pt|es em /anuncio e /vendedor foi
  // tentado aqui via `redirects()` + `has: [{ type: 'query', ... }]`, mas o
  // Next.js repassa a querystring ORIGINAL pro destino por padrão quando ela
  // não é capturada nomeadamente — o resultado prático era um redirect que
  // chegava no lugar certo, mas com "?lang=es" ainda pendurado na URL final
  // (confirmado ao vivo). Sem uma forma limpa de descartar só esse
  // parâmetro específico nesta API, a lógica foi movida pra proxy.ts (que já
  // roda em toda requisição e pode construir a URL de destino removendo o
  // parâmetro de propósito) — ver bloco "Redirect do antigo ?lang=" ali.
  // O sitemap é dividido em partes (/sitemap/0.xml); este é o endereço que
  // buscadores e pessoas tentam primeiro.
  async redirects() {
    return [{ source: '/sitemap.xml', destination: '/sitemap/0.xml', permanent: false }];
  },
};

export default nextConfig;
