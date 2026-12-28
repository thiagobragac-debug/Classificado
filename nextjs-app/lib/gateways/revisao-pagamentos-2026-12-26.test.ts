import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Revisão de 26/12/2026: cobrança, recuperação, estorno e troca de plano contra
// um banco em memória. Cada caso reproduz um defeito confirmado na revisão.

const h = vi.hoisted(()=>({ db:{} as any, erroSelect:'' as string, settings:{} as any, quota:[] as any[], pais:'BR', criadas:[] as any[], trocas:[] as any[], cancel:[] as string[], emails:[] as string[] }))
function banco(){ return {
 auth:{ getUser:async()=>({data:{user:{id:'u1',email:'a@b.c'}},error:null}), admin:{getUserById:async()=>({data:{user:{email:'a@b.c'}}})} },
 rpc: async(n:string)=>({data:n==='coupon_used_by_user'?false:true,error:null}),
 from(t:string){ h.db[t] ||= []; let op='select',d:any,f:any[]=[],ord:any,lim=1e9,erro=false
  const run=()=>{ 
   if(op==='insert'){ if(h.db[t].some((r:any)=>r.id===d.id)) return {data:null,error:{code:'23505',message:'dup'}}; h.db[t].push({created_at:new Date().toISOString(),current_period_end:null,cancel_at_period_end:false,gateway_subscription_id:null,...d}); return {data:[d],error:null} }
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
import crypto from 'crypto'
const adapter:any={cancelSubscription:async(i:string)=>{h.cancel.push(i)}}
const ev=(e:any,gateway:any='stripe')=>aplicarEventoPagamento({supabase:banco() as any,gateway,adapter,event:{eventId:Math.random()+'',gatewaySubscriptionId:'gw',raw:null,...e}}).then(r=>r.json())
const sub=()=>h.db.subscriptions[0]
beforeEach(()=>{ h.db={plans:[{id:'g',name:'Grátis',price:0,is_active:true,max_ads:3},{id:'p',name:'Produtor PRO',price:79,price_usd:15,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:15},{id:'m',name:'Premium',price:149,price_usd:29,promotional_price:null,promotional_price_usd:null,is_active:true,max_ads:99}],profiles:[{id:'u1',country:'Brasil'}],user_secrets:[{id:'u1',plan:'free'}],subscriptions:[{id:'s1',user_id:'u1',plan:'Premium',price:149,currency:'BRL',gateway:'stripe',gateway_subscription_id:'gw',billing_cycle:'monthly',status:'pending',created_at:'2026-01-01T00:00:00Z',current_period_end:null,cancel_at_period_end:false}]}
 h.quota=[];h.emails=[];h.cancel=[];h.erroSelect='';h.pais='BR'; h.settings={stripe_secret_key:'k',stripe_webhook_secret:'w',asaas_api_key:'k',asaas_webhook_token:'t',gateway_nacional_padrao:'stripe',gateway_internacional_padrao:'stripe'}
 for(const m of ['info','warn','error'] as const) vi.spyOn(console,m).mockImplementation(()=>{}) })
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

const dias = (n: number) => new Date(Date.now() + n * 864e5).toISOString()
const checkout = (b: any) => POST(new Request('http://localhost/api/checkout', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ checkoutId: crypto.randomUUID(), billingCycle: 'monthly', gatewayToken: 'tok', billingData: { doc: '52998224725' }, ...b }) }))
function rede() {
  const chamadas: string[] = []
  vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
    if ((o.method || 'GET') !== 'GET') chamadas.push(o.method + ' ' + u.replace(/https:\/\/[^/]+/, ''))
    return new Response(JSON.stringify({ id: 'novo', status: 'active', data: [], items: { data: [{ id: 'it', current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } }))
  })
  return chamadas
}

describe('webhook de pagamento', () => {
  it('estorno derruba o plano em qualquer dia do ano em que a compra foi feita', async () => {
    const ignorados: string[] = []
    for (let i = 0; i < 365; i++) {
      const t = new Date(Date.UTC(2027, 0, 1 + i, 15))
      vi.useFakeTimers({ now: t, toFake: ['Date'] })
      Object.assign(sub(), { status: 'pending', current_period_end: null, cancel_at_period_end: false }); h.db.webhook_events = []
      await ev({ type: 'subscription.activated', paymentId: 'in1' })
      vi.setSystemTime(+t + 2 * 864e5)
      const r = await ev({ type: 'payment.refunded', paidAt: new Date(+t - 5000).toISOString() })
      if (r.ignored || h.db.user_secrets[0].plan !== 'free') ignorados.push(t.toISOString().slice(0, 10))
    }
    expect(ignorados).toEqual([])
    expect(h.emails.some(e => e.includes('devolvido'))).toBe(true)
  })
  it('estorno de um ciclo que já passou continua preservando o plano', async () => {
    Object.assign(sub(), { status: 'active', current_period_end: dias(25) })
    expect((await ev({ type: 'payment.refunded', paidAt: dias(-36) })).ignored).toBe('refund_of_past_cycle')
  })
  it('cartão falha e depois passa: avisa o cliente e refaz a cota do plano pago', async () => {
    Object.assign(sub(), { status: 'active', current_period_end: dias(-0.1) })
    await ev({ type: 'payment.failed', billingReason: 'subscription_cycle' })
    expect([sub().status, h.db.user_secrets[0].plan, h.quota.at(-1), h.emails.length]).toEqual(['past_due', 'free', 'GRATIS', 1])
    await ev({ type: 'subscription.renewed', paymentId: 'in2' })
    expect([sub().status, h.db.user_secrets[0].plan, h.quota.at(-1)]).toEqual(['active', 'premium', 'm'])
  })
  it('renovação em dia não mexe na cota', async () => {
    Object.assign(sub(), { status: 'active', current_period_end: dias(1) })
    await ev({ type: 'subscription.renewed', paymentId: 'in2' })
    expect(h.quota).toEqual([])
  })
  it('compra abandonada não faz a renovação paga ser descartada', async () => {
    Object.assign(sub(), { status: 'expired', current_period_end: dias(-1) })
    h.db.subscriptions.push({ id: 's2', user_id: 'u1', plan: 'Premium', status: 'expired', created_at: '2026-02-01T00:00:00Z', current_period_end: null })
    await ev({ type: 'subscription.renewed', paymentId: 'in3' })
    expect([sub().status, h.db.user_secrets[0].plan, h.cancel]).toEqual(['active', 'premium', []])
  })
  it('falha antiga entregue depois do pagamento é ignorada; perto do vencimento vale', async () => {
    Object.assign(sub(), { status: 'active', current_period_end: dias(30) })
    expect((await ev({ type: 'payment.failed' })).ignored).toBe('stale_payment_failure')
    expect(sub().status).toBe('active')
    sub().current_period_end = dias(2)
    await ev({ type: 'payment.failed' })
    expect(sub().status).toBe('past_due')
  })
  it('Mercado Pago: sinal + 1º pagamento valem um mês; o 2º pagamento renova', async () => {
    const mp = (e: any) => ev(e, 'mercadopago')
    await mp({ type: 'subscription.activated', activationSignalOnly: true })
    const fim = sub().current_period_end
    expect((await mp({ type: 'subscription.activated', paymentId: '1' })).ignored).toBe('first_payment_of_signaled_activation')
    expect(sub().current_period_end).toBe(fim)
    await mp({ type: 'subscription.activated', paymentId: '2' })
    expect(sub().current_period_end > fim).toBe(true)
  })
  it('cancelada pelo gateway avisa uma vez; a já cancelada no site não repete', async () => {
    Object.assign(sub(), { status: 'active', current_period_end: dias(10) })
    await ev({ type: 'subscription.cancelled' }); await ev({ type: 'subscription.cancelled' })
    expect(h.emails).toEqual(['Sua assinatura Premium foi cancelada'])
  })
})

describe('checkout', () => {
  it('erro ao ler a assinatura atual não cria uma segunda', async () => {
    const c = rede(); sub().status = 'active'; h.erroSelect = 'ativa'
    expect((await checkout({ planId: 'm', finalPrice: 149 })).status).toBe(500)
    expect([c, h.db.subscriptions.length]).toEqual([[], 1])
  })
  it('em atraso: assinar o mesmo plano cria a nova e cancela a atrasada', async () => {
    const c = rede(); Object.assign(sub(), { status: 'past_due', current_period_end: dias(-1) })
    expect((await checkout({ planId: 'm' })).status).toBe(200)
    expect([sub().status, sub().cancel_at_period_end, h.db.subscriptions.length]).toEqual(['cancelled', false, 2])
    expect(c.some(x => x.startsWith('DELETE') && x.includes('subscriptions/gw'))).toBe(true)
  })
  it('em dia: assinar o mesmo plano continua recusado', async () => {
    rede(); Object.assign(sub(), { status: 'active', current_period_end: dias(9) })
    expect((await checkout({ planId: 'm' })).status).toBe(409)
  })
  it('vencida aqui mas viva no gateway é encerrada quando o cliente assina de novo', async () => {
    const c = rede(); Object.assign(sub(), { status: 'expired', current_period_end: dias(-20) })
    expect((await checkout({ planId: 'm' })).status).toBe(200)
    expect([sub().status, c.some(x => x.startsWith('DELETE') && x.includes('subscriptions/gw'))]).toEqual(['cancelled', true])
  })
  it('anual para mensal é bloqueado também na Stripe e no Asaas', async () => {
    for (const g of ['stripe', 'asaas']) {
      const c = rede(); h.settings.gateway_nacional_padrao = g
      Object.assign(sub(), { gateway: g, status: 'active', billing_cycle: 'annual', plan: 'Produtor PRO', price: 758.4, current_period_end: dias(300) })
      expect([(await checkout({ planId: 'm' })).status, c]).toEqual([409, []])
    }
  })
  it('moeda diferente da exibida pede nova confirmação', async () => {
    rede(); h.db.subscriptions = []; h.pais = 'AR'
    const r = await checkout({ planId: 'p', finalPrice: 79, displayCurrency: 'BRL' })
    expect([r.status, (await r.json()).code]).toEqual([409, 'price_changed'])
    expect((await checkout({ planId: 'p', finalPrice: 15, displayCurrency: 'USD' })).status).toBe(200)
  })
})
