import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Dias já pagos que viram dias do plano novo: checkout, avisos dos gateways,
// estorno e rotinas, contra um banco em memória.

const h = vi.hoisted(()=>({ falha:0, db:{} as any, erroSelect:'' as string, settings:{} as any, quota:[] as any[], pais:'BR', criadas:[] as any[], trocas:[] as any[], cancel:[] as string[], emails:[] as string[] }))
function banco(){ return {
 auth:{ getUser:async()=>({data:{user:{id:'u1',email:'a@b.c'}},error:null}), admin:{getUserById:async()=>({data:{user:{email:'a@b.c'}}})} },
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
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { POST } from '@/app/api/checkout/route'
import { POST as INIT } from '@/app/api/checkout/init/route'
import { POST as CANCELAR } from '@/app/api/subscriptions/cancel/route'
import { GET as REAPER } from '@/app/api/internal/expire-stale-subscriptions/route'
import { stripeAdapter, pagarmeAdapter } from '@/lib/gateways'
import crypto from 'crypto'
const adapter:any={cancelSubscription:async(i:string)=>{h.cancel.push(i)}}
const ev=(e:any,gateway:any='stripe')=>aplicarEventoPagamento({supabase:banco() as any,gateway,adapter,event:{eventId:Math.random()+'',gatewaySubscriptionId:'gw',raw:null,...e}}).then(r=>r.json())
const sub=()=>h.db.subscriptions[0]
beforeEach(()=>{ h.db={plans:[{id:'g',name:'Grátis',price:0,is_active:true,max_ads:3},{id:'p',name:'Produtor PRO',price:79,price_usd:15,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:15},{id:'m',name:'Premium',price:149,price_usd:29,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:99}],profiles:[{id:'u1',country:'Brasil'}],user_secrets:[{id:'u1',plan:'free'}],subscriptions:[{id:'s1',user_id:'u1',plan:'Premium',price:149,currency:'BRL',gateway:'stripe',gateway_subscription_id:'gw',billing_cycle:'monthly',status:'pending',created_at:'2026-01-01T00:00:00Z',current_period_end:null,cancel_at_period_end:false}]}
 h.falha=0;h.quota=[];h.emails=[];h.cancel=[];h.erroSelect='';h.pais='BR'; h.settings={stripe_secret_key:'k',stripe_webhook_secret:'w',asaas_api_key:'k',asaas_webhook_token:'t',gateway_nacional_padrao:'stripe',gateway_internacional_padrao:'stripe'}
 for(const m of ['info','warn','error'] as const) vi.spyOn(console,m).mockImplementation(()=>{}) })
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

const dias = (n: number) => new Date(Date.now() + n * 864e5).toISOString()
const checkout = (b: any) => POST(new Request('http://localhost/api/checkout', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ checkoutId: crypto.randomUUID(), billingCycle: 'monthly', gatewayToken: 'tok', billingData: { doc: '52998224725' }, ...b }) }))
function rede() {
  const chamadas: string[] = []
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    if (h.falha && u.endsWith('/subscriptions')) return new Response('{}', { status: h.falha })
    if ((o.method || 'GET') !== 'GET') chamadas.push(o.method + ' ' + u.replace(/https:\/\/[^/]+/, '') + ' ' + (o.body || ''))
    return new Response(JSON.stringify({ id: 'novo', status: 'active', data: [], items: { data: [{ id: 'it', current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } }))
  })
  return chamadas
}


const ROTAS = ['pagarme', 'stripe'] as const
const prepara = (g: string, o: any = {}) => {
  Object.assign(h.settings, { gateway_nacional_padrao: g, pagarme_api_key: 'k', pagarme_webhook_secret: 'u:s', pagarme_pub_key: 'p', stripe_pub_key: 'p' })
  Object.assign(sub(), { gateway: g, plan: 'Produtor PRO', price: 79, paid_price: 79, status: 'cancelled', cancel_at_period_end: true, current_period_end: dias(20), ...o })
}
const nova = () => h.db.subscriptions[1]
const endereco = { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' }
const comprar = (b: any) => checkout({ billingAddress: endereco, ...b })
const criar = (c: string[]) => c.filter(x => x.startsWith('POST') && /\/subscriptions /.test(x))
const previsao = (planId: string) => INIT(new Request('http://localhost/api/checkout/init', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ planId, billingCycle: 'monthly' }) })).then(r => r.json())

