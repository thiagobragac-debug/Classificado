import { getLocale } from '@/lib/idioma/locale-server';
import { RouteSkeleton, SkeletonBlock } from '@/components/ui/RouteSkeleton';

// Aparece no instante do clique em "Anunciar Grátis" enquanto o servidor
// confere a sessão e busca rascunho/perfil (ver page.tsx). Os redirect()
// dessa página (id inválido, edição sem login) passam a acontecer no
// navegador depois deste esqueleto — todos levam a páginas existentes, e a
// rota é noindex pra edição; não há notFound() aqui.
export default async function AnunciarLoading() {
  const lang = await getLocale();
  return (
    <RouteSkeleton label={lang === 'es' ? 'Cargando formulario...' : 'Carregando formulário...'}>
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'grid', gap: 18 }}>
        <SkeletonBlock height={34} width="50%" />
        <div style={{ display: 'flex', gap: 12 }}>
          {Array.from({ length: 3 }, (_, i) => <SkeletonBlock key={i} height={10} />)}
        </div>
        <SkeletonBlock height={52} />
        <SkeletonBlock height={52} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <SkeletonBlock height={52} />
          <SkeletonBlock height={52} />
        </div>
        <SkeletonBlock height={180} />
        <SkeletonBlock height={48} width={200} style={{ justifySelf: 'end' }} />
      </div>
    </RouteSkeleton>
  );
}
