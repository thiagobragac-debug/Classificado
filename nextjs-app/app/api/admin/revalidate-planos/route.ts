import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase-server'
import { sessaoComDuasEtapas } from '@/lib/seguranca/admin-mfa'
import { isForbiddenOrigin } from '@/lib/seguranca/csrf-origin'
import { assinaturaConfere } from '@/lib/gateways/signature'

// BUG CORRIGIDO (achado ao vivo tentando verificar a remoção de "Suporte VIP
// 24/7" do plano Premium): admin/planos/page.tsx salva direto via
// supabase.from('plans').update(...) no cliente — não existe nenhum
// revalidatePath/revalidateTag no repo inteiro. A pagina publica /planos usa
// `next: { revalidate: 3600 }` (ISR por tempo), entao qualquer edicao de
// plano no admin ficava ate 1h sem aparecer pro publico, sem nenhum aviso.
async function exigirAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { erro: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }) }

  const { data: caller } = await supabase
    .from('user_secrets')
    .select('is_admin')
    .eq('id', user.id)
    .single()

  if (!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))) {
    return { erro: NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) }
  }
  return { erro: null }
}

export async function POST(request: Request) {
  // BUG CORRIGIDO (achado ao vivo, varredura de segurança/performance/RLS,
  // 2026-09-24): ver comentário em lib/seguranca/csrf-origin.ts. Não afeta o caminho
  // do CRON_SECRET abaixo — um caller interno (curl/script) não manda
  // header Origin, e a checagem só bloqueia quando o header EXISTE e não
  // bate com a allowlist.
  if (isForbiddenOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Permite também um caller de confiança (script interno, futuro webhook de
  // conteúdo) autenticar com o mesmo CRON_SECRET já usado pelas rotas em
  // app/api/internal/* — mesmo padrão, mesmo motivo: existem cenários
  // legítimos de mudar `plans` fora do admin (ex.: correção pontual via SQL,
  // como aconteceu ao remover "Suporte VIP 24/7" do Premium) que também
  // precisam poder disparar a revalidação, não só o clique no botão Salvar.
  const cronSecret = process.env.CRON_SECRET
  const auth = request.headers.get('authorization')
  // F72: comparação em tempo constante (mesmo helper das demais rotas /api/internal/*).
  const viaCron = !!cronSecret && assinaturaConfere(`Bearer ${cronSecret}`, auth)

  if (!viaCron) {
    const { erro } = await exigirAdmin()
    if (erro) return erro
  }

  // /es/planos é a mesma page.tsx servida via rewrite (proxy.ts) — invalida
  // os dois caminhos externos por segurança, já que o cache do Next pode
  // tratá-los como entradas distintas dependendo de como o rewrite preserva
  // o path original.
  revalidatePath('/planos')
  revalidatePath('/es/planos')

  return NextResponse.json({ success: true })
}
