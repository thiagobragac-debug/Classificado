import { afterEach, describe, expect, it, vi } from 'vitest'
import { acharCidade, carregarCidades } from './cidades-br'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const responder = (dados: unknown, ok = true) => { const f = vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => dados })); vi.stubGlobal('fetch', f); return f }

describe('carregarCidades', () => {
  it('lê a lista uma vez por estado, em ordem', async () => {
    const f = responder([{ 'municipio-nome': 'Uberaba' }, { 'municipio-nome': 'Águas Formosas' }])
    expect(await carregarCidades('Minas Gerais')).toEqual(['Águas Formosas', 'Uberaba'])
    await carregarCidades('Minas Gerais')
    expect(f).toHaveBeenCalledTimes(1)
    expect((f.mock.calls as unknown[][])[0][0]).toContain('/estados/MG/')
  })
  it('falha devolve null e tenta de novo depois', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    responder(null, false)
    expect(await carregarCidades('Bahia')).toBeNull()
    responder([{ 'municipio-nome': 'Barreiras' }])
    expect(await carregarCidades('Bahia')).toEqual(['Barreiras'])
  })
  it('fora do Brasil não consulta nada', async () => {
    const f = responder([])
    expect([await carregarCidades('Tucumán'), await carregarCidades('')]).toEqual([null, null])
    expect(f).not.toHaveBeenCalled()
  })
})

it('acharCidade ignora acento, maiúscula e hífen, e recusa cidade de outro estado', () => {
  const mt = ['Cuiabá', "Conquista D'Oeste", 'Ji-Paraná']
  expect([' cuiaba ', "conquista d'oeste", 'ji parana', 'Uberaba', ''].map(c => acharCidade(mt, c))).toEqual(['Cuiabá', "Conquista D'Oeste", 'Ji-Paraná', null, null])
})
