// Achados da revisão de 31/12/2026 sobre cobrança, troca e cancelamento.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
const h = vi.hoisted(()=>({ u:'u1' as string, falha:0, db:{} as any, erroSelect:'' as string, settings:{} as any, quota:[] as any[], pais:'BR', criadas:[] as any[], trocas:[] as any[], cancel:[] as string[], emails:[] as string[] }))
function banco(){ return {
 auth:{ getUser:async()=>({data:{user:{id:h.u||'u1',email:'a@b.c'}},error:null}), admin:{getUserById:async()=>({data:{user:{email:'a@b.c'}}})} },
 rpc: async(n:string)=>({data:n==='coupon_used_by_user'?false:true,error:null}),
 from(t:string){ h.db[t] ||= []; const f:any[]=[]; let op='select',d:any,ord:any,lim=1e9
  const run=()=>{ 
   if(op==='insert'){ if(h.db[t].some((r:any)=>r.id===d.id||(d.credit_from&&r.credit_from===d.credit_from))) return {data:null,error:{code:'23505',message:'dup'}}; h.db[t].push({created_at:new Date().toISOString(),current_period_end:null,cancel_at_period_end:false,gateway_subscription_id:null,...d}); return {data:[d],error:null} }
   if(op==='select' && h.erroSelect && t==='subscriptions'){ h.erroSelect=''; return {data:null,error:{message:'timeout'}} }
   let rs=h.db[t].filter((r:any)=>f.every(x=>x(r)))
   if(op==='update'){ if((h as any).falhaUpd?.(t,d,rs)) return {data:null,error:{message:'timeout injetado'}}; rs.forEach((r:any)=>Object.assign(r,d)); return {data:rs,error:null} }
   if(op==='delete'){ h.db[t]=h.db[t].filter((r:any)=>!rs.includes(r)); return {data:rs,error:null} }
   if(ord) rs=[...rs].sort((a:any,b:any)=>(a[ord.c]>b[ord.c]?1:-1)*(ord.a?1:-1)); return {data:rs.slice(0,lim).map((r:any)=>({...r})),error:null} }
  const q:any={ select:()=>q, eq:(c:string,v:any)=>(f.push((r:any)=>r[c]===v),q), neq:(c:string,v:any)=>(f.push((r:any)=>r[c]!==v),q), in:(c:string,v:any[])=>(f.push((r:any)=>v.includes(r[c])),q),
   not:(c:string,o:string,v:any)=>(f.push((r:any)=>o==='is'?r[c]!=null:!String(v).includes(r[c])),q), is:(c:string,v:any)=>(f.push((r:any)=>(r[c]??null)===v),q), gt:(c:string,v:any)=>(f.push((r:any)=>r[c]>v),q), gte:(c:string,v:any)=>(f.push((r:any)=>r[c]>=v),q), lt:(c:string,v:any)=>(f.push((r:any)=>r[c]<v),q), or:()=>q,
   order:(c:string,o:any)=>(ord={c,a:o?.ascending!==false},q), limit:(n:number)=>(lim=n,q),
   upsert:async(x:any[])=>{for(const l of x){h.db[t]=[...h.db[t].filter((r:any)=>r.id!==l.id),l]}return{error:null}},
   insert:(x:any)=>(op='insert',d=x,q), update:(x:any)=>(op='update',d=x,q), delete:()=>(op='delete',q),
   single:async()=>{const r=run();return{data:r.data?.[0]??null,error:r.error}}, maybeSingle:async()=>{const r=run();return{data:r.data?.[0]??null,error:r.error}}, then:(a:any,b:any)=>Promise.resolve(run()).then(a,b) }
  return q } } }
