import { redirect } from 'next/navigation'

// Endereço do e-mail de cobrança recusada. O login só guarda o caminho (sem ?cartao=1
// nem #billing), então quem precisa entrar antes chega aqui e segue para a troca.
export default function TrocarCartaoPage() {
  redirect('/painel?cartao=1')
}
