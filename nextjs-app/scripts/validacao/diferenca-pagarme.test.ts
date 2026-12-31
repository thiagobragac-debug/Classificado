// Subida de plano contra a API de TESTE da Pagar.me (sem banco e sem dinheiro real).
// Só roda com o arquivo de chaves: ENV_FILE=<.env com PAGARME_SANDBOX_API_KEY> npx vitest run scripts/validacao/diferenca-pagarme
import { afterAll, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pagarmeAdapter } from '@/lib/gateways/pagarme'

const arquivo = process.env.ENV_FILE
const chave = arquivo ? (readFileSync(arquivo, 'utf8').match(/^PAGARME_SANDBOX_API_KEY=(.*)$/m)?.[1] || '').trim().replace(/^"|"$/g, '') : ''
if (arquivo && !chave.startsWith('sk_test_')) throw new Error('ABORTADO: a chave não é de teste')

const api = async (caminho: string, method = 'GET', body?: unknown) => {
  const r = await fetch(`https://api.pagar.me/core/v5/${caminho}`, { method, headers: { authorization: 'Basic ' + Buffer.from(chave + ':').toString('base64'), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: r.status, json: await r.json().catch(() => null) }
}
const segredo = 'u:s'
const a = pagarmeAdapter(chave)
const criadas: string[] = []
const pro = { id: 'p', name: 'Produtor PRO', price: 79, billingCycle: 'monthly' as const }
const assinar = async (numero: string) => {
  const r = await a.createSubscription(pro, { id: 'u', email: `teste-${crypto.randomUUID().slice(0, 8)}@example.com`, name: 'Teste Descartavel' }, {
    method: 'card', doc: '52998224725', phone: '11999999999',
    creditCard: { number: numero, holderName: 'TESTE SUITE', expMonth: '12', expYear: '2031', cvv: '123' },
    billingAddress: { cep: '01310100', street: 'Av Paulista', number: '1000', neighborhood: 'Bela Vista', city: 'Sao Paulo', state: 'SP' },
  }, crypto.randomUUID())
  criadas.push(r.gatewaySubscriptionId!)
  return r.gatewaySubscriptionId!
}
const pedidos = async (id: string) => (await api(`orders?code=dif_${id}&size=30`)).json.data as any[]

describe.skipIf(!arquivo).concurrent('Pagar.me de teste: diferença de plano', () => {
  afterAll(async () => { for (const id of criadas) console.log('limpeza', (await api(`subscriptions/${id}`, 'DELETE')).status) })

  it('cobra uma vez, troca o preço, e a desistência devolve as duas cobranças', async () => {
    const id = await assinar('4000000000000010')
    const antes = (await api(`subscriptions/${id}`)).json
    const k = crypto.randomUUID()
    await a.cobrarDiferenca!(id, 35, 'Diferença para o plano Premium', k, 'Premium|monthly')
    // Mesma chave de novo: não pode cobrar outra vez.
    await a.cobrarDiferenca!(id, 35, 'Diferença para o plano Premium', k, 'Premium|monthly')
    let l = await pedidos(id)
    expect(l.map(p => [p.code, p.status, p.amount, p.charges?.length])).toEqual([[`dif_${id}`, 'paid', 3500, 1]])
    // Se a resposta se perder, a compra seguinte reencontra a diferença já paga e não cobra outra vez.
    expect(await a.diferencasPagas!(id)).toEqual([{ chave: k, destino: 'Premium|monthly', valor: 35 }])

    await a.updateSubscriptionPlan!(id, { ...pro, id: 'm', name: 'Premium', price: 149 }, true, k)
    const depois = (await api(`subscriptions/${id}`)).json
    expect([depois.items[0].pricing_scheme.price, depois.next_billing_at, depois.status]).toEqual([14900, antes.next_billing_at, 'active'])

    // Os avisos desse pedido avulso não podem mexer em assinatura nenhuma.
    const auth = { authorization: 'Basic ' + Buffer.from(segredo).toString('base64') }
    for (const type of ['charge.paid', 'order.paid', 'charge.refunded', 'charge.payment_failed']) {
      const data = type === 'order.paid' ? l[0] : l[0].charges[0]
      const ev: any = await a.validateWebhook(JSON.stringify({ id: 'hook_' + type, type, created_at: new Date().toISOString(), data }), auth as any, segredo)
      // O estorno só avisa a equipe: o plano menor continua pago.
      expect([type, ev.type]).toEqual([type, type === 'charge.refunded' ? 'difference.refunded' : 'unknown'])
    }

    // Nos primeiros segundos a Pagar.me responde "Valor inválido para estorno"; a rota de
    // desistência trata como falha e pede para tentar de novo.
    await new Promise(r => setTimeout(r, 15000))
    expect(await a.devolverPagamento!(id)).toBe('devolvido')
    l = await pedidos(id)
    const fatura = (await api(`invoices?subscription_id=${id}&size=30`)).json.data[0]
    expect([l[0].charges[0].status, fatura.charge.status]).toEqual(['canceled', 'canceled'])
    expect(await a.diferencasPagas!(id)).toEqual([]) // devolvida não vale como paga
    // Repetir a desistência não quebra.
    await a.devolverPagamento!(id)
  }, 60000)

  it('cobrança recusada no cartão salvo: erro de recusa e nada pago', async () => {
    const id = await assinar('4000000000000010')
    const s = (await api(`subscriptions/${id}`)).json
    // Sem telefone no cadastro a cobrança volta HTTP 200 com situação 'failed', como numa recusa.
    await api(`customers/${s.customer.id}`, 'PUT', { name: s.customer.name, email: s.customer.email, type: 'individual', document: '52998224725', document_type: 'CPF', phones: {} })
    const erro = await a.cobrarDiferenca!(id, 35, 'Diferença', crypto.randomUUID(), 'Premium|monthly').then(() => null, e => e)
    expect(erro?.declined).toBe(true)
    expect((await pedidos(id)).filter(p => p.status === 'paid')).toEqual([])
    expect(await a.diferencasPagas!(id)).toEqual([])
  }, 60000)
})
