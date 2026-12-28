import { getLocale } from '@/lib/idioma/locale-server';
import { RouteSkeleton, SkeletonBlock } from '@/components/ui/RouteSkeleton';

// Aparece no instante do clique em "Meu Painel"/"Meus Anúncios" enquanto o
// servidor busca usuário, plano e contadores (ver page.tsx). Também cobre
// /painel/verificacao. Área logada e noindex — sem risco de soft-404.
export default async function PainelLoading() {
  const lang = await getLocale();
  return (
    <RouteSkeleton label={lang === 'es' ? 'Cargando panel...' : 'Carregando painel...'}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '0 0 260px', maxWidth: '100%', display: 'grid', gap: 12 }}>
          <SkeletonBlock height={72} width={72} style={{ borderRadius: '50%' }} />
          <SkeletonBlock height={18} width="70%" />
          <SkeletonBlock height={14} width="90%" />
          <SkeletonBlock height={10} style={{ marginTop: 8 }} />
          {Array.from({ length: 5 }, (_, i) => <SkeletonBlock key={i} height={42} />)}
        </div>
        <div style={{ flex: '1 1 320px', display: 'grid', gap: 16 }}>
          <SkeletonBlock height={32} width="40%" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
            {Array.from({ length: 6 }, (_, i) => <SkeletonBlock key={i} height={220} style={{ borderRadius: 14 }} />)}
          </div>
        </div>
      </div>
    </RouteSkeleton>
  );
}
