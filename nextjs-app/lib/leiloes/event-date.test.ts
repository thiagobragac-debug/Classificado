import { describe, it, expect } from 'vitest';
import { parseEventDate, eventoEncerrado, compararAgenda, ultimoDiaDoEvento, dataDoEvento } from './event-date';

// Cobertura de regressão pros bugs documentados nos comentários de event-date.ts — nenhum destes tinha
// teste automatizado antes: cada um só foi descoberto ao vivo, em produção ou em "teste de estresse
// final", e nada impedia uma mudança futura na regex de reintroduzir o mesmo bug sem ninguém notar.

describe('parseEventDate', () => {
  it('parseia data ISO diretamente (auction_events.date)', () => {
    const t = parseEventDate('2026-09-15T19:00:00+00:00');
    expect(new Date(t).toISOString()).toBe('2026-09-15T19:00:00.000Z');
  });

  it('devolve NaN pra string vazia ou sem dia+mês reconhecível', () => {
    expect(parseEventDate('')).toBeNaN();
    expect(parseEventDate('Local a definir')).toBeNaN();
    expect(parseEventDate('em breve')).toBeNaN();
  });

  it('devolve NaN quando o mês não é reconhecido (typo/idioma diferente)', () => {
    expect(parseEventDate('12 de Xyzembro 2026')).toBeNaN();
  });

  // Com \D+ (greedy) o regex casava "ril" em vez de "Abril" e quebrava a extração do mês.
  it('extrai o mês corretamente mesmo com conectivo "de" antes do nome (não cai no bug do \\D+ guloso)', () => {
    const t = parseEventDate('28 de Abril a 06 de Maio', 0);
    const d = new Date(t);
    expect(d.getMonth()).toBe(3); // Abril = índice 3
    expect(d.getDate()).toBe(28); // pega o PRIMEIRO dia do intervalo
  });

  // Intervalo "D1 a D2 de Mês" (mesmo mês pros dois lados) escolhia o dia de FIM em vez do de INÍCIO,
  // porque \D*? não atravessa dígito e o regex genérico recuava até o segundo número. Regressão direta
  // desse achado.
  it('intervalo "D1 a D2 de Mês" (mesmo mês) pega o dia de INÍCIO, não o de fim', () => {
    const t = parseEventDate('15 a 18 de Agosto', 0);
    const d = new Date(t);
    expect(d.getMonth()).toBe(7); // Agosto = índice 7
    expect(d.getDate()).toBe(15); // não 18
  });

  it('intervalo com hífen ("D1 - D2 de Mês") também pega o dia de início', () => {
    const t = parseEventDate('2 - 6 fev 2026', 0);
    const d = new Date(t);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(1); // fev = índice 1
    expect(d.getDate()).toBe(2);
  });

  it('usa o ano explícito no texto quando presente, mesmo que pareça passado', () => {
    const now = new Date(2026, 8, 26).getTime(); // 26/set/2026
    const t = parseEventDate('10 de Janeiro 2026', now);
    const d = new Date(t);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(10);
  });

  // Heurística de virada de ano: sem ano explícito, uma data "passada" há
  // mais de 180 dias é tratada como sendo do ano SEGUINTE (ex.: em setembro,
  // "10 de Janeiro" sem ano é o Janeiro que vem, não o de 8 meses atrás).
  it('sem ano explícito, assume o ano seguinte quando a data já passou há mais de 180 dias', () => {
    const now = new Date(2026, 8, 26).getTime(); // 26/set/2026
    const t = parseEventDate('10 de Janeiro', now);
    const d = new Date(t);
    expect(d.getFullYear()).toBe(2027);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(10);
  });

  it('sem ano explícito, mantém o ano corrente quando a data ainda não passou (ou passou há pouco)', () => {
    const now = new Date(2026, 8, 26).getTime(); // 26/set/2026
    const t = parseEventDate('30 de Setembro', now);
    const d = new Date(t);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(8);
    expect(d.getDate()).toBe(30);
  });

  it('é case-insensitive pro nome do mês', () => {
    const t1 = parseEventDate('12 DE NOVEMBRO 2026', 0);
    const t2 = parseEventDate('12 de novembro 2026', 0);
    expect(t1).toBe(t2);
    expect(new Date(t1).getMonth()).toBe(10);
  });
});

describe('fuso e encerramento', () => {
  const dia = (s: string) => new Date(parseEventDate(s)).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  it('mostra em Brasília o dia escrito, qualquer que seja o fuso do servidor', () => {
    expect(new Date(parseEventDate('12 de Novembro 2026')).toISOString()).toBe('2026-11-12T03:00:00.000Z');
    expect(dia('28 abr - 2 mai 2026')).toBe('28/04/2026');
    expect(dia('2 - 6 fev 2026')).toBe('02/02/2026');
  });
  const em = (iso: string) => new Date(iso).getTime();
  it.each([['28 abr - 2 mai 2026', '2026-05-02T20:00:00-03:00', '2026-05-03T00:01:00-03:00'], ['15 a 18 de Agosto', '2026-08-18T23:00:00-03:00', '2026-08-19T00:01:00-03:00'], ['30 ago - 7 set 2026', '2026-09-07T12:00:00-03:00', '2026-09-08T00:01:00-03:00'], ['28 dez - 3 jan 2027', '2027-01-03T12:00:00-03:00', '2027-01-04T00:01:00-03:00']])('%s só encerra depois do último dia', (d, durante, depois) => {
    expect(eventoEncerrado(d, em(durante))).toBe(false);
    expect(eventoEncerrado(d, em(depois))).toBe(true);
  });
  it('leilão ao vivo não aparece como encerrado', () => {
    expect(eventoEncerrado('2026-09-15T19:00:00Z', em('2026-09-15T20:00:00Z'), 'live')).toBe(false);
    expect(eventoEncerrado('2026-09-15T19:00:00Z', em('2026-09-18T20:00:00Z'), 'closed')).toBe(true);
    expect(eventoEncerrado('em breve')).toBe(false);
  });
});

