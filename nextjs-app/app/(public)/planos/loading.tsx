import { getLocale } from '@/lib/idioma/locale-server';
import { RouteSkeleton, SkeletonBlock } from '@/components/ui/RouteSkeleton';

// Aparece no instante do clique em "Planos" enquanto o servidor busca a
// tabela de planos e a configuração da promoção. A página não usa
// notFound()/redirect() nem tem rotas filhas — sem risco de soft-404.
export default async function PlanosLoading() {
  const lang = await getLocale();
  return (
    <RouteSkeleton label={lang === 'es' ? 'Cargando planes...' : 'Carregando planos...'}>
      <div style={{ display: 'grid', gap: 12, marginBottom: 32 }}>
        <SkeletonBlock height={40} width="min(420px, 80%)" />
        <SkeletonBlock height={18} width="min(460px, 95%)" />
      </div>
      <SkeletonBlock height={640} style={{ borderRadius: 16 }} />
    </RouteSkeleton>
  );
}
