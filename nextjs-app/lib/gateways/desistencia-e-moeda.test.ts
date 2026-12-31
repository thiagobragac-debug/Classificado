// Desistência depois de trocar de plano, moeda da assinatura e estorno na Stripe, contra um banco em memória.
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
const h = vi.hoisted(()=>({ u:'u1' as string, falha:0, db:{} as any, erroSelect:'' as string, settings:{} as any, quota:[] as any[], pais:'BR', criadas:[] as any[], trocas:[] as any[], cancel:[] as string[], emails:[] as string[] }))
function banco(){ return {
 auth:{ getUser:async()=>({data:{user:{id:h.u||'u1',email:'a@b.c'}},error:null}), admin:{getUserById:async()=>({data:{user:{email:'a@b.c'}}})} },
 rpc: async(n:string)=>({data:n==='coupon_used_by_user'?false:true,error:null}),
 from(t:string){ h.db[t] ||= []; const f:any[]=[]; let op='select',d:any,ord:any,lim=1e9
  const run=()=>{ 
   if(op==='insert'){ if(h.db[t].some((r:any)=>r.id===d.id||(d.credit_from&&r.credit_from===d.credit_from))) return {data:null,error:{code:'23505',message:'dup'}}; h.db[t].push({created_at:new Date().toISOString(),current_period_end:null,cancel_at_period_end:false,gateway_subscription_id:null,...d}); return {data:[d],error:null} }
   if(op==='select' && h.erroSelect && t==='subscriptions'){ h.erroSelect=''; return {data:null,error:{message:'timeout'}} }
   let rs=h.db[t].filter((r:any)=>f.every(x=>x(r)))
   if(op==='update'){ rs.forEach((r:any)=>Object.assign(r,d)); return {data:rs,error:null} }
   if(op==='delete'){ h.db[t]=h.db[t].filter((r:any)=>!rs.includes(r)); return {data:rs,error:null} }
   if(ord) rs=[...rs].sort((a:any,b:any)=>(a[ord.c]>b[ord.c]?1:-1)*(ord.a?1:-1)); return {data:rs.slice(0,lim).map((r:any)=>({...r})),error:null} }
  const q:any={ select:()=>q, eq:(c:string,v:any)=>(f.push((r:any)=>r[c]===v),q), neq:(c:string,v:any)=>(f.push((r:any)=>r[c]!==v),q), in:(c:string,v:any[])=>(f.push((r:any)=>v.includes(r[c])),q),
   not:(c:string,o:string,v:any)=>(f.push((r:any)=>o==='is'?r[c]!=null:!String(v).includes(r[c])),q), is:(c:string,v:any)=>(f.push((r:any)=>(r[c]??null)===v),q), gt:(c:string,v:any)=>(f.push((r:any)=>r[c]>v),q), gte:(c:string,v:any)=>(f.push((r:any)=>r[c]>=v),q), lt:(c:string,v:any)=>(f.push((r:any)=>r[c]<v),q), or:()=>q,
   order:(c:string,o:any)=>(ord={c,a:o?.ascending!==false},q), limit:(n:number)=>(lim=n,q),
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
import { POST as INIT } from '@/app/api/checkout/init/route'
import { stripeAdapter } from '@/lib/gateways'
import { POST as DESISTIR } from '@/app/api/subscriptions/withdraw/route'
import { ERRORS } from '@/app/api/checkout/textos'
import crypto from 'crypto'
const sub=()=>h.db.subscriptions[0]
beforeEach(()=>{ h.db={plans:[{id:'g',name:'Grátis',price:0,is_active:true,max_ads:3},{id:'p',name:'Produtor PRO',price:79,price_usd:15,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:15},{id:'m',name:'Premium',price:149,price_usd:29,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:99}],profiles:[{id:'u1',country:'Brasil'}],user_secrets:[{id:'u1',plan:'free'}],subscriptions:[{id:'s1',user_id:'u1',plan:'Premium',price:149,currency:'BRL',gateway:'stripe',gateway_subscription_id:'gw',billing_cycle:'monthly',status:'pending',created_at:'2026-01-01T00:00:00Z',current_period_end:null,cancel_at_period_end:false}]}
 h.falha=0;h.quota=[];h.emails=[];h.cancel=[];h.erroSelect='';h.pais='BR'; h.settings={stripe_secret_key:'k',stripe_webhook_secret:'w',asaas_api_key:'k',asaas_webhook_token:'t',gateway_nacional_padrao:'stripe',gateway_internacional_padrao:'stripe'}
 for(const m of ['info','warn','error'] as const) vi.spyOn(console,m).mockImplementation(()=>{}) })
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

const dias = (n: number) => new Date(Date.now() + n * 864e5).toISOString()
const end = { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' }
const comprar = (b: any) => POST(new Request('http://localhost/api/checkout', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ checkoutId: crypto.randomUUID(), billingCycle: 'monthly', gatewayToken: 'tok', billingAddress: end, billingData: { doc: '52998224725' }, ...b }) }))
const desistir = () => DESISTIR(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer x' } }))
let ch: string[]
function rede() { ch = []; let n = 0
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    const m = o.method || 'GET'
    if (m !== 'GET') ch.push(m + ' ' + u.replace(/https:\/\/[^/]+/, '') + ' ' + (o.body || ''))
    if (h.falha && u.endsWith('/subscriptions') && m === 'POST') return new Response('{}', { status: h.falha })
    if (u.includes('/orders?')) return new Response(JSON.stringify({ data: [] }))
    if (u.includes('/invoices?')) { const id = new URL(u).searchParams.get('subscription_id'); return new Response(JSON.stringify({ data: [{ id: 'f_' + id, status: 'paid', subscription: { id }, charge: { id: 'ch_' + id, status: 'paid' } }] })) }
    if (u.includes('/charges/') && m === 'DELETE') return new Response(JSON.stringify({ status: 'canceled', canceled_amount: 7900 }))
    return new Response(JSON.stringify({ id: 'novo' + (++n), status: 'active', data: [], items: { data: [{ id: 'it' }] } }))
  }) }
const pagarme = (o: any = {}) => { Object.assign(h.settings, { gateway_nacional_padrao: 'pagarme', pagarme_api_key: 'k', pagarme_webhook_secret: 'u:s', pagarme_pub_key: 'p', stripe_pub_key: 'p' }); Object.assign(sub(), { gateway: 'pagarme', plan: 'Produtor PRO', price: 79, paid_price: 79, status: 'active', created_at: dias(-1), current_period_end: dias(29), ...o }); rede() }
const devolvidas = () => ch.filter(x => x.startsWith('DELETE /core/v5/charges/'))
const tudoEncerrado = () => h.db.subscriptions.every((s: any) => s.status === 'cancelled' && s.cancel_at_period_end === false && s.current_period_end <= new Date().toISOString())

it('subiu de plano dentro dos 7 dias: devolve o que foi cobrado e encerra as duas', async () => {
  pagarme(); expect((await comprar({ planId: 'm', billingCycle: 'annual' })).status).toBe(200)
  expect((await desistir()).status).toBe(200)
  expect(devolvidas()).toEqual([expect.stringContaining('ch_gw')])
  expect(tudoEncerrado()).toBe(true)
  expect(h.db.user_secrets[0].plan).toBe('free')
  expect((await desistir()).status).toBe(409)
})
it('subiu duas vezes seguidas: segue até a que foi cobrada', async () => {
  pagarme(); await comprar({ planId: 'p', billingCycle: 'annual' }); h.db.subscriptions[1].created_at = dias(-0.5)
  expect((await comprar({ planId: 'm', billingCycle: 'annual' })).status).toBe(200)
  expect((await desistir()).status).toBe(200)
  expect(devolvidas()).toHaveLength(1); expect(tudoEncerrado()).toBe(true)
})
it('a cobrança original já passou dos 7 dias: trocar de plano não reabre o prazo', async () => {
  pagarme({ created_at: dias(-10), current_period_end: dias(20) }); await comprar({ planId: 'm', billingCycle: 'annual' })
  expect((await desistir()).status).toBe(409); expect(devolvidas()).toHaveLength(0)
})
it('repetir a desistência é aceito, mas fica registrado', async () => {
  pagarme({ status: 'cancelled', current_period_end: dias(-1) }); await comprar({ planId: 'm' })
  const s = h.db.subscriptions[1]; Object.assign(s, { status: 'active', current_period_end: dias(29) })
  expect((await desistir()).status).toBe(200)
  expect(h.db.webhook_failures.map((f: any) => f.reason)).toEqual(['withdraw_repeated'])
})

const previsao = (planId: string, billingCycle: string) => INIT(new Request('http://localhost/i', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ planId, billingCycle }) })).then(async r => ({ status: r.status, ...(await r.json()) }))
it('plano pago em reais, comprando do exterior: continua em reais e paga só a diferença', async () => {
  pagarme({ billing_cycle: 'annual', price: 758.4, paid_price: 758.4, created_at: dias(-30), current_period_end: dias(335) }); h.pais = 'US'
  expect(await previsao('m', 'annual')).toMatchObject({ gateway: 'pagarme', currency: 'BRL', unitPrice: 149, exigeDadosBrasil: true, isNativePlanSwitch: true, diferenca: { pagoNoCiclo: 758.4 } })
  // 335 de 365 dias da diferença entre 1.430,40 e 758,40.
  const r = await comprar({ planId: 'm', billingCycle: 'annual', diferenca: 616.77 }); const j = await r.json()
  expect([r.status, j.error]).toEqual([402, ERRORS.pt.planSwitchDeclined])
  expect(sub()).toMatchObject({ gateway: 'pagarme', currency: 'BRL', plan: 'Produtor PRO' })
})
it('plano pago em dólar, comprando do Brasil: continua em dólar', async () => {
  pagarme({ gateway: 'stripe', currency: 'USD', price: 15, paid_price: 15 })
  expect(await previsao('m', 'monthly')).toMatchObject({ gateway: 'stripe', currency: 'USD', unitPrice: 29, exigeDadosBrasil: false })
  h.db.plans[2].price_usd = null
  expect((await previsao('m', 'monthly')).status).toBe(409)
  expect((await comprar({ planId: 'm' })).status).toBe(409)
  expect(h.db.subscriptions).toHaveLength(1)
})
it('sem tempo pago, vale o país de quem compra', async () => {
  pagarme({ status: 'expired', current_period_end: dias(-1) }); h.pais = 'US'
  expect(await previsao('m', 'monthly')).toMatchObject({ gateway: 'stripe', currency: 'USD' })
})

