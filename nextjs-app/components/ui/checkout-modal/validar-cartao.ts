const TEXTOS = {
  pt: {
    numero: 'Confira o número do cartão: parece faltar ou sobrar um dígito.',
    mes: 'O mês de validade vai de 01 a 12.',
    ano: 'Confira o ano de validade do cartão.',
    vencido: 'Este cartão está vencido. Confira a validade ou use outro cartão.',
    cvv: 'O CVV tem 3 ou 4 números.',
  },
  es: {
    numero: 'Revisa el número de la tarjeta: parece faltar o sobrar un dígito.',
    mes: 'El mes de vencimiento va de 01 a 12.',
    ano: 'Revisa el año de vencimiento de la tarjeta.',
    vencido: 'Esta tarjeta está vencida. Revisa el vencimiento o usa otra tarjeta.',
    cvv: 'El CVV tiene 3 o 4 números.',
  },
} as const

/** Aceita "30" e "2030". */
export function anoDoCartao(ano: string): number {
  const n = /^\d+$/.test(ano.trim()) ? Number(ano) : NaN
  return n < 100 ? 2000 + n : n
}

function digitoConfere(numero: string): boolean {
  let soma = 0
  for (let i = 0; i < numero.length; i++) {
    let d = Number(numero[numero.length - 1 - i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    soma += d
  }
  return soma % 10 === 0
}

/** Erros de digitação que dá para apontar antes de chamar a operadora. Vazio quando está tudo certo. */
export function erroNoCartao(c: { numero: string; mes: string; ano: string; cvv: string }, lang: 'pt' | 'es', hoje = new Date()): string {
  const t = TEXTOS[lang]
  const numero = c.numero.replace(/[\s.-]/g, '')
  if (!/^\d{13,19}$/.test(numero) || !digitoConfere(numero)) return t.numero
  const mes = /^\d{1,2}$/.test(c.mes.trim()) ? Number(c.mes) : 0
  if (mes < 1 || mes > 12) return t.mes
  const ano = anoDoCartao(c.ano)
  if (!ano || ano > hoje.getFullYear() + 30) return t.ano
  if (ano * 12 + mes < hoje.getFullYear() * 12 + hoje.getMonth() + 1) return t.vencido
  if (!/^\d{3,4}$/.test(c.cvv.trim())) return t.cvv
  return ''
}
