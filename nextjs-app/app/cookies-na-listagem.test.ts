import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// O aviso de cookies some enquanto há janela aberta (body:has([aria-modal="true"])). A gaveta de
// filtros fica no HTML mesmo fechada: marcada como janela, escondia o aviso em toda a listagem.
it('a gaveta de filtros fechada não conta como janela aberta', () => {
  const s = readFileSync('components/ads/AdsSidebar.tsx', 'utf8')
  expect(s).toContain('aria-modal={mobileOpen || undefined}')
  expect(s).not.toContain('aria-modal="true"')
})
