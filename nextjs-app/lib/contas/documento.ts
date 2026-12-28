/** Confere os dígitos verificadores de CPF (11) ou CNPJ (14). Aceita pontuação. */
export function documentoValido(valor: unknown): boolean {
  const d = String(valor ?? '').replace(/\D/g, '')
  if (/^(\d)\1*$/.test(d)) return false

  const digito = (base: string, pesos: number[]) => {
    const resto = pesos.reduce((soma, peso, i) => soma + Number(base[i]) * peso, 0) % 11
    return resto < 2 ? 0 : 11 - resto
  }
  const seq = (de: number, ate: number) => Array.from({ length: de - ate + 1 }, (_, i) => de - i)

  if (d.length === 11) {
    return digito(d, seq(10, 2)) === Number(d[9]) && digito(d, seq(11, 2)) === Number(d[10])
  }
  if (d.length === 14) {
    return digito(d, [...seq(5, 2), ...seq(9, 2)]) === Number(d[12])
      && digito(d, [...seq(6, 2), ...seq(9, 2)]) === Number(d[13])
  }
  return false
}
