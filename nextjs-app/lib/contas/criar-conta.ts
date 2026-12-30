import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { enviarConfirmacao } from '@/lib/emails/acesso-emails'
import type { Idioma } from '@/lib/emails/message-emails'

const NO_PERFIL = ['display_name', 'country', 'state', 'city'] as const
const PRIVADOS = ['phone_whatsapp', 'zip_code', 'street', 'neighborhood', 'document_number'] as const

/** Só os campos conhecidos, como texto curto: o resto do que vier é ignorado. */
export function filtrarPerfil(entrada: unknown): Record<string, string> {
  if (!entrada || typeof entrada !== 'object') return {}
  return Object.fromEntries([...NO_PERFIL, ...PRIVADOS].flatMap(k => {
    const v = (entrada as Record<string, unknown>)[k]
    return typeof v === 'string' && v.trim() && v.length <= 200 ? [[k, v.trim()]] : []
  }))
}

const parte = (perfil: Record<string, string | null>, chaves: readonly string[]) =>
  Object.fromEntries(Object.entries(perfil).filter(([k]) => chaves.includes(k)))

/**
 * Cria a conta SEM confirmar o e-mail e manda o link de confirmação pelo envio do
 * site. A conta só entra depois do link: antes, com a confirmação automática do
 * Supabase, dava para se cadastrar com o e-mail de outra pessoa.
 *
 * A senha NÃO vem do cadastro: é criada na tela que o link abre. Quem se cadastra
 * ainda não provou ser dono do e-mail; com a senha digitada aqui, bastava alguém
 * repetir o cadastro de outra pessoa para a senha dele valer depois do clique dela.
 */
export async function criarConta(admin: SupabaseClient, d: { email: string; nome: string; perfil: Record<string, string>; idioma: Idioma; destino?: string }): Promise<void> {
  const user_metadata = { name: d.nome, terms_accepted_at: new Date().toISOString() }
  const { error } = await admin.auth.admin.createUser({ email: d.email, password: senhaDescartavel(), email_confirm: false, user_metadata })
  if (error && error.code !== 'email_exists' && error.code !== 'user_already_exists') throw new Error(`conta não criada: ${error.code ?? error.message}`)

  await enviarConfirmacao(admin, d.email, d.idioma, {
    destino: d.destino,
    // Já havia cadastro sem confirmar, talvez feito por outra pessoa: a senha que
    // estiver lá deixa de valer. Trocar a senha anula os links, por isso é antes
    // de gerar o link.
    antesDoLink: async (id, nova) => {
      if (!nova) {
        const { error: e } = await admin.auth.admin.updateUserById(id, { password: senhaDescartavel(), user_metadata })
        if (e) throw new Error(`senha não atualizada: ${e.code ?? e.message}`)
      }
      await gravarPerfil(admin, id, d.nome, nova ? d.perfil : await semDivergencia(admin, id, d.perfil))
    },
    contaNova: !error,
  })
}

/** Ninguém a conhece: só ocupa o lugar até o dono do e-mail criar a dele. */
const senhaDescartavel = () => `Aa1!${randomBytes(32).toString('base64url')}`

/**
 * Dois cadastros sem confirmar com telefone, documento ou endereço diferentes: não dá
 * para saber qual é o do dono do e-mail. O que diverge fica vazio, para ele preencher
 * no perfil; senão o telefone de outra pessoa apareceria nos anúncios dele.
 */
async function semDivergencia(admin: SupabaseClient, id: string, perfil: Record<string, string>): Promise<Record<string, string | null>> {
  const { data, error } = await admin.from('user_secrets').select(PRIVADOS.join(',')).eq('id', id).maybeSingle()
  if (error) throw new Error(`cadastro anterior não lido: ${error.code}`)
  const antes = (data ?? {}) as Record<string, string | null>
  return { ...perfil, ...Object.fromEntries(PRIVADOS.map(k => [k, antes[k] && antes[k] === perfil[k] ? perfil[k] : null])) }
}

async function gravarPerfil(admin: SupabaseClient, id: string, nome: string, perfil: Record<string, string | null>) {
  // Uma falha aqui não impede a conta: a pessoa completa no perfil.
  const { error: e1 } = await admin.from('profiles').update({ name: nome, ...parte(perfil, NO_PERFIL) }).eq('id', id)
  if (e1) console.error('[cadastro] perfil não gravado:', e1.code)
  const privados = parte(perfil, PRIVADOS)
  if (!Object.keys(privados).length) return
  const { error: e2 } = await admin.from('user_secrets').update(privados).eq('id', id)
  if (e2?.code === '23505') {
    // Documento de outra conta: fica para o perfil, onde a recusa é explicada.
    const { document_number: _, ...semDocumento } = privados
    if (Object.keys(semDocumento).length) await admin.from('user_secrets').update(semDocumento).eq('id', id)
  } else if (e2) console.error('[cadastro] dados privados não gravados:', e2.code)
}
