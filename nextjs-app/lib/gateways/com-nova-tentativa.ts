// Até 3 tentativas para escritas que não podem ser refeitas pelo reenvio do
// gateway (a assinatura já mudou quando elas rodam).
export async function comNovaTentativa<T extends { error: unknown }>(op: () => PromiseLike<T>): Promise<T> {
  let r = await op()
  for (let i = 1; i < 3 && r.error; i++) {
    await new Promise(res => setTimeout(res, 300 * i))
    r = await op()
  }
  return r
}
