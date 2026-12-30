import { documentoValido } from '@/lib/contas/documento';

/** Dados da empresa em platform_settings, preenchidos em Configurações do admin. Todos são públicos. */
export const CHAVES_DA_EMPRESA = ['empresa_razao_social', 'empresa_cnpj', 'empresa_endereco', 'empresa_email', 'empresa_telefone'] as const;

export type DadosDaEmpresa = { razaoSocial: string; cnpj: string; endereco: string; email: string; telefone: string };

export function montarEmpresa(linhas: { key: string; value: string | null }[]): DadosDaEmpresa | null {
  const v = (k: typeof CHAVES_DA_EMPRESA[number]) => (linhas.find(l => l.key === k)?.value || '').trim();
  const cnpj = v('empresa_cnpj').replace(/\D/g, '');
  // Nome sem CNPJ válido (ou o contrário) não identifica ninguém: melhor não mostrar.
  if (!v('empresa_razao_social') || cnpj.length !== 14 || !documentoValido(cnpj)) return null;
  return {
    razaoSocial: v('empresa_razao_social'),
    cnpj: cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'),
    endereco: v('empresa_endereco'), email: v('empresa_email'), telefone: v('empresa_telefone'),
  };
}

/** "Empresa X Ltda · CNPJ 00.000.000/0000-00 · Rua..." */
export const linhaDaEmpresa = (e: DadosDaEmpresa): string =>
  [e.razaoSocial, `CNPJ ${e.cnpj}`, e.endereco, e.email, e.telefone].filter(Boolean).join(' · ');