describe.each(ROTAS)('dias já pagos (%s)', g => {
  const evento = (e: any) => ev(e, g)
  it('cancelou e assinou outro plano: libera na hora, sem cobrar, e agenda a cobrança', async () => {
    prepara(g); const c = rede()
    const r = await comprar({ planId: 'm', finalPrice: 149, displayCurrency: 'BRL' }); const j = await r.json()
    expect([r.status, j.diasExtras >= 10 && j.diasExtras <= 12]).toEqual([200, true])
    expect(nova()).toMatchObject({ status: 'active', credit_from: 's1', current_period_end: j.primeiraCobranca, credit_until: j.primeiraCobranca })
    expect(criar(c)).toHaveLength(1)
    expect(criar(c)[0]).toContain(g === 'stripe' ? 'trial_end=' + Math.floor(+new Date(j.primeiraCobranca) / 1000) : '"start_at":"' + j.primeiraCobranca)
    expect([h.db.user_secrets[0].plan, h.db.profiles[0].plan_expires_at, h.quota.at(-1)]).toEqual(['premium', j.primeiraCobranca, 'm'])
    expect(h.emails[0]).toContain('já pagos')
  })
  it('a primeira cobrança soma um mês ao fim dos dias, uma vez só', async () => {
    prepara(g); rede(); await comprar({ planId: 'm' }); nova().gateway_subscription_id = 'g2'
    await evento({ type: 'subscription.activated', paymentId: 'x1', gatewaySubscriptionId: 'g2' })
    await evento({ type: 'subscription.activated', paymentId: 'x1', gatewaySubscriptionId: 'g2' })
    const fim = new Date(nova().credit_until); fim.setMonth(fim.getMonth() + 1)
    expect([nova().current_period_end, nova().paid_price]).toEqual([fim.toISOString(), 149])
  })
  it('os mesmos dias não podem ser usados duas vezes', async () => {
    prepara(g); rede(); await comprar({ planId: 'm' })
    Object.assign(nova(), { status: 'expired', cancel_at_period_end: false })
    const j = await (await comprar({ planId: 'p' })).json()
    expect(j.diasExtras).toBeUndefined()
  })
  it('compra simultânea com os mesmos dias é barrada', async () => {
    prepara(g); const c = rede()
    h.db.subscriptions.push({ id: 'z', user_id: 'u1', plan: 'X', status: 'pending', credit_from: 's1', created_at: new Date().toISOString(), current_period_end: null })
    expect([(await comprar({ planId: 'm' })).status, criar(c).length]).toEqual([429, 0])
  })
  it('cartão recusado devolve os dias', async () => {
    prepara(g); rede(); h.falha = 402
    expect((await comprar({ planId: 'm' })).status).toBe(402)
    h.falha = 0
    expect((await (await comprar({ planId: 'm' })).json()).diasExtras).toBeGreaterThan(9)
  })
  it('gateway sem resposta devolve os dias', async () => {
    prepara(g); rede(); h.falha = 500
    expect((await comprar({ planId: 'm' })).status).toBe(502)
    h.falha = 0; h.db.subscriptions[1].created_at = dias(-1)
    expect((await (await comprar({ planId: 'm' })).json()).diasExtras).toBeGreaterThan(9)
  })
  it('a previsão da tela é a mesma da compra', async () => {
    prepara(g); rede()
    const p = await previsao('m'); const j = await (await comprar({ planId: 'm', primeiraCobranca: p.credito.primeiraCobranca })).json()
    expect(p.credito).toEqual({ dias: j.diasExtras, planoOrigem: 'Produtor PRO', primeiraCobranca: j.primeiraCobranca })
  })
  it('se a tela prometeu dias que não existem mais, não cobra', async () => {
    prepara(g, { current_period_end: dias(-1) }); const c = rede()
    const r = await comprar({ planId: 'm', finalPrice: 149, displayCurrency: 'BRL', primeiraCobranca: dias(10) })
    expect([r.status, (await r.json()).code, criar(c).length]).toEqual([409, 'price_changed', 0])
  })
  it('trocar de novo dentro dos dias converte outra vez e não usa a troca no lugar', async () => {
    prepara(g); rede(); await comprar({ planId: 'm' }); nova().created_at = dias(-0.1)
    expect((await previsao('p')).isNativePlanSwitch).toBe(false)
    const j = await (await comprar({ planId: 'p' })).json()
    // 20 dias do PRO viraram uns 11 do Premium; ao descer, segue no Premium por esses 11.
    expect(j.diasExtras).toBeGreaterThanOrEqual(10); expect(j.diasExtras).toBeLessThanOrEqual(12)
    expect(h.db.user_secrets[0].plan).toBe('premium')
    expect([h.db.subscriptions[1].status, h.db.subscriptions[2].status, h.db.subscriptions[2].credit_from]).toEqual(['cancelled', 'active', nova().id])
  })
  it('estorno do pagamento original encerra também quem usa os dias', async () => {
    prepara(g); const c = rede(); await comprar({ planId: 'm' }); nova().gateway_subscription_id = 'g2'
    await evento({ type: 'payment.refunded', paidAt: dias(-10) })
    expect([nova().status, h.db.user_secrets[0].plan, c.some(x => x.startsWith('DELETE') && x.includes('/subscriptions/g2'))]).toEqual(['cancelled', 'free', true])
  })
  it('estorno do pagamento original preserva quem já pagou por conta própria', async () => {
    prepara(g); rede(); await comprar({ planId: 'm' }); nova().gateway_subscription_id = 'g2'
    await evento({ type: 'subscription.activated', paymentId: 'x1', gatewaySubscriptionId: 'g2' })
    await evento({ type: 'payment.refunded', paidAt: dias(-10) })
    expect([nova().status, h.db.user_secrets[0].plan]).toEqual(['active', 'premium'])
  })
  it('checkout que caiu no meio é liberado pela rotina diária', async () => {
    prepara(g); rede(); await comprar({ planId: 'm' })
    Object.assign(nova(), { status: 'pending', current_period_end: null, gateway_subscription_id: 'g2', created_at: dias(-0.1) }); h.db.user_secrets[0].plan = 'free'
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'g2', status: g === 'stripe' ? 'trialing' : 'future' })))
    vi.stubEnv('CRON_SECRET', 'x')
    await REAPER(new Request('http://localhost/', { headers: { authorization: 'Bearer x' } })); vi.unstubAllEnvs()
    expect([nova().status, nova().current_period_end, h.db.user_secrets[0].plan]).toEqual(['active', nova().credit_until, 'premium'])
  })
  it('sem dias sobrando, a compra comum continua igual', async () => {
    prepara(g, { status: 'expired', current_period_end: dias(-40) }); const c = rede()
    const j = await (await comprar({ planId: 'm' })).json()
    expect([j.diasExtras, nova().status, /trial_end|start_at/.test(criar(c)[0])]).toEqual([undefined, 'pending', false])
  })
})

