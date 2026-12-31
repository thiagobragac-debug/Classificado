const MESES: Record<string, number> = {
  jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5,
  jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11,
};

// 0h em Brasília. new Date(ano, mes, dia) usava o fuso do servidor (UTC no
// Render) e a agenda mostrava um dia a menos: 12 de Novembro virava 11.
const meiaNoiteBrasilia = (ano: number, mes: number, dia: number) => Date.UTC(ano, mes, dia, 3);

// Extraído de app/(public)/eventos/page.tsx (2026-08-25) para ser
// compartilhado com EventCard.tsx — antes existiam 2 regexes independentes
// pra achar dia+mês num texto livre (um pra ordenação aqui, outro mais
// simples só pro badge do card), e eles foram divergindo: o do card não
// pulava conectivos ("de", "a") antes do nome do mês, então "12 de
// Novembro" virava badge "12 DE" em vez de "12 NOV". Uma função só, usada
// nos dois lugares, evita esse tipo de bug voltar a acontecer.
export function parseEventDate(dateStr: string, now: number = Date.now()): number {
  const iso = dataIso(dateStr);
  if (!isNaN(iso)) return iso;
  const texto = porExtenso(dateStr);

  // \D*? (não-greedy) é essencial aqui: com \D+ (greedy) o backtracking do
  // regex casava "ril" em vez de "Abril" pra datas tipo "28 de Abril a 06
  // de Maio" (a busca greedy consome tudo e recua de trás pra frente até
  // achar 3+ letras, o que pode acertar o MEIO da palavra do mês em vez do
  // início).
  //
  // Intervalo "D1 a D2 de Mês" (mesmo mês pros dois lados, ex. "15 a 18 de Agosto") escolhia o dia
  // ERRADO — \D*? não atravessa dígito nenhum (a classe \D exclui dígitos), então partindo de "15" ele
  // nunca alcança "Agosto" sem passar por "18" no meio; o regex então recua e casa a busca inteira a
  // partir de "18" em vez de "15", produzindo o dia de FIM em vez do de INÍCIO. Tenta primeiro um
  // padrão específico de intervalo (2 números separados por "a"/"-"/"à" antes do nome do mês),
  // capturando o PRIMEIRO número — só cai no padrão genérico de data única quando esse não bate (ex.:
  // "28 de Abril a 06 de Maio", que já funciona certo porque cada lado tem seu próprio mês adjacente,
  // sem dígito no meio do caminho). A lista ("10, 11 e 12 de Março") segue a mesma regra: vale o
  // primeiro número.
  const rangeMatch = texto.match(/(?:^|\D)(\d{1,2})(?!\d)(?:\s*(?:,|-|–|a|à|e|y|al)\s*\d{1,2}(?!\d))+\D*?([a-zA-Zç]{3,})/i);
  const match = rangeMatch || texto.match(/(?:^|\D)(\d{1,2})(?!\d)\D*?([a-zA-Zç]{3,})/i);
  if (!match) {
    const mes = soMesEAno(texto);
    return mes ? meiaNoiteBrasilia(mes.ano, mes.mes, 1) : NaN;
  }
  const day = parseInt(match[1], 10);
  const monthKey = match[2].toLowerCase().slice(0, 3);
  const month = MESES[monthKey];
  if (month === undefined || day < 1 || day > 31) return NaN;

  // O ano escrito logo depois do início é o dele; um só, no fim, é o do ÚLTIMO dia ("29 dez - 3 jan 2027").
  const yearMatch = texto.match(/\b(20\d{2})\b/);
  const fim = ultimoDiaEMes(texto);
  const viraOAno = !!fim && fim.indice > match.index! && fim.mes < month;
  if (yearMatch) {
    const ano = parseInt(yearMatch[1], 10);
    return meiaNoiteBrasilia(viraOAno && fim.indice < yearMatch.index! ? ano - 1 : ano, month, day);
  }

  // Sem ano no texto: em janeiro, "28 dez a 4 jan" ainda é o de poucos dias atrás; em
  // dezembro, "12 de Janeiro" é o que vem.
  const anoAtual = new Date(now).getFullYear();
  const fimDoAnterior = meiaNoiteBrasilia(viraOAno ? anoAtual : anoAtual - 1, fim?.mes ?? month, fim?.dia ?? day);
  if (fimDoAnterior >= now - 30 * 86400000) return meiaNoiteBrasilia(anoAtual - 1, month, day);
  const parsed = meiaNoiteBrasilia(anoAtual, month, day);
  return parsed < now - 180 * 86400000 ? meiaNoiteBrasilia(anoAtual + 1, month, day) : parsed;
}

/** Data e hora de leilão ("2027-03-01T19:00:00Z"). Nada mais: new Date("01/03/2027") lê 3 de janeiro. */
export const dataIso = (s: string): number => (/^\s*\d{4}-\d{2}-\d{2}/.test(s) ? new Date(s).getTime() : NaN);