vi.mock('@/lib/supabase-admin',()=>({createAdminClient:()=>banco(),getSettings:async()=>h.settings}))
vi.mock('@/lib/seguranca/rate-limit-fallback',()=>({dentroDoLimiteFallback:async()=>true}))
vi.mock('@/lib/local/geoip',()=>({resolveCountryCode:async()=>h.pais}))
vi.mock('@/lib/idioma/api-lang',()=>({getRequestLang:async()=>'pt'}))
vi.mock('@/lib/gateways/ad-quota-grace',()=>({reavaliarCotaAnuncios:async(_:any,u:string,p:any)=>{h.quota.push(p)}}))
vi.mock('@/lib/emails/send-email',()=>({sendEmail:async(m:any)=>{h.emails.push(m.subject)}}))
import { POST } from '@/app/api/checkout/route'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { createAdminClient } from '@/lib/supabase-admin'
import { conferirPrecos } from '@/lib/gateways/conferir-precos'
import crypto from 'crypto'
const sub=()=>h.db.subscriptions[0]
beforeEach(()=>{ h.db={plans:[{id:'g',name:'Grátis',price:0,is_active:true,max_ads:3},{id:'p',name:'Produtor PRO',price:79,price_usd:15,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:15},{id:'m',name:'Premium',price:149,price_usd:29,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:99}],profiles:[{id:'u1',country:'Brasil'}],user_secrets:[{id:'u1',plan:'free'}],subscriptions:[{id:'s1',user_id:'u1',plan:'Premium',price:149,currency:'BRL',gateway:'stripe',gateway_subscription_id:'gw',billing_cycle:'monthly',status:'pending',created_at:'2026-01-01T00:00:00Z',current_period_end:null,cancel_at_period_end:false}]}
 naOperadora=[];buscaFora=false;previa=null;h.falha=0;h.quota=[];h.emails=[];h.cancel=[];h.erroSelect='';h.pais='BR'; h.settings={stripe_secret_key:'k',stripe_webhook_secret:'w',asaas_api_key:'k',asaas_webhook_token:'t',gateway_nacional_padrao:'stripe',gateway_internacional_padrao:'stripe'}
 for(const m of ['info','warn','error'] as const) vi.spyOn(console,m).mockImplementation(()=>{}) })
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

const dias = (n: number) => new Date(Date.now() + n * 864e5).toISOString()
const comprar = (b: any) => POST(new Request('http://localhost/api/checkout', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ checkoutId: crypto.randomUUID(), billingCycle: 'monthly', ...b }) }))
let ch: string[], pedidos: any[], naOperadora: any[] = [], buscaFora = false, previa: any = null
/** pedidos: resposta de cada POST /orders, em ordem ('rede' = conexão caiu). */
function rede(fila: any[] = [], precoFalha = 0) { ch = []; pedidos = []
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    const m = o.method || 'GET'
    if (m !== 'GET') ch.push(m + ' ' + u.replace(/https:\/\/[^/]+/, ''))
    if (u.includes('/orders?')) return buscaFora ? new Response('{}', { status: 503 }) : new Response(JSON.stringify({ data: naOperadora }))
    if (u.endsWith('/create_preview')) return previa ? new Response(JSON.stringify(previa)) : new Response('{}', { status: 400 })
    if (u.endsWith('/orders')) {
      pedidos.push({ chave: o.headers['Idempotency-Key'], ...JSON.parse(o.body) })
      const r = fila.shift() ?? 'paid'
      if (r === 'rede') throw new Error('rede')
      if (typeof r === 'number') return new Response('{}', { status: r })
      return new Response(JSON.stringify({ status: r, charges: [{ id: 'ch_d', status: r }] }))
    }
    if (u.includes('/charges/')) return new Response(JSON.stringify({ status: 'canceled' }))
    if (u.includes('/items/') && precoFalha) return new Response('{}', { status: precoFalha })
    return new Response(JSON.stringify({ id: 'gw', status: 'active', customer: { id: 'cus' }, card: { id: 'card' }, items: u.includes('stripe') ? { data: [{ id: 'it', price: { product: 'prod' } }] } : [{ id: 'it' }] }))
  }) }
