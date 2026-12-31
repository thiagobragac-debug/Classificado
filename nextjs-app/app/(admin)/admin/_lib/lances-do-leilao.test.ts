import { expect, it } from 'vitest'
import { avisoDeLances } from './lances-do-leilao'

const banco = (r: object) => ({ from: () => ({ select: () => ({ in: async () => r }) }) }) as never
it.each([
  [{ data: [], count: 0, error: null }, 'Ninguém deu lance ainda.'],
  [{ data: [{ user_id: 'a' }], count: 1, error: null }, 'Já há 1 lance de 1 pessoa, que será avisada por e-mail do cancelamento.'],
  [{ data: [{ user_id: 'a' }, { user_id: 'a' }, { user_id: 'b' }], count: 3, error: null }, 'Já há 3 lances de 2 pessoas, que serão avisadas por e-mail do cancelamento.'],
  [{ data: [{ user_id: 'a' }, { user_id: 'b' }], count: 1500, error: null }, 'Já há 1.500 lances de pelo menos 2 pessoas, que serão avisadas por e-mail do cancelamento.'],
  [{ data: null, count: null, error: { message: 'x' } }, 'Não foi possível contar os lances agora. Quem já deu lance será avisado por e-mail.'],
])('%o', async (resposta, frase) => expect(await avisoDeLances(banco(resposta), ['l1'])).toBe(frase))