const EM_ESPANHOL: Record<string, string> = {
  janeiro: 'enero', fevereiro: 'febrero', março: 'marzo', maio: 'mayo', junho: 'junio', julho: 'julio',
  setembro: 'septiembre', outubro: 'octubre', novembro: 'noviembre', dezembro: 'diciembre',
  jan: 'ene', fev: 'feb', mai: 'may', set: 'sept', out: 'oct', dez: 'dic', e: 'y',
};

/** Data de feira (texto livre em português) para mostrar: "30 ago - 7 set 2026" vira "30 ago - 7 sept 2026" em espanhol. */
export const dataDoEvento = (texto: string, lang: string): string =>
  lang === 'es' ? texto.replace(/[a-zà-ÿ]+/gi, p => EM_ESPANHOL[p.toLowerCase()] ?? p) : texto;

/** "Março 2027", sem dia: o mês inteiro. */
function soMesEAno(texto: string): { mes: number; ano: number } | null {
  const m = texto.match(/^\s*([a-zç]{3,})\.?(?:\s+de)?\s+(20\d{2})\s*$/i);
  const mes = m ? MESES[m[1].toLowerCase().slice(0, 3)] : undefined;
  return mes === undefined ? null : { mes, ano: parseInt(m![2], 10) };
}

/** "13 a 15/03/2027" (ou "/27") -> "13 a 15 mar 2027". Mês que não existe fica como está (data não reconhecida). */
const porExtenso = (s: string) => s.replace(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?!\d)/g, (tudo, dia, mes, ano) => {
  const nome = Object.keys(MESES)[Number(mes) - 1];
  return nome ? `${dia} ${nome}${ano ? ` ${ano.length === 2 ? `20${ano}` : ano}` : ''}` : tudo;
});

/** Último "dia + mês" do texto, com o ano escrito depois dele. */
function ultimoDiaEMes(dateStr: string): { dia: number; mes: number; ano: number | null; indice: number } | null {
  const m = [...dateStr.matchAll(/(?:^|\D)(\d{1,2})(?!\d)\D*?([a-zA-Zç]{3,})/gi)]
    .filter(x => MESES[x[2].toLowerCase().slice(0, 3)] !== undefined)
    .at(-1);
  if (!m) return null;
  const ano = dateStr.slice(m.index + m[0].length).match(/\b(20\d{2})\b/);
  return { dia: parseInt(m[1], 10), mes: MESES[m[2].toLowerCase().slice(0, 3)], ano: ano ? parseInt(ano[1], 10) : null, indice: m.index };
}

/** Meia-noite (Brasília) do ÚLTIMO dia do evento; igual ao início quando é um dia só. */
export function ultimoDiaDoEvento(dateStr: string, now: number = Date.now()): number {
  const inicio = parseEventDate(dateStr, now);
  if (isNaN(inicio) || !isNaN(dataIso(dateStr))) return inicio;
  const ultimo = ultimoDiaEMes(porExtenso(dateStr));
  if (!ultimo) {
    const mes = soMesEAno(dateStr);
    return mes ? meiaNoiteBrasilia(mes.ano, mes.mes + 1, 0) : inicio;
  }
  const { dia, mes } = ultimo;
  const ano = ultimo.ano ?? new Date(inicio).getUTCFullYear();
  const fim = meiaNoiteBrasilia(ano, mes, dia);
  return fim < inicio ? meiaNoiteBrasilia(ano + 1, mes, dia) : fim;
}

/** Datas de início e fim para o dado estruturado (schema.org). */
export function periodoIso(dateStr: string, now: number = Date.now()): { inicio: string; fim: string } | null {
  const inicio = parseEventDate(dateStr, now);
  if (isNaN(inicio)) return null;
  const dataComHora = !isNaN(dataIso(dateStr));
  // Leilão (data e hora): 4 h. Feira: até o fim do último dia.
  const fim = dataComHora ? inicio + 4 * 3600000 : ultimoDiaDoEvento(dateStr, now) + 86400000 - 1000;
  return { inicio: new Date(inicio).toISOString(), fim: new Date(fim).toISOString() };
}

/**
 * Se o evento já terminou. Feiras (texto livre) valem até o fim do último dia do
 * intervalo; leilões (data ISO) terminam pelo status, então um 'live' nunca é passado.
 * Data que não dá para interpretar não é tratada como passada.
 */
export function eventoEncerrado(dateStr: string, now: number = Date.now(), status?: string): boolean {
  if (status === 'live') return false;
  const inicio = parseEventDate(dateStr, now);
  if (isNaN(inicio)) return false;
  if (!isNaN(dataIso(dateStr))) return inicio < now;

  return ultimoDiaDoEvento(dateStr, now) + 86400000 <= now;
}

/** Ordem da agenda: o que está ao vivo primeiro, depois a data mais próxima. */
export function compararAgenda(a: { date: string; status?: string }, b: { date: string; status?: string }, now: number = Date.now()): number {
  const vivo = Number(b.status === 'live') - Number(a.status === 'live');
  if (vivo !== 0) return vivo;
  const inicio = (d: string) => {
    const t = parseEventDate(d, now);
    return isNaN(t) ? now + 86400000 : t;
  };
  return inicio(a.date) - inicio(b.date);
}
