'use client'

import { useState, type InputHTMLAttributes, type Ref } from 'react'
import { lerValorDigitado } from '@/lib/anuncios/valor-digitado'

interface CampoValorProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'prefix'> {
  value: string | number | null | undefined
  /** Recebe o valor numérico em texto ("85000", "1500.5") ou ''. */
  onValueChange: (valor: string) => void
  prefix?: string
  /** Centavos sempre visíveis fora da edição. */
  centavosFixos?: boolean
  ref?: Ref<HTMLInputElement>
}

const vazio = (v: CampoValorProps['value']) => v === null || v === undefined || v === ''

/**
 * Campo de dinheiro. Enquanto a pessoa digita, o texto fica como ela escreveu;
 * ao sair do campo aparece formatado. Formatar a cada tecla lia o ponto de
 * "85.000,00" como vírgula e gravava R$ 85,00.
 */
export function CampoValor({ value, onValueChange, prefix = '', centavosFixos = true, onFocus, onBlur, ref, ...resto }: CampoValorProps) {
  const [texto, setTexto] = useState<string | null>(null)

  const formatado = vazio(value) || !Number.isFinite(Number(value)) ? '' : prefix + Number(value).toLocaleString('pt-BR', {
    minimumFractionDigits: centavosFixos || !Number.isInteger(Number(value)) ? 2 : 0,
    maximumFractionDigits: 2,
  })
  // Valor trocado por fora durante a edição (limpar filtros, por exemplo) vence o texto.
  const lido = texto === null ? '' : lerValorDigitado(texto)
  const emDia = texto !== null && (lido === '' ? vazio(value) : !vazio(value) && Number(lido) === Number(value))

  return (
    <input
      {...resto}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      maxLength={20}
      value={emDia ? texto : formatado}
      onFocus={e => {
        setTexto(vazio(value) ? '' : String(value).replace('.', ','))
        onFocus?.(e)
      }}
      onChange={e => {
        setTexto(e.target.value)
        onValueChange(lerValorDigitado(e.target.value))
      }}
      onBlur={e => {
        setTexto(null)
        onBlur?.(e)
      }}
    />
  )
}