describe('compararAgenda', () => {
  it('põe o ao vivo primeiro e o resto pela data mais próxima', () => {
    const agora = new Date('2026-12-27T12:00:00Z').getTime();
    const lista = [
      { id: 'leilao 2030', date: '2030-12-07T23:00:00Z', status: 'scheduled' },
      { id: 'feira 2027', date: '1 - 5 fev 2027' },
      { id: 'ao vivo com data distante', date: '2030-12-14T23:00:00Z', status: 'live' },
    ];
    expect(lista.sort((a, b) => compararAgenda(a, b, agora)).map(x => x.id))
      .toEqual(['ao vivo com data distante', 'feira 2027', 'leilao 2030']);
  });
});

describe('intervalos com ano', () => {
  const agora = Date.UTC(2026, 11, 30);
  const dia = (t: number) => new Date(t).toISOString().slice(0, 10);
  it.each([
    ['30 ago 2027 a 7 set 2027', '2027-08-30', '2027-09-07'],
    ['29 dez - 3 jan 2027', '2026-12-29', '2027-01-03'],
    ['29 dez 2026 a 3 jan 2027', '2026-12-29', '2027-01-03'],
    ['28 de Abril a 06 de Maio de 2027', '2027-04-28', '2027-05-06'],
    ['25 abr - 3 mai 2026', '2026-04-25', '2026-05-03'],
    ['15 a 18 de Agosto de 2027', '2027-08-15', '2027-08-18'],
    ['12 de Novembro de 2027', '2027-11-12', '2027-11-12'],
    ['28 dez a 4 jan', '2026-12-28', '2027-01-04'],
  ])('%s', (texto, inicio, fim) => {
    expect([dia(parseEventDate(texto, agora)), dia(ultimoDiaDoEvento(texto, agora))]).toEqual([inicio, fim]);
  });
});

describe('formatos que o admin pode digitar', () => {
  const br = (t: number) => (isNaN(t) ? 'não reconhecida' : new Date(t - 3 * 3600000).toISOString().slice(0, 10));
  const em = (d: string) => Date.parse(`${d}T15:00:00Z`);
  it.each([
    ['01/03/2027', '2027-03-01', '2027-03-01'],
    ['13/03/2027', '2027-03-13', '2027-03-13'],
    ['13 a 15/03/2027', '2027-03-13', '2027-03-15'],
    ['28/12/2026 a 04/01/2027', '2026-12-28', '2027-01-04'],
    ['10, 11 e 12 de março de 2027', '2027-03-10', '2027-03-12'],
    ['10 e 11 de março', '2027-03-10', '2027-03-11'],
    ['8 - 12 mar 2027', '2027-03-08', '2027-03-12'],
    ['28 abr - 2 mai 2026', '2026-04-28', '2026-05-02'],
    ['29 dez - 3 jan 2027', '2026-12-29', '2027-01-03'],
    ['13/13/2027', 'não reconhecida', 'não reconhecida'],
  ])('%s', (texto, inicio, fim) => {
    const agora = em('2026-12-31');
    expect([br(parseEventDate(texto, agora)), br(ultimoDiaDoEvento(texto, agora))]).toEqual([inicio, fim]);
  });
  it('sem ano, em janeiro: o evento que atravessou a virada ainda é o deste fim de ano', () => {
    const v = '28 dez a 4 jan';
    expect([br(parseEventDate(v, em('2027-01-02'))), eventoEncerrado(v, em('2027-01-02')), eventoEncerrado(v, em('2027-01-06'))]).toEqual(['2026-12-28', false, true]);
    expect(br(parseEventDate(v, em('2026-12-20')))).toBe('2026-12-28');
    expect(br(parseEventDate('15 de agosto', em('2027-01-02')))).toBe('2027-08-15');
    expect(br(parseEventDate('12 de janeiro', em('2026-12-20')))).toBe('2027-01-12');
  });
});

describe('dataDoEvento', () => {
  it.each([
    ['30 ago - 7 set 2026', '30 ago - 7 sept 2026'],
    ['28 de Abril a 06 de Maio', '28 de Abril a 06 de mayo'],
    ['10, 11 e 12 de Março de 2027', '10, 11 y 12 de marzo de 2027'],
    ['1 - 5 fev 2027', '1 - 5 feb 2027'],
  ])('%s em espanhol', (pt, es) => {
    expect(dataDoEvento(pt, 'es')).toBe(es);
    expect(dataDoEvento(pt, 'pt')).toBe(pt);
  });
});
