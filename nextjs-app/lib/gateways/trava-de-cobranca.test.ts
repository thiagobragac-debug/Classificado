import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { travarCobranca } from './trava-de-cobranca'

interface Linha { id: string; created_at: string }
let linhas: Linha[]
let erro: { code?: string; message: string } | null
const banco = () => ({
  from: () => {
    const filtros: ((l: Linha) => boolean)[] = []
    const q = {
      insert: async (l: Linha) => {
        if (erro) return { error: erro }
        if (linhas.some(x => x.id === l.id)) return { error: { code: '23505', message: 'dup' } }
        linhas.push(l)
        return { error: null }
      },
      delete: () => q,
      eq: (c: keyof Linha, v: string) => { filtros.push(l => l[c] === v); return q },
      lt: (c: keyof Linha, v: string) => { filtros.push(l => l[c] < v); return q },
      select: () => q,
      then: (ok: (r: unknown) => unknown) => {
        const saem = linhas.filter(l => filtros.every(f => f(l)))
        linhas = linhas.filter(l => !saem.includes(l))
        return Promise.resolve({ data: saem, error: null }).then(ok)
      },
    }
    return q
  },
}) as unknown as Parameters<typeof travarCobranca>[0]

beforeEach(() => { linhas = []; erro = null; vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

it('uma operação por pessoa; a segunda é recusada até a primeira soltar', async () => {
  const soltar = await travarCobranca(banco(), 'a')
  expect(soltar).not.toBeNull()
  expect(await travarCobranca(banco(), 'a')).toBeNull()
  expect(await travarCobranca(banco(), 'b')).not.toBeNull()
  await soltar!()
  expect(await travarCobranca(banco(), 'a')).not.toBeNull()
})

it('o servidor caiu no meio: a trava vence em 5 minutos, e a antiga não solta a nova', async () => {
  const antiga = await travarCobranca(banco(), 'a')
  vi.setSystemTime(Date.now() + 4 * 60000)
  expect(await travarCobranca(banco(), 'a')).toBeNull()
  vi.setSystemTime(Date.now() + 2 * 60000)
  expect(await travarCobranca(banco(), 'a')).not.toBeNull()
  await antiga!()
  expect(await travarCobranca(banco(), 'a')).toBeNull()
})

it('com espera, aguarda a outra terminar', async () => {
  const soltar = await travarCobranca(banco(), 'a')
  const segunda = travarCobranca(banco(), 'a', 8000)
  await vi.advanceTimersByTimeAsync(1000)
  await soltar!()
  await vi.advanceTimersByTimeAsync(1000)
  expect(await segunda).not.toBeNull()
})

it('banco fora do ar: lança, porque sem trava nada pode ser cobrado', async () => {
  erro = { message: 'timeout' }
  await expect(travarCobranca(banco(), 'a')).rejects.toThrow('timeout')
})
