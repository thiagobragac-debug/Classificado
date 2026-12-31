import { describe, expect, it } from 'vitest'
import { alvosDoRegistro, detalhesDoRegistro, nomeDaAcao } from './registro-acoes'

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222'
const texto = (action: string, details: Record<string, unknown>) => detalhesDoRegistro({ action, details }).map(d => `${d.campo}: ${d.valor}`)

describe('registro de ações em português', () => {
  it('dá nome às ações do site, às mudanças do banco e às que não conhece', () => {
    expect(nomeDaAcao('block_user')).toBe('Bloqueou conta')
    expect(nomeDaAcao('ads.update')).toBe('Alterou anúncio')
    expect(nomeDaAcao('seller_reviews.delete')).toBe('Apagou avaliação de vendedor')
    expect(nomeDaAcao('acao_nova')).toBe('acao nova')
    expect(nomeDaAcao('tabela_nova.insert')).toBe('Criou registro de tabela_nova')
  })
  it('mudança do banco mostra antes e depois; criação e exclusão, só o que valia', () => {
    expect(texto('ads.update', { status: ['active', 'rejected'], price: ['100', null], fts: ["'a':1", "'b':1"] })).toEqual(['Situação: Ativo → Recusado', 'Preço: 100 → (vazio)'])
    expect(texto('coupons.insert', { code: [null, 'AGRO10'] })).toEqual(['Código: AGRO10'])
    expect(texto('seller_reviews.delete', { rating: ['1', null] })).toEqual(['Nota: 1'])
  })
  it('nunca mostra segredo, nem quando o valor vier aberto', () => {
    const saida = texto('api_keys.update', { secret_hash: '***', webhook_token: ['abc123', 'def456'] }).concat(texto('update_x', { pagarme_api_key: 'sk_1', cpf_cnpj: '12345678900', extra: { password: 'p4ss' } }), texto('platform_settings.update', { value: '***' })).join(' | ')
    expect(saida).not.toMatch(/abc123|def456|sk_1|12345678900|p4ss|\*\*\*/)
    expect(saida).toContain('Valor: alterado (valor não exibido)')
  })
  it('detalhes livres viram texto, sem chaves nem aspas de código', () => {
    expect(texto('update_platform_settings', { keys: [{ key: 'site_name', secret: false }, { key: 'pagarme_api_key', secret: true }] })).toEqual(['Configurações salvas: site_name, pagarme_api_key'])
    expect(texto('block_user', { userIds: [A], cobranca: { canceladas: 1, falhas: [] } })).toEqual(['Cobrança: Assinaturas canceladas: 1; Assinaturas que não foram canceladas: nenhum'])
    expect(texto('report_revert', { adId: A })).toEqual(['Anúncio: código 11111111'])
    expect(texto('ads.update', { images: ['["a.webp"]', '["a.webp", "b.webp"]'] })).toEqual(['Fotos: a.webp → a.webp, b.webp'])
    // O banco corta em 200 letras: a lista chega incompleta.
    expect(texto('ads.update', { images: ['[]', '["a.webp", "b.we'] })[0]).toBe('Fotos: nenhum → a.webp, b.we…')
    expect(detalhesDoRegistro({ action: 'x', details: null })).toEqual([])
  })
  it('acha de quem é o alvo, inclusive quando são vários', () => {
    expect(alvosDoRegistro({ target_type: 'user', target_id: `${A},${B}` })).toEqual({ tabela: 'profiles', ids: [A, B] })
    expect(alvosDoRegistro({ target_type: 'platform_settings', target_id: 'site_name' })).toBeNull()
    expect(alvosDoRegistro({ target_type: 'user', target_id: null })).toBeNull()
  })
})
