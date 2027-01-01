import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GoogleIdentityUnavailable, signInWithGooglePrompt } from './google-identity'

const prompt = vi.fn()
const initialize = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', 'cliente')
})
afterEach(() => vi.unstubAllGlobals())

it('sem FedCM (iPhone, Safari, Firefox) não abre o seletor: a janela dele ficaria em branco', async () => {
  vi.stubGlobal('window', { google: { accounts: { id: { initialize, prompt } } } })
  await expect(signInWithGooglePrompt()).rejects.toBeInstanceOf(GoogleIdentityUnavailable)
  expect(initialize).not.toHaveBeenCalled()
  expect(prompt).not.toHaveBeenCalled()
})

it('com FedCM continua usando o seletor dentro da página', async () => {
  vi.stubGlobal('window', { IdentityCredential: class {}, google: { accounts: { id: { initialize, prompt } } } })
  prompt.mockImplementation(() => initialize.mock.calls[0][0].callback({ credential: 'token' }))
  await expect(signInWithGooglePrompt()).resolves.toMatchObject({ idToken: 'token' })
})
