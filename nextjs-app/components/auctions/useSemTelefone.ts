import { useEffect, useState } from 'react'
import { getSupabase } from '@/lib/supabase'

/** O banco recusa lance de quem não tem telefone (mesma regra de place_lot_bid_atomic): avisa antes de escolher o valor. */
export function useSemTelefone(userId?: string): boolean {
  const [sem, setSem] = useState(false)
  useEffect(() => {
    if (!userId) return
    let vivo = true
    const conferir = async () => {
      const { data, error } = await getSupabase().from('user_secrets').select('phone_whatsapp').eq('id', userId).maybeSingle()
      if (vivo && !error && data) setSem((data.phone_whatsapp ?? '').replace(/\D/g, '').length < 8)
    }
    conferir().catch(() => {}) // sem resposta, o banco ainda confere no lance
    return () => { vivo = false }
  }, [userId])
  return sem
}
