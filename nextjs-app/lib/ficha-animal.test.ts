import { describe, it, expect } from 'vitest';
import { type Especie, errosDaFicha, especieDaCategoria, fichaParaExibir, fichaParaFormulario, gruposDaFicha, lerNumero, limparFicha, seloDaFicha, trocarEspecie } from './ficha-animal';

const HOJE = new Date(2026, 11, 27);
const touro = { ativa: true, especie: 'bovino', nome: ' Exemplo FIV ', sexo: 'macho', nascimento: '2023-03-12', categoria: 'PO', rgd: '1234', peso: '1.050', perimetro: '42,5', iabcz: '18,50', deca: '1', prenhez: 'prenhe' };

describe('ficha do animal', () => {
  it('lê número como se escreve no Brasil', () => {
    expect([lerNumero('1.050', 2500), lerNumero('1.050,5', 2500), lerNumero('42.5', 70), lerNumero('1.505', 2.3), lerNumero('abc'), lerNumero('1,2,3')]).toEqual([1050, 1050.5, 42.5, 1.505, null, null]);
  });
  it('grava só o preenchido, válido e que vale para a espécie e o sexo', () => {
    expect(limparFicha({ ...touro, x: 'invadiu', altura: '1,60', pelagem: '   ' })).toEqual({ especie: 'bovino', nome: 'Exemplo FIV', sexo: 'macho', nascimento: '2023-03-12', categoria: 'PO', rgd: '1234', peso: '1050', perimetro: '42.5', iabcz: '18.5', deca: '1' });
  });
  it('ficha desligada, vazia ou fora de animais não é gravada', () => {
    expect([limparFicha({ ...touro, ativa: false }), limparFicha({ ativa: true, especie: 'bovino' }), limparFicha(touro, ''), limparFicha(null), limparFicha([]), limparFicha('x')]).toEqual([null, null, null, null, null, null]);
  });
  it('aponta valores inválidos, mas não com a ficha desligada', () => {
    const ruim = { ...touro, peso: '9999', nascimento: '2999-01-01', categoria: 'XX' };
    expect(errosDaFicha(ruim).map(c => c.id)).toEqual(['nascimento', 'categoria', 'peso']);
    expect(errosDaFicha({ ...ruim, ativa: false })).toEqual([]);
    expect(errosDaFicha(touro)).toEqual([]);
  });
  it('ida e volta ao formulário não muda os valores', () => {
    const salva = limparFicha(touro);
    const form = fichaParaFormulario(salva, 'bovino');
    expect([form.ativa, form.peso, form.perimetro]).toEqual([true, '1050', '42,5']);
    expect(limparFicha(form)).toEqual(salva);
    expect(fichaParaFormulario(null, 'equino')).toEqual({ ativa: false, especie: 'equino' });
  });
  it('mostra valores formatados e esconde grupos vazios', () => {
    const g = fichaParaExibir(limparFicha(touro), 'pt', {}, HOJE);
    expect(g.map(x => x.id)).toEqual(['identificacao', 'registro', 'desempenho', 'genetica']);
    const v = Object.fromEntries(g.flatMap(x => x.linhas).map(l => [l.id, l.valor]));
    expect(v).toMatchObject({ nascimento: '12/03/2023 (3 anos)', peso: '1.050 kg', perimetro: '42,5 cm', sexo: 'Macho' });
    expect(fichaParaExibir(limparFicha(touro), 'es', {}, HOJE)[0].linhas.map(l => l.rotulo)).toEqual(['Nombre', 'Sexo', 'Nacimiento']);
  });
  it('pai e mãe do lote aparecem mesmo sem ficha; sem nada, não há quadro', () => {
    expect(fichaParaExibir(null, 'pt', { pai: 'REM Armador', mae: '' })).toEqual([{ id: 'genealogia', titulo: 'Genealogia', linhas: [{ id: 'pai', rotulo: 'Pai', valor: 'REM Armador' }] }]);
    expect(fichaParaExibir(null, 'pt', { pai: '', mae: '' })).toEqual([]);
  });
  it('cada espécie tem seus campos', () => {
    const ids = (e: Especie, s?: string) => gruposDaFicha(e, s).flatMap(g => g.campos.map(c => c.id));
    expect(ids('equino')).toEqual(expect.arrayContaining(['altura', 'modalidade', 'aie', 'mormo']));
    expect(ids('equino')).not.toContain('iabcz');
    expect(ids('equino', 'castrado')).not.toContain('andrologico');
    expect(ids('bovino', 'femea')).toContain('prenhez');
    expect(ids('bovino', 'femea')).not.toContain('perimetro');
    expect([especieDaCategoria('cat-bovinos'), especieDaCategoria('cat-maquinas')]).toEqual(['bovino', '']);
  });
  it('trocar de espécie descarta opções que não existem na nova', () => {
    expect(trocarEspecie(touro, 'equino')).toMatchObject({ especie: 'equino', nome: ' Exemplo FIV ', sexo: 'macho' });
    expect(trocarEspecie(touro, 'equino').categoria).toBeUndefined();
  });
  it('selo só com sigla de categoria', () => {
    expect([seloDaFicha({ especie: 'bovino', categoria: 'PO' }), seloDaFicha({ especie: 'bovino', categoria: 'outra' }), seloDaFicha({ especie: 'equino', categoria: 'definitivo' }), seloDaFicha(null)]).toEqual(['PO', '', '', '']);
  });
});
