export interface CupomAplicado {
  code: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  discount_value_usd?: number | null
}
