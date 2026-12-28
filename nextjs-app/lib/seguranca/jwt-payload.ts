// Lê o conteúdo (payload) de um JWT. O token usa base64url: o atob() direto
// lança erro quando aparecem "-" ou "_", o que acontece com parte dos nomes
// acentuados (ex.: "João"). Não confere assinatura: não usar para autorizar.
export function lerPayloadJwt(token: string | null | undefined): Record<string, unknown> | null {
  const parte = token?.split('.')[1]
  if (!parte) return null
  try {
    const binario = atob(parte.replace(/-/g, '+').replace(/_/g, '/'))
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(binario, (c) => c.charCodeAt(0))))
  } catch {
    return null
  }
}

export function sessaoDoJwt(token: string | null | undefined): string | null {
  const id = lerPayloadJwt(token)?.session_id
  return typeof id === 'string' && id ? id : null
}
