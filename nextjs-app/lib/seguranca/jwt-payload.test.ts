import { describe, expect, it } from 'vitest'
import { lerPayloadJwt, sessaoDoJwt } from './jwt-payload'

const jwt = (dados: object) => `x.${Buffer.from(JSON.stringify(dados)).toString('base64url')}.y`

describe('lerPayloadJwt', () => {
  it('lê nomes acentuados em qualquer posição do token', () => {
    let comCaractereEspecial = 0
    for (const nome of ['João', 'Seu João', 'José Antônio', 'Conceição', 'Ñandú', 'Maria', '¿Qué?', '🐂'])
      for (let folga = 0; folga < 3; folga++) {
        const token = jwt({ x: 'a'.repeat(folga), session_id: 'sessao-1', user_metadata: { name: nome } })
        if (/[-_]/.test(token)) comCaractereEspecial++
        expect(sessaoDoJwt(token)).toBe('sessao-1')
        expect(lerPayloadJwt(token)?.user_metadata).toEqual({ name: nome })
      }
    expect(comCaractereEspecial).toBeGreaterThan(0)
  })

  it('devolve null para token ausente, quebrado ou sem sessão', () => {
    for (const t of [undefined, null, '', 'abc', 'a.%%%.c']) expect(lerPayloadJwt(t)).toBeNull()
    expect(sessaoDoJwt(jwt({ sub: '1' }))).toBeNull()
  })
})
