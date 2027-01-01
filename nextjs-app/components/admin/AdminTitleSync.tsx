'use client';

import { usePathname } from 'next/navigation';

// As 19 páginas de /admin/* são todas 'use client' (não podem exportar generateMetadata/metadata) e
// herdavam o único <title> estático do layout ("Admin - Tauze Class") — com várias abas abertas (ex:
// Usuários e Leilões) era impossível distinguir qual é qual. Sem efeito em SEO (/admin já é
// noindex,nofollow em app/(admin)/layout.tsx), só usabilidade de quem administra o site. Um componente
// só aqui no layout (em vez de editar as 19 páginas uma a uma) cobre a árvore inteira via
// usePathname().
const SECTION_LABELS: Record<string, string> = {
  '/admin': 'Dashboard',
  '/admin/monitoramento': 'Monitoramento',
  '/admin/anuncios': 'Anúncios',
  '/admin/leiloes': 'Leilões',
  '/admin/eventos': 'Eventos',
  '/admin/usuarios': 'Usuários',
  '/admin/acessos': 'Acessos',
  '/admin/denuncias': 'Denúncias',
  '/admin/avaliacoes': 'Avaliações',
  '/admin/registro': 'Registro de ações',
  '/admin/mensagens-contato': 'Mensagens',
  '/admin/verificacoes': 'Verificações',
  '/admin/banners': 'Banners',
  '/admin/planos': 'Planos',
  '/admin/categorias': 'Categorias',
  '/admin/subcategorias': 'Subcategorias',
  '/admin/cupons': 'Cupons',
  '/admin/assinaturas': 'Assinaturas',
  '/admin/api-keys': 'Chaves API',
  '/admin/configuracoes': 'Configurações',
  '/admin/paginas': 'Páginas Institucionais',
  '/admin/depoimentos': 'Depoimentos',
};

function labelFor(pathname: string): string {
  if (SECTION_LABELS[pathname]) return SECTION_LABELS[pathname];
  // Sub-rota (ex: /admin/leiloes/abc123) — usa a seção pai mais específica.
  const match = Object.keys(SECTION_LABELS)
    .filter((p) => p !== '/admin' && pathname.startsWith(p + '/'))
    .sort((a, b) => b.length - a.length)[0];
  return match ? SECTION_LABELS[match] : 'Dashboard';
}

// <title> do React 19 em vez de document.title num efeito: o Next aplica o
// title do metadata depois do efeito e toda aba do admin ficava com o mesmo nome.
export default function AdminTitleSync() {
  const pathname = usePathname();
  return <title>{`${labelFor(pathname)} - Admin | Tauze Class`}</title>;
}