const assinante = (gateway: string, plano: 'pro' | 'premium', o: any = {}) => {
  Object.assign(h.settings, { gateway_nacional_padrao: gateway, pagarme_api_key: 'k', pagarme_webhook_secret: 'u:s', pagarme_pub_key: 'p', stripe_pub_key: 'p' })
  const preco = plano === 'pro' ? 79 : 149
  Object.assign(sub(), { gateway, plan: plano === 'pro' ? 'Produtor PRO' : 'Premium', price: preco, paid_price: preco, status: 'active', created_at: dias(-15), current_period_end: dias(15), ...o })
  h.db.user_secrets[0] = { id: 'u1', plan: plano, plan_id: plano === 'pro' ? 'p' : 'm' }
}
const acesso = () => h.db.user_secrets[0].plan
const falhas = () => (h.db.webhook_failures || []).map((f: any) => f.reason)
import { POST as CANCELAR } from '@/app/api/subscriptions/cancel/route'
import { pagarmeAdapter } from '@/lib/gateways/pagarme'
const H = h as any
const cartao = { gatewayToken: 't', billingData: { doc: '52998224725' }, billingAddress: { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' } }
const auth = () => new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer x' } })
const paga = (chave: string) => ({ code: 'dif_gw', status: 'paid', metadata: { checkout_id: chave, destino: 'Premium|monthly' }, charges: [{ id: 'ch_' + chave, status: 'paid', amount: 3500 }] })
const adaptador = { cancelSubscription: async () => {} } as any
const evento = (gateway: any, e: any) => aplicarEventoPagamento({ supabase: createAdminClient(), gateway, adapter: adaptador, event: { eventId: 'e', gatewaySubscriptionId: 'gw', raw: {}, ...e } })
/** Falha as gravações que casarem, `vezes` vezes. */
const falhar = (quando: (t: string, d: any) => boolean, vezes = Infinity) => { let n = 0; H.falhaUpd = (t: string, d: any) => quando(t, d) && n++ < vezes }
beforeEach(() => { H.falhaUpd = null })

it('subida: banco fora depois da cobrança não diz que deu certo, e a nova tentativa não cobra de novo', async () => {
  assinante('pagarme', 'pro'); rede(); falhar((t, d) => t === 'subscriptions' && d.plan === 'Premium')
  const r1 = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })
  expect([r1.status, acesso(), falhas(), pedidos.length]).toEqual([502, 'pro', ['entitlement_update_failed'], 1])
  expect(h.db.subscriptions.map((s: any) => s.id)).toEqual(['s1'])
  H.falhaUpd = null; naOperadora = [paga('c1')]
  const r2 = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c2' })
  expect([r2.status, acesso(), sub().plan, pedidos.length]).toEqual([200, 'premium', 'Premium', 1])
})
it('subida: falha passageira do banco é refeita na mesma compra', async () => {
  assinante('pagarme', 'pro'); rede(); falhar((t, d) => t === 'subscriptions' && d.plan === 'Premium', 1)
  const r = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })
  expect([r.status, acesso(), sub().plan, falhas()]).toEqual([200, 'premium', 'Premium', []])
})
it.each(['pagarme', 'stripe'])('descida na %s: banco fora avisa a equipe e não responde sucesso', async (g) => {
  assinante(g, 'premium'); rede(); falhar((t, d) => t === 'subscriptions' && d.plan === 'Produtor PRO')
  const r = await comprar({ planId: 'p' })
  expect([r.status, acesso(), falhas()]).toEqual([502, 'premium', ['entitlement_update_failed']])
  H.falhaUpd = null
  expect([(await comprar({ planId: 'p' })).status, sub().plan, acesso()]).toEqual([200, 'Produtor PRO', 'premium'])
})
it('compra com o código da operadora não gravado: avisa a equipe e o cancelamento encontra a cobrança', async () => {
  assinante('pagarme', 'pro'); rede(); falhar((t, d) => t === 'subscriptions' && 'gateway_customer_id' in d)
  const r = await comprar({ planId: 'p', billingCycle: 'annual', ...cartao })
  const nova = h.db.subscriptions[1]
  expect([r.status, nova.gateway_subscription_id, falhas()]).toEqual([200, null, ['gateway_id_not_saved']])
  H.falhaUpd = null; ch.length = 0
  const fetchAntes = globalThis.fetch
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => /subscriptions\?/.test(u)
    ? new Response(JSON.stringify({ data: [{ id: 'sub_achada', status: 'active', metadata: { subscription_id: nova.id }, code: nova.id }] })) : fetchAntes(u, o))
  const c = await CANCELAR(auth())
  expect([c.status, ch, nova.status, nova.gateway_subscription_id]).toEqual([200, ['DELETE /core/v5/subscriptions/sub_achada'], 'cancelled', 'sub_achada'])
})
it('compra com o código não gravado e operadora fora do ar: não diz que cancelou', async () => {
  assinante('pagarme', 'pro', { gateway_subscription_id: null })
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }))
  expect([(await CANCELAR(auth())).status, sub().status]).toEqual([502, 'active'])
})
it('plano de cupom de 100% cancela sem consultar a operadora', async () => {
  assinante('pagarme', 'pro', { gateway_subscription_id: null, price: 0 }); rede()
  expect([(await CANCELAR(auth())).status, sub().status, ch]).toEqual([200, 'cancelled', []])
})
it('cupom de 100% não derruba na hora o plano maior já pago', async () => {
  assinante('pagarme', 'premium'); rede(); h.db.coupons = [{ id: 'k', code: 'CEM', is_active: true, usage_count: 0, discount_type: 'percentage', discount_value: 100 }]
  const r = await comprar({ planId: 'p', couponCode: 'CEM' })
  expect([r.status, acesso(), sub().status, h.db.subscriptions.length, ch]).toEqual([400, 'premium', 'active', 1, []])
})
it.each([['pagarme', 'charge.refunded'], ['pagarme', 'charge.chargedback']])('estorno só da diferença (%s, %s) chega à equipe e não derruba o plano', async (g, type) => {
  assinante(g, 'premium')
  const e = await pagarmeAdapter('k').validateWebhook(JSON.stringify({ id: 'ev', type, data: { id: 'ch_d', code: 'dif_gw', order: { id: 'or', code: 'dif_gw' } } }), { authorization: 'Basic ' + Buffer.from('u:s').toString('base64') }, 'u:s')
  expect([e.type, e.gatewaySubscriptionId]).toEqual(['difference.refunded', 'gw'])
  expect([(await evento(g, e)).status, acesso(), sub().status, falhas()]).toEqual([200, 'premium', 'active', ['plan_difference_refunded']])
})
it('pagar.me: estorno de cobrança de outro sistema na mesma conta continua ignorado', async () => {
  const e = await pagarmeAdapter('k').validateWebhook(JSON.stringify({ id: 'ev', type: 'charge.refunded', data: { id: 'ch', code: 'PEDIDO1', order: { code: 'PEDIDO1' } } }), { authorization: 'Basic ' + Buffer.from('u:s').toString('base64') }, 'u:s')
  expect(e.type).toBe('unknown')
})
it.each([['pagarme', 'subscription.activated'], ['stripe', 'subscription.renewed']])('%s: pagamento que chega depois do cancelamento estende o prazo e a mantém cancelada', async (g, type) => {
  assinante(g, 'pro', { current_period_end: dias(1) }); rede(); await CANCELAR(auth())
  expect((await evento(g, { type, paymentId: 'f' })).status).toBe(200)
  expect([sub().status, sub().cancel_at_period_end, new Date(sub().current_period_end) > new Date(dias(25)), h.db.profiles[0].subscription_status, acesso()]).toEqual(['cancelled', true, true, 'cancelled', 'pro'])
})
describe('cancelar uma compra ainda sem confirmação', () => {
  const pendente = () => { assinante('pagarme', 'pro', { status: 'pending', current_period_end: null, paid_price: null, created_at: new Date().toISOString() }); h.db.user_secrets[0] = { id: 'u1', plan: 'free' } }
  const operadora = (fatura: any) => { ch = []; vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    if ((o.method || 'GET') !== 'GET') ch.push(o.method)
    if (fatura === 503 && !o.method) return new Response('{}', { status: 503 })
    return new Response(JSON.stringify(u.includes('/invoices') ? { data: fatura ? [fatura] : [] } : { id: 'gw', status: 'active' }))
  }) }
  it('já paga: o cliente fica com o período que pagou e não é cobrado de novo', async () => {
    pendente(); operadora({ id: 'in_1', status: 'paid', subscription: { id: 'gw' }, charge: { status: 'paid' } })
    expect((await CANCELAR(auth())).status).toBe(200)
    expect([sub().status, sub().cancel_at_period_end, acesso(), !!sub().current_period_end, ch]).toEqual(['cancelled', true, 'pro', true, ['DELETE']])
  })
  it('não paga: encerra nos dois lados, e um pagamento atrasado não reabre', async () => {
    pendente(); operadora({ id: 'in_1', status: 'failed', subscription: { id: 'gw' } })
    expect((await CANCELAR(auth())).status).toBe(200)
    expect([sub().status, sub().cancel_at_period_end, acesso(), ch]).toEqual(['cancelled', false, 'free', ['DELETE']])
    await evento('pagarme', { type: 'subscription.activated', paymentId: 'f' })
    expect([sub().status, acesso()]).toEqual(['cancelled', 'free'])
  })
  it('sem resposta da operadora: encerra e avisa a equipe para conferir a devolução', async () => {
    pendente(); operadora(503)
    expect((await CANCELAR(auth())).status).toBe(200)
    expect([sub().status, falhas()]).toEqual(['cancelled', ['cancelled_purchase_to_refund']])
  })
})
it('conta bloqueada não compra, mesmo com a sessão ainda válida', async () => {
  rede(); h.db.user_secrets[0].is_blocked = true
  expect([(await comprar({ planId: 'p', ...cartao })).status, ch]).toEqual([403, []])
})
it('conferência diária: preço diferente entre a operadora e o banco vira aviso', async () => {
  assinante('stripe', 'pro', { promo_first_cycle_pending: false })
  const preco = (centavos: number | null) => vi.stubGlobal('fetch', async () => centavos === null ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ items: { data: [{ price: { unit_amount: centavos } }] } })))
  preco(7900); expect(await conferirPrecos(createAdminClient(), h.settings)).toBe(0)
  preco(null); expect(await conferirPrecos(createAdminClient(), h.settings)).toBe(0)
  preco(14900); expect(await conferirPrecos(createAdminClient(), h.settings)).toBe(1)
  expect(falhas()).toEqual(['price_mismatch'])
})

