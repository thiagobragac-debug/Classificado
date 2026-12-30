import { describe, expect, it } from 'vitest';
import { linhaDaEmpresa, montarEmpresa } from './empresa';

const linhas = (o: Record<string, string>) => Object.entries(o).map(([key, value]) => ({ key, value }));
describe('dados da empresa', () => {
  it('só aparece com razão social e CNPJ válido', () => {
    expect(montarEmpresa([])).toBeNull();
    expect(montarEmpresa(linhas({ empresa_razao_social: 'Exemplo Ltda' }))).toBeNull();
    expect(montarEmpresa(linhas({ empresa_razao_social: 'Exemplo Ltda', empresa_cnpj: '11.111.111/1111-11' }))).toBeNull();
    expect(montarEmpresa(linhas({ empresa_razao_social: 'Exemplo Ltda', empresa_cnpj: '529.982.247-25' }))).toBeNull();
  });
  it('formata o CNPJ e pula o que está vazio', () => {
    const e = montarEmpresa(linhas({ empresa_razao_social: ' Exemplo Ltda ', empresa_cnpj: '11222333000181', empresa_endereco: 'Rua A, 1' }));
    expect(linhaDaEmpresa(e!)).toBe('Exemplo Ltda · CNPJ 11.222.333/0001-81 · Rua A, 1');
  });
});
