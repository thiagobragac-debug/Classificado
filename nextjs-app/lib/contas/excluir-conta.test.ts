import { beforeEach, describe, expect, it, vi } from 'vitest'

const U = '11111111-1111-4111-8111-111111111111'
const e = vi.hoisted(() => ({ admin: false, falhasCobranca: [] as string[], erroRpc: null as null | { message: string }, impedimento: null as string | null, passos: [] as string[], removidos: [] as string[], storageFora: false }))
vi.mock('./parar-cobranca', () => ({ pararCobranca: async () => { e.passos.push('cobranca'); return { canceladas: 0, falhas: e.falhasCobranca } } }))

import { excluirConta } from './excluir-conta'

const BASE = 'https://x.supabase.co'
const foto = (p: string) => `${BASE}/storage/v1/object/public/ad-images/${p}`
const admin: any = {
  from: (t: string) => {
    const q: any = { select: () => q, eq: () => q,
      maybeSingle: async () => ({ data: { id: U, is_admin: e.admin }, error: null }),
      limit: async () => ({ data: t === 'ads' ? [{ images: [foto(`${U}/draft/a.webp`), foto('demo/de-outro.webp')], video_url: null }] : [], error: null }) }
    return q
  },
  rpc: async (n: string) => { if (n === 'impedimento_exclusao') return { data: e.impedimento, error: null }; e.passos.push('banco'); return { error: e.erroRpc } },
  storage: { from: (b: string) => ({
    list: async (pasta: string) => ({ data: b === 'kyc-docs' && pasta === U ? [{ id: '1', name: 'rg.jpg' }] : [], error: null }),
    remove: async (l: string[]) => { if (e.storageFora) return { error: { message: 'fora' } }; e.passos.push('arquivos'); e.removidos.push(...l.map(p => `${b}/${p}`)); return { error: null } },
  }) },
}
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE
  Object.assign(e, { admin: false, falhasCobranca: [], erroRpc: null, impedimento: null, passos: [], removidos: [], storageFora: false })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('exclusão de conta', () => {
  it('para a cobrança, limpa o banco e só depois apaga os arquivos da pessoa', async () => {
    expect(await excluirConta(admin, U)).toMatchObject({ ok: true, arquivosFalharam: false })
    expect(e.passos.slice(0, 2)).toEqual(['cobranca', 'banco'])
    expect(e.removidos).toContain(`ad-images/${U}/draft/a.webp`)
    expect(e.removidos).toContain(`kyc-docs/${U}/rg.jpg`)
    expect(e.removidos.some(r => r.includes('de-outro'))).toBe(false)
  })
  it('cobrança que não pôde ser cancelada interrompe tudo', async () => {
    e.falhasCobranca = ['s1']
    expect(await excluirConta(admin, U)).toMatchObject({ ok: false, status: 502 })
    expect(e.passos).toEqual(['cobranca'])
  })
  it('recusa do banco vira explicação e não apaga arquivo', async () => {
    e.erroRpc = { message: 'maior_lance_em_leilao_ao_vivo' }
    expect(await excluirConta(admin, U)).toMatchObject({ ok: false, status: 409, erro: expect.stringContaining('leilão ao vivo') })
    expect(e.removidos).toEqual([])
  })
  it('impedimento é visto antes de mexer na cobrança', async () => {
    e.impedimento = 'venceu_leilao_recente'
    expect(await excluirConta(admin, U)).toMatchObject({ ok: false, status: 409, erro: expect.stringContaining('leiloeira') })
    expect(e.passos).toEqual([])
  })
  it('administrador não é tocado', async () => {
    e.admin = true
    expect(await excluirConta(admin, U)).toMatchObject({ ok: false, status: 403 })
    expect(e.passos).toEqual([])
  })
  it('arquivo que não saiu é avisado', async () => {
    e.storageFora = true
    expect(await excluirConta(admin, U)).toMatchObject({ ok: true, arquivosFalharam: true })
  })
})
