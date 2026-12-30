const p = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Arquivo de agenda (.ics) com alerta 30 min antes. */
export function criarIcs(e: { id: string; titulo: string; inicio: Date; fim?: Date; url: string }): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tauze Class//Leiloes//PT', 'BEGIN:VEVENT',
    `UID:${e.id}@tauzeclass.com.br`, `DTSTAMP:${p(new Date())}`, `DTSTART:${p(e.inicio)}`,
    `DTEND:${p(e.fim ?? new Date(e.inicio.getTime() + 4 * 3600000))}`,
    `SUMMARY:${esc(e.titulo)}`, `DESCRIPTION:${esc(e.url)}`, `URL:${e.url}`,
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.titulo)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

export function baixarIcs(e: Parameters<typeof criarIcs>[0]) {
  const url = URL.createObjectURL(new Blob([criarIcs(e)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'leilao.ics';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