// Revisão nº 11 (31/12/2026)
it('subida: tentativa antiga cobrada a mais avisa a equipe da sobra', async () => {
  assinante('pagarme', 'pro'); rede(); naOperadora = [{ ...paga('velha'), charges: [{ id: 'ch_v', status: 'paid', amount: 6000 }] }]
  const r = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })
  expect([r.status, acesso(), pedidos.length, falhas()]).toEqual([200, 'premium', 0, ['plan_difference_excess']])
  const { valor } = h.db.webhook_failures[0].details
  expect(valor).toBeGreaterThan(20); expect(valor).toBeLessThan(30)
})
describe('cupom de 100% com o banco falhando na ativação', () => {
  let devolvidos: string[]
  const comCupom = async (quando: (t: string, d: any) => boolean, apagar = true) => {
    assinante('pagarme', 'pro'); h.db.subscriptions = []; h.db.user_secrets[0].plan = 'free'; rede()
    h.db.coupons = [{ id: 'cp', code: 'TUDO', discount_type: 'percentage', discount_value: 100, is_active: true, usage_count: 0, max_uses: null, expires_at: null }]
    devolvidos = []
    const cliente = await import('@/lib/supabase-admin')
    const original = cliente.createAdminClient
    const espiao = vi.spyOn(cliente, 'createAdminClient').mockImplementation((() => {
      const b: any = original()
      return { ...b, rpc: async (n: string, a: any) => { if (n === 'revert_coupon_usage') devolvidos.push(a.p_coupon_id); return b.rpc(n, a) },
        from: (t: string) => { const q = b.from(t); if (t === 'subscriptions' && !apagar) q.delete = () => { const r: any = { eq: () => r, select: () => r, then: (ok: any) => Promise.resolve({ data: null, error: { message: 'fora' } }).then(ok) }; return r }; return q } }
    }) as any)
    falhar(quando)
    const r = await comprar({ planId: 'p', couponCode: 'TUDO' })
    espiao.mockRestore()
    return r
  }
  it('desfaz a assinatura e só então devolve o cupom', async () => {
    const r = await comCupom(t => t === 'user_secrets')
    expect([r.status, h.db.subscriptions.length, devolvidos, falhas()]).toEqual([500, 0, ['cp'], []])
  })
  it('sem conseguir desfazer, o cupom continua usado e a equipe é avisada', async () => {
    const r = await comCupom(t => t === 'user_secrets', false)
    expect([r.status, h.db.subscriptions[0].status, devolvidos, falhas()]).toEqual([500, 'active', [], ['entitlement_update_failed']])
  })
})
it('assinatura já trocada e cobrada de novo: a equipe é avisada uma vez por pagamento', async () => {
  assinante('pagarme', 'pro', { status: 'cancelled', cancel_at_period_end: false })
  const pagar = (eventId: string, paymentId: string) => evento('pagarme', { type: 'subscription.renewed', eventId, paymentId })
  await pagar('a', 'p1'); await pagar('b', 'p1')
  expect(falhas()).toEqual(['payment_on_superseded_subscription'])
  h.db.webhook_failures = []; await pagar('c', 'p2')
  expect(falhas()).toEqual(['payment_on_superseded_subscription'])
  // Pagamento que já tinha valido antes da troca, avisado outra vez: nada a devolver.
  h.db.webhook_failures = []; h.db.webhook_events.push({ id: 'pagarme:pay:p0' }); await pagar('d', 'p0')
  expect([falhas(), sub().status]).toEqual([[], 'cancelled'])
})
