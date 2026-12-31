import { describe, it, expect } from 'vitest'
import { consultaAmpla, consultaDeBusca, corrigirBusca } from './busca-texto'

describe('consultaDeBusca', () => {
  it('ignora acentos e maiúsculas', () => {
    expect(consultaDeBusca('Égua')).toBe('egua')
    expect(consultaDeBusca('sêmen')).toBe(consultaDeBusca('SEMEN'))
  })
  it('busca singular e plural de -ão', () => {
    expect(consultaDeBusca('ração')).toBe('(racao | racoes)')
    expect(consultaDeBusca('caminhões')).toBe('(caminhoes | caminhao)')
  })
  it('exige todas as palavras', () => {
    expect(consultaDeBusca('fazenda goiás')).toBe('fazenda & goias')
  })
  it('não deixa passar operadores nem quebra com lixo', () => {
    expect(consultaDeBusca("a' | !b:* <-> (c")).toBe('a & b & c')
    expect(consultaDeBusca('()&|!')).toBe('')
  })
  it('entende termos do campo em espanhol, no singular e no plural', () => {
    expect(consultaDeBusca('yegua')).toBe('(yegua | egua)')
    expect(consultaDeBusca('Yeguas')).toBe('(yeguas | egua)')
    expect(consultaDeBusca('camiones')).toBe('(camiones | caminhao | caminhoes)')
    expect(consultaDeBusca('peces')).toBe('(peces | peixe)')
    expect(consultaDeBusca('Semilla de maíz')).toBe('(semilla | semente) & de & (maiz | milho)')
  })
  it('ignora palavras de ligação, menos quando são o único termo', () => {
    expect(consultaDeBusca('caballo con montura')).toBe('(caballo | cavalo) & montura')
    expect(consultaDeBusca('lã')).toBe('la')
  })
  it('entende nomes diferentes da mesma coisa e grafia errada de marca', () => {
    for (const p of ['camionete', 'Caminhonetes', 'pick-up', 'picape', 'camioneta']) expect(consultaDeBusca(p)).toContain('caminhonete')
    expect(consultaDeBusca('trator jon dere')).toBe('trator & (jon | john) & (dere | deere)')
  })
  it('busca ampla: basta uma palavra, com o final aproximado', () => {
    expect(consultaAmpla('colheitadera azul 2020')).toContain('colheitad:*')
    expect(consultaAmpla('trator azul')).toBe('trato:* | azul')
    expect(consultaAmpla('de 2020')).toBe('')
    expect(consultaAmpla("a' | !b:* <-> (")).toBe('')
  })
  it('não confunde nomes de propriedades do JavaScript com termos', () => {
    expect(consultaDeBusca('constructor')).toBe('constructor')
  })
})

describe('corrigirBusca', () => {
  it.each([
    ['tratro', 'trator'], ['tratro massey', 'trator massey'], ['neloer', 'nelore'], ['novilah', 'novilha'], ['cavlao', 'cavalo'],
    ['colheitadiera', 'colheitadeira'], ['fazneda', 'fazenda'], ['vaka', 'vaca'], ['vakas', 'vaca'],
  ])('%s vira %s', (errado, certo) => expect(corrigirBusca(errado)).toBe(certo))
  it.each(['trator', 'tratores', 'nelore', 'yeguas', 'égua', 'boi', 'bois', 'vacas', 'mula', 'xyzwk', 'mf290', "a' | !b:*"])('%s fica como está', t => expect(corrigirBusca(t)).toBeNull())
})
