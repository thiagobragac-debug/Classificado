'use client'

import { Toggle } from '../campos'

export default function AbaRecursos({ getBool, setBool }: {
  getBool: (key: string) => boolean
  setBool: (key: string, value: boolean) => void
}) {
  return (
    <div className="cfg-fields">
      <p className="cfg-section-title">⚙️ Funcionalidades do Portal</p>

      <Toggle
        checked={getBool('promo_primeiro_ciclo_ativo')}
        onChange={v => setBool('promo_primeiro_ciclo_ativo', v)}
        label="Promoção: 50% OFF no primeiro ciclo"
        description="Produtor PRO e Premium ficam com 50% de desconto no 1º mês (ou 1º ano, se anual) — o preço volta ao normal automaticamente depois. Quem já assinou com a promoção ativa continua com o reajuste garantido mesmo se você desligar isto depois."
      />
    </div>
  )
}