it('Pagar.me: mudar para o anual com assinatura mensal usa os dias e encerra a antiga', async () => {
  prepara('pagarme', { status: 'active', cancel_at_period_end: false }); const c = rede()
  const j = await (await comprar({ planId: 'm', billingCycle: 'annual' })).json()
  expect([j.diasExtras > 1, sub().status, nova().status, c.some(x => x.startsWith('DELETE') && x.includes('/subscriptions/gw'))]).toEqual([true, 'cancelled', 'active', true])
})
it('Stripe: subir com assinatura já cobrada segue cobrando só a diferença', async () => {
  prepara('stripe', { status: 'active', cancel_at_period_end: false }); rede()
  expect(await (await comprar({ planId: 'm' })).json()).toMatchObject({ planSwitch: true, prorated: true })
  expect(sub().paid_price).toBe(149)
})
it('Stripe: fatura zerada do início não vale como pagamento', async () => {
  const aviso = async (pago: number) => {
    const corpo = JSON.stringify({ id: 'e', type: 'invoice.payment_succeeded', data: { object: { id: 'in', billing_reason: 'subscription_create', amount_paid: pago, subscription: 's' } } }), t = Math.floor(Date.now() / 1000)
    return (await stripeAdapter('k').validateWebhook(corpo, { 'stripe-signature': 't=' + t + ',v1=' + crypto.createHmac('sha256', 'w').update(t + '.' + corpo).digest('hex') }, 'w')).type
  }
  expect([await aviso(0), await aviso(14900)]).toEqual(['unknown', 'subscription.activated'])
})
it('assinatura com início futuro não é dada como não paga', async () => {
  vi.stubGlobal('fetch', async (u: string) => new Response(JSON.stringify({ status: u.includes('stripe') ? 'trialing' : 'future' })))
  expect([await stripeAdapter('k').consultarPagamento('a'), await pagarmeAdapter('k').consultarPagamento('a')]).toEqual([{ situacao: 'agendada' }, { situacao: 'agendada' }])
})

