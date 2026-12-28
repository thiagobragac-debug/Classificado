import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { sessaoComDuasEtapas, destinoAdmin } from './admin-mfa'

const cliente = (getClaims: () => Promise<unknown>) => ({ auth: { getClaims } }) as never

describe('sessaoComDuasEtapas', () => {
  it('só aceita aal2', async () => {
    expect(await sessaoComDuasEtapas(cliente(async () => ({ data: { claims: { aal: 'aal2' } } })))).toBe(true)
    expect(await sessaoComDuasEtapas(cliente(async () => ({ data: { claims: { aal: 'aal1' } } })))).toBe(false)
    expect(await sessaoComDuasEtapas(cliente(async () => ({ data: null })))).toBe(false)
    expect(await sessaoComDuasEtapas(cliente(async () => { throw new Error('rede') }))).toBe(false)
  })
})

describe('destinoAdmin', () => {
  it('mantém páginas do admin e recusa o resto', () => {
    expect(destinoAdmin('/admin/leiloes?x=1')).toBe('/admin/leiloes?x=1')
    for (const ruim of ['//evil.com', '/administrador', '/admin/../painel', 'https://evil.com/admin', '/admin\\evil', undefined, ['/admin']]) {
      expect(destinoAdmin(ruim)).toBe('/admin')
    }
  })
})

describe('rotas /api/admin', () => {
  it('toda rota que confere is_admin exige também as duas etapas', () => {
    const raiz = join(import.meta.dirname, '..', '..', 'app', 'api', 'admin')
    const rotas = readdirSync(raiz, { recursive: true }).map(String).filter((f) => f.endsWith('route.ts'))
    expect(rotas.length).toBeGreaterThanOrEqual(17)
    for (const rota of rotas) {
      expect(readFileSync(join(raiz, rota), 'utf8'), rota).toContain('!caller?.is_admin || !(await sessaoComDuasEtapas(supabase))')
    }
  })
})