it.each([
  ['compra', 'subscription_create', [], 'payment.refunded'],
  ['mensal para anual (ciclo novo inteiro)', 'subscription_update', [{ amount: -5000, parent: { subscription_item_details: { proration: true } } }, { amount: 143000, parent: { subscription_item_details: { proration: false } } }], 'payment.refunded'],
  ['só a diferença de plano', 'subscription_update', [{ amount: -5000, proration: true }, { amount: 9000, proration: true }], 'difference.refunded'],
])('estorno na Stripe: %s', async (_n, billing_reason, data, esperado) => {
  vi.stubGlobal('fetch', async (u: string) => new Response(JSON.stringify(u.includes('invoice_payments') ? { data: [{ invoice: 'in_1' }] } : { billing_reason, created: 1, lines: { data }, parent: { subscription_details: { subscription: 'sub_1' } } })))
  const b = JSON.stringify({ id: 'e', type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi' } } }), t = Math.floor(Date.now() / 1000)
  const s = crypto.createHmac('sha256', 'w').update(t + '.' + b).digest('hex')
  expect((await stripeAdapter('k').validateWebhook(b, { 'stripe-signature': `t=${t},v1=${s}` }, 'w')).type).toBe(esperado)
})

it('promoção: duas compras ao mesmo tempo com o mesmo CPF não passam juntas', async () => {
  pagarme({ status: 'expired', current_period_end: null, user_id: 'u2' })
  Object.assign(h.settings, { promo_primeiro_ciclo_ativo: '1', promo_documento_secret: 'seg' })
  const { impressaoDoDocumento } = await import('@/lib/pricing/promo-elegibilidade')
  h.db.subscriptions.push({ id: 'outra', user_id: 'u2', status: 'pending', plan: 'Premium', price: 39.5, promo_first_cycle_pending: true, payer_doc_hash: impressaoDoDocumento('52998224725', h.settings), created_at: new Date().toISOString(), current_period_end: null })
  const antes = ch.length
  expect((await comprar({ planId: 'm' })).status).toBe(429)
  expect(ch.length).toBe(antes)
  expect(h.db.subscriptions.filter((s: any) => s.user_id === 'u1')).toHaveLength(0)
  h.db.subscriptions.pop()
  expect((await comprar({ planId: 'm' })).status).toBe(200)
})
