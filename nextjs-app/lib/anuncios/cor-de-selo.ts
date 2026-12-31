// Selos de categoria usam texto branco sobre a cor cadastrada no admin. Escurece
// a cor só o necessário para o texto continuar legível (contraste mínimo 4,5:1).
// Texto na própria cor sobre fundo claro (não branco) precisa de `minimo` um pouco maior.
export function corDeSelo(cor: string | null | undefined, minimo = 4.5): string | undefined {
  const hex = cor?.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return cor || undefined;
  let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminancia = () => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  while (1.05 / (luminancia() + 0.05) < minimo) rgb = rgb.map((v) => Math.floor(v * 0.94));
  return '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
}
