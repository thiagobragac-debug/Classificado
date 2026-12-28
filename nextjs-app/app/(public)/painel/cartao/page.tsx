import { redirect } from 'next/navigation'
import { getLocale } from '@/lib/idioma/locale-server'

// Endereço do e-mail de cobrança recusada. O login só guarda o caminho (sem ?cartao=1
// nem #billing), então quem precisa entrar antes chega aqui e segue para a troca.
export default async function TrocarCartaoPage() {
  redirect((await getLocale()) === 'es' ? '/es/painel?cartao=1' : '/painel?cartao=1')
}
