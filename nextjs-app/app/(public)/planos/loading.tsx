import { getLocale } from '@/lib/locale-server';
import { RouteSkeleton, SkeletonBlock } from '@/components/ui/RouteSkeleton';

// Aparece no instante do clique em "Planos" enquanto o servidor busca a
// tabela de planos e a configuração da promoção. A página não usa
// notFound()/redirect() nem tem rotas filhas — sem risco de soft-404.
export default async function PlanosLoading() {
  const lang = await getLocale();
  return (
    <RouteSkeleton label={lang === 'es' ? 'Cargando planes...' : 'Carregando planos...'}>
      <div style={{ display: 'grid', justifyItems: 'center', gap: 12, marginBottom: 32 }}>
        <SkeletonBlock height={36} width="min(420px, 80%)" />
        <SkeletonBlock height={16} width="min(560px, 95%)" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
        {Array.from({ length: 3 }, (_, i) => <SkeletonBlock key={i} height={420} style={{ borderRadius: 18 }} />)}
      </div>
    </RouteSkeleton>
  );
}
