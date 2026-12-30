import { normalizeCountry } from '@/lib/local/geo-utils'

// Código do país e quantidade de dígitos do celular salvo sem ele.
const PAISES: Record<string, { codigo: string; digitos: number[] }> = {
  Brasil: { codigo: '55', digitos: [10, 11] },
  // O WhatsApp da Argentina exige o 9 entre o código do país e o de área.
  Argentina: { codigo: '549', digitos: [10] },
  Uruguai: { codigo: '598', digitos: [8] },
  Paraguai: { codigo: '595', digitos: [9] },
  'Bolívia': { codigo: '591', digitos: [8] },
}

/**
 * Número pronto para wa.me, ou null quando não dá para usar. Celular salvo sem
 * o código do país abria a conversa com um número de outro país.
 */
export function telefoneParaWhatsApp(telefone: string, paisInformado: string | null | undefined): string | null {
  // Metade dos perfis guarda a sigla ("BR") em vez do nome.
  const pais = normalizeCountry(paisInformado) ?? paisInformado
  let numero = telefone.replace(/\D/g, '').replace(/^0+/, '')
  const regra = PAISES[pais || '']
  const jaInternacional = pais !== 'Brasil' && telefone.trim().startsWith('+')
  if (regra && !jaInternacional && regra.digitos.includes(numero.length)) numero = regra.codigo + numero
  return numero.length >= 10 && numero.length <= 15 ? numero : null
}

/** Número digitado sem dizer o país: vale o Brasil, a não ser que comece com "+". */
export const whatsappDigitado = (telefone: string): string | null =>
  telefoneParaWhatsApp(telefone, telefone.trim().startsWith('+') ? null : 'Brasil')

/** Mesma regra do cadastro: de 8 a 15 dígitos e, no Brasil, com DDD. */
export function telefoneValido(telefone: string, pais: string | null | undefined): boolean {
  const digitos = telefone.replace(/\D/g, '').length
  return digitos >= (normalizeCountry(pais) === 'Brasil' ? 10 : 8) && digitos <= 15
}
