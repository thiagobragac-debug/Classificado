import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase-server'
import { sessaoComDuasEtapas, destinoAdmin, ROTA_MFA_ADMIN } from '@/lib/seguranca/admin-mfa'
import VerificacaoAdminClient from './VerificacaoAdminClient'

export const metadata: Metadata = {
  title: 'Verificação em duas etapas',
  robots: { index: false, follow: false },
}

// Etapa obrigatória entre o login e o painel de admin: quem ainda não tem
// autenticador cadastra um; quem tem digita o código. O painel e as rotas
// /api/admin conferem o resultado no servidor (lib/seguranca/admin-mfa.ts).
export default async function VerificacaoAdminPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const destino = destinoAdmin((await searchParams).next)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    redirect(`/login?redirectTo=${encodeURIComponent(`${ROTA_MFA_ADMIN}?next=${encodeURIComponent(destino)}`)}`)
  }

  const { data: secrets } = await supabase.from('user_secrets').select('is_admin').eq('id', user.id).single()
  if (!secrets?.is_admin) redirect('/')
  if (await sessaoComDuasEtapas(supabase)) redirect(destino)

  return <VerificacaoAdminClient destino={destino} />
}
