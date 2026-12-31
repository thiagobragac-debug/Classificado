// Desistência contra a API de TESTE da Stripe (sem banco e sem dinheiro real).
// Só roda com o arquivo de chaves: ENV_FILE=<.env com STRIPE_SECRET_KEY=sk_test_...> npx vitest run scripts/validacao/devolucao-stripe
import { afterAll, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { stripeAdapter } from '@/lib/gateways/stripe'

const arquivo = process.env.ENV_FILE
const chave = arquivo ? (readFileSync(arquivo, 'utf8').match(/^STRIPE_SECRET_KEY=(.*)$/m)?.[1] || '').trim().replace(/^"|"$/g, '') : ''
if (arquivo && !chave.startsWith('sk_test_')) throw new Error('ABORTADO: a chave não é de teste')

const api = async (caminho: string, method = 'GET', corpo?: Record<string, string>) => {
  const r = await fetch(`https://api.stripe.com/v1/${caminho}`, { method, headers: { authorization: `Bearer ${chave}`, 'content-type': 'application/x-www-form-urlencoded' }, ...(corpo ? { body: new URLSearchParams(corpo).toString() } : {}) })
  const j = await r.json()
  if (!r.ok) throw new Error(`${method} ${caminho.split('?')[0]}: HTTP ${r.status} ${j?.error?.code || ''} ${j?.error?.message || ''}`)
  return j
}
const a = stripeAdapter(chave)
const DIA = 86400
const mensal = { id: 'p', name: 'Produtor PRO', price: 79, billingCycle: 'monthly' as const, currency: 'BRL' }
const anual = { ...mensal, price: 758.4, billingCycle: 'annual' as const }
const relogios: string[] = [], clientes: string[] = []
const faturas = async (sub: string) => (await api(`invoices?subscription=${sub}&limit=20`)).data as any[]
const devolvido = async (cliente: string) => ((await api(`charges?customer=${cliente}&limit=20`)).data as any[]).filter(c => c.paid).map(c => [c.amount, c.amount_refunded]).sort((x, y) => x[0] - y[0])

describe.skipIf(!arquivo).concurrent('Stripe de teste: desistência', () => {
  afterAll(async () => {
    for (const id of relogios) await api(`test_helpers/test_clocks/${id}`, 'DELETE')
    for (const id of clientes) await api(`customers/${id}`, 'DELETE')
    console.log('limpeza', relogios.length, 'relogios e', clientes.length, 'clientes')
  })

  it('assinatura nova: devolve tudo, uma vez só', async () => {
    const r = await a.createSubscription(mensal, { id: 'u', email: `teste-${crypto.randomUUID().slice(0, 8)}@example.com`, name: 'Teste Descartavel' }, { method: 'card', gatewayToken: 'pm_card_visa' }, crypto.randomUUID())
    clientes.push(r.gatewayCustomerId!)
    expect(await a.devolverPagamento!(r.gatewaySubscriptionId!)).toBe('devolvido')
    expect(await a.devolverPagamento!(r.gatewaySubscriptionId!)).toBe('devolvido')
    expect(await devolvido(r.gatewayCustomerId!)).toEqual([[7900, 7900]])
    await a.cancelSubscription(r.gatewaySubscriptionId!)
    expect((await api(`subscriptions/${r.gatewaySubscriptionId}`)).status).toBe('canceled')
  }, 60000)

  it('mensal para anual no dia 10: devolve o pago na troca e o saldo do mensal, não os dias usados', async () => {
    const inicio = Math.floor(Date.now() / 1000)
    const relogio = await api('test_helpers/test_clocks', 'POST', { frozen_time: String(inicio) })
    relogios.push(relogio.id)
    const cliente = await api('customers', 'POST', { test_clock: relogio.id, payment_method: 'pm_card_visa', 'invoice_settings[default_payment_method]': 'pm_card_visa', email: 'teste-troca@example.com' })
    const produto = await api('products', 'POST', { name: mensal.name })
    const sub = await api('subscriptions', 'POST', { customer: cliente.id, 'items[0][price_data][currency]': 'brl', 'items[0][price_data][product]': produto.id, 'items[0][price_data][recurring][interval]': 'month', 'items[0][price_data][unit_amount]': '7900', payment_behavior: 'error_if_incomplete' })
    const agora = inicio + 10 * DIA
    await api(`test_helpers/test_clocks/${relogio.id}/advance`, 'POST', { frozen_time: String(agora) })
    let estado = await api(`test_helpers/test_clocks/${relogio.id}`)
    for (let i = 0; i < 40 && (estado.status !== 'ready' || estado.frozen_time !== agora); i++) {
      await new Promise(ok => setTimeout(ok, 1500))
      estado = await api(`test_helpers/test_clocks/${relogio.id}`)
    }
    expect([estado.status, estado.frozen_time]).toEqual(['ready', agora])

    // O valor que a janela de compra mostra antes de confirmar.
    const previsto = await a.previsaoDaTroca!(sub.id, anual)
    await a.updateSubscriptionPlan!(sub.id, anual, true, crypto.randomUUID())
    const fs = await faturas(sub.id)
    const troca = fs.find(f => f.billing_reason === 'subscription_update')
    // O anual também é cobrado proporcional (até um ano do início); o desconto é a linha negativa.
    const saldo = -troca.lines.data.filter((x: any) => x.amount < 0).reduce((t: number, x: any) => t + x.amount, 0)
    console.log('troca cobrou', troca.amount_paid, 'saldo do mensal usado', saldo)
    expect(((troca.created - inicio) / DIA).toFixed(1)).toBe('10.0')
    console.log('previsto', previsto)
    expect(Math.abs(Math.round(previsto! * 100) - troca.amount_paid)).toBeLessThanOrEqual(5)
    // Cerca de 20 dos 30 dias do mensal viram desconto.
    expect(saldo).toBeGreaterThan(4800)
    expect(saldo).toBeLessThan(5700)

    const desde = new Date(agora * 1000).toISOString()
    for (let i = 0; i < 2; i++) expect(await a.devolverPagamento!(sub.id, desde)).toBe('devolvido')
    expect(await devolvido(cliente.id)).toEqual([[7900, saldo], [troca.amount_paid, troca.amount_paid]])
    await a.cancelSubscription(sub.id)
    expect((await api(`subscriptions/${sub.id}`)).status).toBe('canceled')
  }, 100000)

  it('cartão recusado não cria assinatura', async () => {
    const id = crypto.randomUUID(), email = `recusa-${id.slice(0, 8)}@example.com`
    await expect(a.createSubscription(mensal, { id: 'u', email, name: 'Teste' }, { method: 'card', gatewayToken: 'pm_card_chargeCustomerFail' }, id)).rejects.toThrow(/Stripe erro/)
    for (const c of (await api(`customers?email=${encodeURIComponent(email)}`)).data) { clientes.push(c.id); expect((await api(`subscriptions?customer=${c.id}&status=all`)).data).toEqual([]) }
  }, 60000)
})
