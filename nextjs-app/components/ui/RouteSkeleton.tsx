import type { CSSProperties, ReactNode } from 'react';

// Esqueleto de carregamento usado pelos loading.tsx de /painel, /planos e
// /anunciar (auditoria de lentidão, 2026-12-24). Antes, ao clicar nessas
// abas a tela ANTIGA ficava parada até o servidor terminar de montar a nova
// (só a barrinha de 3px do NavigationProgress se mexia) — a sensação era de
// clique ignorado. Com um loading.tsx o Next troca de tela no instante do
// clique e mostra isto enquanto os dados chegam.
//
// NÃO criar loading.tsx em rotas que usam notFound()/permanentRedirect()
// (anuncio/[slug], categoria/[slug], vendedor/[slug], eventos/[slug],
// leiloes/[slug]): dentro de um limite de streaming a resposta já saiu como
// 200 e o 404/redirect vira coisa de cliente (soft-404).

const shimmer: CSSProperties = {
  background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)',
  backgroundSize: '200% 100%',
  animation: 'shimmer 1.4s ease-in-out infinite',
  borderRadius: 10,
};

export function SkeletonBlock({ height, width = '100%', style }: { height: number | string; width?: number | string; style?: CSSProperties }) {
  return <div aria-hidden="true" style={{ ...shimmer, height, width, ...style }} />;
}

export function RouteSkeleton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="container" role="status" aria-live="polite" aria-busy="true" style={{ padding: '32px 16px 64px', minHeight: '70vh' }}>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{label}</span>
      {children}
    </div>
  );
}
