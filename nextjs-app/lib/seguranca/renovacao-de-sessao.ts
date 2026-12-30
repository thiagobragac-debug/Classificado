import { createClient } from '@supabase/supabase-js'
import { combineChunks, stringFromBase64URL } from '@supabase/ssr'
import { SUPABASE_ANON, SUPABASE_URL } from '@/lib/supabase'
import { dentroDoLimiteFallback } from '@/lib/seguranca/rate-limit-fallback'

// O Supabase limita a renovação de sessão por endereço, contando também os pedidos
// inválidos. Quando quem renova é o servidor, todos os visitantes dividem o mesmo
// endereço: uma pessoa com cookies falsos gastava a cota de todos, e a recusa apagava a
// sessão de quem voltava ao site. Aqui só passa quem prova que já teve uma sessão, e
// cada conta tem a própria cota.
const JANELA_S = 300
const POR_CONTA = 12
/** Sessões sem assinatura conferível (chave de assinatura trocada, por exemplo): cota única e pequena. */
const SEM_PROVA = 20

type Cookie = { name: string; value: string }

async function tokenDoCookie(cookies: Cookie[]): Promise<string | null> {
  const base = cookies.map(c => c.name.replace(/\.\d+$/, '')).find(n => /^sb-.+-auth-token$/.test(n))
  if (!base) return null
  try {
    const bruto = await combineChunks(base, n => cookies.find(c => c.name === n)?.value ?? null)
    if (!bruto) return null
    const sessao = JSON.parse(bruto.startsWith('base64-') ? stringFromBase64URL(bruto.slice(7)) : bruto)
    return typeof sessao?.access_token === 'string' ? sessao.access_token : null
  } catch {
    return null
  }
}

async function contaComprovada(token: string | null): Promise<string | null> {
  if (!token) return null
  try {
    const { data } = await createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
      .auth.getClaims(token, { allowExpired: true })
    return data?.claims.sub ?? null
  } catch {
    return null
  }
}

/**
 * `fetch` para os clientes do Supabase que rodam no servidor com o cookie do visitante.
 * Se `adiada()` for verdadeira, a renovação não aconteceu por causa de limite: a sessão
 * não morreu e os cookies NÃO podem ser apagados.
 */
export function vigiarRenovacao(lerCookies: () => Cookie[]) {
  let adiada = false
  const recusar = () => {
    adiada = true
    // 429 e não 5xx: com 5xx a biblioteca insiste por até 30 s e a página fica parada.
    return new Response(JSON.stringify({ error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }), {
      status: 429, headers: { 'content-type': 'application/json' },
    })
  }
  const buscar: typeof fetch = async (alvo, init) => {
    const url = alvo instanceof Request ? alvo.url : String(alvo)
    if (!url.includes('/auth/v1/token?grant_type=refresh_token')) return fetch(alvo, init)
    const conta = await contaComprovada(await tokenDoCookie(lerCookies()))
    const permitido = await dentroDoLimiteFallback({
      bucket: conta ? `renovar_${conta}` : 'renovar_sem_prova',
      limit: conta ? POR_CONTA : SEM_PROVA,
      windowSeconds: JANELA_S,
      logPrefix: 'renovar-sessao',
    })
    if (!permitido) return recusar()
    const resposta = await fetch(alvo, init)
    return resposta.status === 429 ? recusar() : resposta
  }
  return { fetch: buscar, adiada: () => adiada }
}
