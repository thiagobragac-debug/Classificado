// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { gravarConsentimento } from '@/lib/seguranca/cookie-consent'
import { ajustarRegiaoAoConsentimento, detectLocation } from './useGeoLocation'

const CHAVE = 'user_loc_v9_pt'
const guardado = JSON.stringify({ ts: Date.now(), loc: { city: 'Uberaba', state: 'Minas Gerais', country: 'Brasil' } })
const limpar = (nome: string) => { document.cookie = `${nome}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT` }

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); limpar('tc_cookies'); limpar('user_geo_v1')
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ city: 'Goiânia', state: 'Goiás', country: 'Brasil' }) })))
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const detectar = async () => { const p = detectLocation('pt'); await vi.advanceTimersByTimeAsync(7000); return p }

it('sem o aceite, a região vale só para a aba e o que estava guardado some', async () => {
  localStorage.setItem(CHAVE, guardado)
  document.cookie = 'user_geo_v1=x; Path=/'
  ajustarRegiaoAoConsentimento()
  expect(localStorage.getItem(CHAVE)).toBeNull()
  expect((await detectar())?.city).toBe('Goiânia')
  expect(sessionStorage.getItem(CHAVE)).toContain('Goiânia')
  expect(localStorage.getItem(CHAVE)).toBeNull()
  expect(document.cookie).not.toContain('user_geo_v1')
})
it('quem aceita passa a ter a região desta visita guardada', () => {
  sessionStorage.setItem(CHAVE, guardado)
  gravarConsentimento('todos')
  ajustarRegiaoAoConsentimento()
  expect(localStorage.getItem(CHAVE)).toBe(guardado)
  expect(sessionStorage.getItem(CHAVE)).toBeNull()
})
it('com o aceite, a detecção grava no aparelho e no cookie', async () => {
  gravarConsentimento('todos')
  await detectar()
  expect(localStorage.getItem(CHAVE)).toContain('Goiânia')
  expect(document.cookie).toContain('user_geo_v1')
})
it('só os necessários não grava cookie de região', async () => {
  gravarConsentimento('essenciais')
  await detectar()
  expect(document.cookie).not.toContain('user_geo_v1')
})