describe('compra anterior sem o aviso de pagamento', () => {
  const paga = (extra: string[] = []) => {
    vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
      if ((o.method || 'GET') !== 'GET') extra.push(o.method + ' ' + u)
      return new Response(JSON.stringify({ id: 'gw', status: 'active', latest_invoice: { id: 'in_1', status: 'paid', billing_reason: 'subscription_create', created: 1 } }))
    })
    return extra
  }
  it('tentar de novo não cobra outra vez: ativa a que já foi paga', async () => {
    Object.assign(sub(), { status: 'expired', created_at: dias(-0.1) })
    const c = paga()
    const r = await comprar({ planId: 'm' }); const j = await r.json()
    expect([r.status, j.code]).toEqual([409, 'previous_payment_confirmed'])
    expect(j.error).toContain('Nada foi cobrado agora')
    expect([sub().status, h.db.user_secrets[0].plan, h.db.subscriptions.length]).toEqual(['active', 'premium', 1])
    expect(c).toEqual([])
  })
  it('gateway fora do ar: pede para aguardar, sem criar cobrança', async () => {
    Object.assign(sub(), { status: 'expired', created_at: dias(-0.1) })
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }))
    const r = await comprar({ planId: 'm' })
    expect([r.status, (await r.json()).code]).toEqual([409, 'previous_payment_checking'])
    expect(h.db.subscriptions).toHaveLength(1)
  })
})

describe('Stripe: subir de plano com o ciclo pago por outro valor', () => {
  it('pago com 50%: usa os dias pelo valor pago, sem a conta da Stripe', async () => {
    prepara('stripe', { status: 'active', cancel_at_period_end: false, price: 79, paid_price: 39.5 })
    const c = rede()
    expect(await previsao('m')).toMatchObject({ isNativePlanSwitch: false })
    const j = await (await comprar({ planId: 'm' })).json()
    // 20 de 30 dias de R$ 39,50 = R$ 26,33 = 5 dias do Premium de R$ 149.
    expect(j.diasExtras).toBeGreaterThanOrEqual(5)
    expect(j.diasExtras).toBeLessThanOrEqual(6)
    expect(c.some(x => x.includes('always_invoice'))).toBe(false)
  })
  it('desceu e voltou no mesmo ciclo: os dias do Premium já pago voltam inteiros', async () => {
    prepara('stripe', { status: 'active', cancel_at_period_end: false, price: 79, paid_price: 149 })
    const c = rede()
    const j = await (await comprar({ planId: 'm' })).json()
    expect(j.diasExtras).toBeGreaterThanOrEqual(20)
    expect(j.diasExtras).toBeLessThanOrEqual(21)
    expect(criar(c)[0]).toContain('trial_end=')
  })
})

describe('cancelar depois do vencimento', () => {
  const cancelar = () => CANCELAR(new Request('http://localhost/api/subscriptions/cancel', { method: 'POST', headers: { Authorization: 'Bearer x' } }))
  it('vencida há pouco: para a cobrança no gateway', async () => {
    Object.assign(sub(), { status: 'expired', current_period_end: dias(-2) })
    const c = rede()
    expect((await cancelar()).status).toBe(200)
    expect(c.some(x => x.startsWith('DELETE /v1/subscriptions/gw'))).toBe(true)
    expect(sub().status).toBe('cancelled')
  })
  it('vencida há muito tempo: nada a cancelar', async () => {
    Object.assign(sub(), { status: 'expired', current_period_end: dias(-50) })
    rede()
    expect((await cancelar()).status).toBe(404)
  })
})
