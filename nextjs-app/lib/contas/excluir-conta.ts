import type { createAdminClient } from '@/lib/supabase-admin'
import { comMiniaturas } from '@/lib/anuncios/ad-image-variants'
import { pararCobranca } from './parar-cobranca'

type Admin = ReturnType<typeof createAdminClient>
type Arquivos = Record<string, Set<string>>

export const MOTIVOS: Record<string, string> = {
  conta_de_administrador: 'Conta de administrador não pode ser excluída por aqui.',
  conta_nao_encontrada: 'Conta não encontrada.',
  assinatura_em_curso: 'A conta ainda tem assinatura em curso. Cancele em Assinaturas e tente de novo.',
  compra_em_andamento: 'Há uma compra sendo processada nesta conta. Aguarde 15 minutos e tente de novo.',
  denuncia_em_analise: 'Há denúncia pendente contra um anúncio desta conta. Decida em Denúncias antes de excluir, para a prova não se perder.',
  venceu_leilao_recente: 'A pessoa deu o maior lance em um leilão encerrado há pouco, e a leiloeira ainda pode precisar do contato. Tente de novo 7 dias depois do aviso ao vencedor.',
  maior_lance_em_leilao_ao_vivo: 'A pessoa tem o maior lance em um leilão ao vivo. Aguarde o encerramento.',
}

/** Caminho do arquivo dentro do balde, só se o endereço for do nosso Storage. */
export function caminhoNoBalde(url: string | null | undefined, balde: string): string | null {
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${balde}/`
  return url?.startsWith(base) ? decodeURIComponent(url.slice(base.length).split('?')[0]) : null
}

/** Tudo o que está nas pastas da pessoa. A pasta leva o id dela, então não pega arquivo alheio. */
async function listarPasta(admin: Admin, balde: string, pasta: string, saida: Set<string>, nivel = 0): Promise<void> {
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await admin.storage.from(balde).list(pasta, { limit: 100, offset })
    if (error) throw new Error(`${balde}/${pasta}: ${error.message}`)
    for (const o of data || []) {
      const caminho = `${pasta}/${o.name}`
      if (o.id) saida.add(caminho)
      else if (nivel < 2) await listarPasta(admin, balde, caminho, saida, nivel + 1)
    }
    if (!data || data.length < 100) return
  }
}

/**
 * Exclui a conta a pedido da pessoa (LGPD): para a cobrança, apaga os dados pessoais no
 * banco (anonimizar_conta) e depois os arquivos. O que a lei manda guardar fica sem nome.
 * Pode ser repetida: se um arquivo não saiu, chamar de novo tenta outra vez.
 */
export async function excluirConta(admin: Admin, userId: string): Promise<{ ok: true; arquivos: number; arquivosFalharam: boolean } | { ok: false; status: number; erro: string; motivo?: string }> {
  const { data: segredos, error: lerErr } = await admin.from('user_secrets').select('id, is_admin').eq('id', userId).maybeSingle()
  if (lerErr) return { ok: false, status: 500, erro: 'Não foi possível ler a conta. Tente de novo.' }
  if (!segredos) return { ok: false, status: 404, erro: MOTIVOS.conta_nao_encontrada }
  if (segredos.is_admin) return { ok: false, status: 403, erro: MOTIVOS.conta_de_administrador, motivo: 'conta_de_administrador' }

  // As fotos dos anúncios têm de ser lidas antes de os anúncios sumirem.
  const arquivos: Arquivos = { 'ad-images': new Set(), 'ad-videos': new Set(), avatars: new Set(), 'profile-banners': new Set(), 'kyc-docs': new Set() }
  for (const tabela of ['ads', 'ads_archive'] as const) {
    const { data, error } = await admin.from(tabela).select('images, video_url').eq('user_id', userId).limit(1000)
    if (error) return { ok: false, status: 500, erro: 'Não foi possível ler os anúncios da conta. Tente de novo.' }
    for (const a of data || []) {
      const fotos = ((a.images || []) as string[]).map(u => caminhoNoBalde(u, 'ad-images')).filter((p): p is string => !!p && p.startsWith(`${userId}/`))
      for (const f of comMiniaturas(fotos)) arquivos['ad-images'].add(f)
      const video = caminhoNoBalde(a.video_url as string | null, 'ad-videos')
      if (video?.includes(`/${userId}/`)) arquivos['ad-videos'].add(video)
    }
  }

  // Antes de mexer na cobrança: um impedimento descoberto depois deixava a pessoa sem plano e com a conta.
  const { data: impedimento, error: impErr } = await admin.rpc('impedimento_exclusao', { p_user_id: userId })
  if (impErr) {
    console.error('[excluir-conta] impedimento_exclusao:', impErr.message)
    return { ok: false, status: 500, erro: 'Não foi possível conferir a conta. Nada foi alterado; tente de novo.' }
  }
  if (impedimento) return { ok: false, status: 409, erro: MOTIVOS[impedimento as string] ?? 'A conta não pode ser excluída agora.', motivo: impedimento as string }

  const cobranca = await pararCobranca(admin, [userId])
  if (cobranca.falhas.length) return { ok: false, status: 502, erro: 'Não foi possível cancelar a cobrança no gateway. Nada foi apagado; tente de novo.' }

  const { error } = await admin.rpc('anonimizar_conta', { p_user_id: userId })
  if (error) {
    const motivo = Object.keys(MOTIVOS).find(m => error.message.includes(m))
    if (!motivo) console.error('[excluir-conta] anonimizar_conta:', error.message)
    return { ok: false, status: motivo ? 409 : 500, erro: motivo ? MOTIVOS[motivo] : 'Não foi possível excluir a conta. Tente de novo.', motivo }
  }

  let apagados = 0, falhou = false
  for (const [balde, caminhos] of Object.entries(arquivos)) {
    try {
      await listarPasta(admin, balde, balde === 'ad-videos' ? `draft/${userId}` : userId, caminhos)
      const lista = [...caminhos]
      for (let i = 0; i < lista.length; i += 100) {
        const { error: e } = await admin.storage.from(balde).remove(lista.slice(i, i + 100))
        if (e) throw new Error(`${balde}: ${e.message}`)
      }
      apagados += lista.length
    } catch (err) {
      falhou = true
      console.error('[excluir-conta] arquivos não apagados:', err instanceof Error ? err.message : err)
    }
  }
  return { ok: true, arquivos: apagados, arquivosFalharam: falhou }
}
