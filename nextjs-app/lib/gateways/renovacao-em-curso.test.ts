// Achados da rodada 12 (31/12/2026) sobre renovação em curso, cupom, bloqueio, duas abas e estorno.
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
import { pagarmeAdapter } from '@/lib/gateways/pagarme'
const cartao = { gatewayToken: 't', billingData: { doc: '52998224725' }, billingAddress: { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' } }
const paga = (chave: string) => ({ code: 'dif_gw', status: 'paid', metadata: { checkout_id: chave, destino: 'Premium|monthly' }, charges: [{ id: 'ch_' + chave, status: 'paid', amount: 3500 }] })
const adaptador = { cancelSubscription: async () => {} } as any
const evento = (gateway: any, e: any) => aplicarEventoPagamento({ supabase: createAdminClient(), gateway, adapter: adaptador, event: { eventId: 'e', gatewaySubscriptionId: 'gw', raw: {}, ...e } })
import { pararCobranca } from '@/lib/contas/parar-cobranca'
import { encerrarSubstituidas } from '@/lib/gateways/encerrar-substituidas'
import { stripeAdapter } from '@/lib/gateways/stripe'
import { montarResumo } from '@/components/ui/checkout-modal/resumo'
import { TRANSLATIONS } from '@/components/ui/checkout-textos'

const minutos = (n: number) => dias(n / 1440)
const corpo = async (r: Response) => [r.status, (await r.json()).error]

describe('renovação em curso', () => {
  for (const [nome, plano, alvo] of [['descer', 'premium', 'p'], ['subir', 'pro', 'm']] as const)
    for (const op of ['pagarme', 'stripe']) it(`${nome} na ${op} espera a renovação já cobrada`, async () => {
      assinante(op, plano, { current_period_end: minutos(-10) }); rede()
      const [status, erro] = await corpo(await comprar({ planId: alvo, diferenca: 70, ...cartao }))
      expect([status, erro]).toEqual([409, expect.stringContaining('renovação do seu plano')])
      expect([ch, h.db.subscriptions.length, sub().plan]).toEqual([[], 1, plano === 'pro' ? 'Produtor PRO' : 'Premium'])
    })
  it('depois que a renovação é registrada, descer volta a funcionar', async () => {
    assinante('pagarme', 'premium', { current_period_end: minutos(-10) }); rede()
    await evento('pagarme', { type: 'subscription.renewed', paymentId: 'in_149' })
    expect((await comprar({ planId: 'p' })).status).toBe(200)
    expect([acesso(), Number(sub().paid_price)]).toEqual(['premium', 149])
  })
  it('sem operadora (cupom de 100%) não há renovação a esperar', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null, price: 0, paid_price: null, current_period_end: minutos(-10) }); rede()
    expect((await comprar({ planId: 'm', ...cartao })).status).toBe(200)
  })
})

describe('cupom de 100% em plano menor', () => {
  const cancelado = (fim: string) => {
    assinante('pagarme', 'premium', { status: 'cancelled', cancel_at_period_end: true, current_period_end: fim }); rede()
    h.db.profiles[0].plan_expires_at = fim
    h.db.coupons = [{ id: 'k', code: 'CEM', is_active: true, usage_count: 0, discount_type: 'percentage', discount_value: 100 }]
  }
  it('não derruba o plano maior que ainda está pago', async () => {
    cancelado(dias(20))
    expect(await corpo(await comprar({ planId: 'p', couponCode: 'CEM' }))).toEqual([400, expect.stringContaining('cupom não pode ser usado')])
    expect([acesso(), h.db.subscriptions.length]).toEqual(['premium', 1])
  })
  it('vale depois que ele termina, e vale para o mesmo plano', async () => {
    cancelado(minutos(-1))
    expect((await comprar({ planId: 'p', couponCode: 'CEM' })).status).toBe(200)
    expect(acesso()).toBe('pro')
    cancelado(dias(20)); h.db.subscriptions.length = 1
    expect((await comprar({ planId: 'm', couponCode: 'CEM' })).status).toBe(200)
  })
  it('a tela avisa em vez de prometer', () => {
    for (const [lang, texto] of [['pt', 'Remova o cupom'], ['es', 'Quita el cupón']] as const) {
      const r = montarResumo({
        plan: { id: 'p', name: 'Produtor PRO', price: 79 } as any, planName: 'Produtor PRO', billingCycle: 'monthly', isNativePlanSwitch: false, lang, t: TRANSLATIONS[lang] as any,
        gatewayConfig: { unitPrice: 79, fullPrice: 79, currency: 'BRL', descidaEm: dias(20) } as any, coupon: { discount_type: 'percentage', discount_value: 100 } as any,
      })
      expect(r.descidaTexto).toContain(texto)
    }
  })
})

describe('código da operadora não gravado', () => {
  const op = (achado: string | null) => {
    const cancelados: string[] = []
    vi.stubGlobal('fetch', async (u: string, o: any = {}) => {
      if (o.method === 'DELETE') { cancelados.push(u.split('/').pop()!); return new Response('{}') }
      return new Response(JSON.stringify({ data: achado && u.includes('page=1') ? [{ id: achado, code: 's1', metadata: { subscription_id: 's1' }, created_at: new Date().toISOString() }] : [] }))
    })
    return cancelados
  }
  it('bloquear a conta procura e cancela na operadora', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null }); const cancelados = op('sub_perdida')
    expect(await pararCobranca(createAdminClient() as any, ['u1'])).toEqual({ canceladas: 1, falhas: [] })
    expect([cancelados, sub().status, sub().gateway_subscription_id]).toEqual([['sub_perdida'], 'cancelled', 'sub_perdida'])
  })
  it('se ela não existe lá, encerra só aqui', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null }); const cancelados = op(null)
    expect(await pararCobranca(createAdminClient() as any, ['u1'])).toEqual({ canceladas: 1, falhas: [] })
    expect(cancelados).toEqual([])
  })
  it('operadora fora do ar: diz que falhou, em vez de dar por encerrada', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null }); vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }))
    expect((await pararCobranca(createAdminClient() as any, ['u1'])).falhas).toEqual(['s1'])
    expect([sub().status, falhas()]).toEqual(['active', ['block_cancel_failed']])
  })
  it('a de cupom de 100% não vai à operadora', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null, price: 0 }); let idas = 0; vi.stubGlobal('fetch', async () => { idas++; return new Response('{}', { status: 503 }) })
    expect([(await pararCobranca(createAdminClient() as any, ['u1'])).canceladas, idas]).toEqual([1, 0])
  })
  it('a substituída por outra também é procurada', async () => {
    assinante('pagarme', 'pro', { gateway_subscription_id: null }); const cancelados = op('sub_perdida')
    expect(await encerrarSubstituidas({ supabase: createAdminClient() as any, sub: { id: 'nova', user_id: 'u1', created_at: dias(0), gateway: 'pagarme' } })).toBe(0)
    expect([cancelados, sub().status]).toEqual([['sub_perdida'], 'cancelled'])
  })
})

it('cancelada e cobrada de novo: o ciclo vale, a operadora é mandada parar e a equipe é avisada', async () => {
  assinante('pagarme', 'pro', { status: 'cancelled', cancel_at_period_end: true, current_period_end: dias(1) }); rede()
  const cancels: string[] = []; const adapter = { cancelSubscription: async (i: string) => { cancels.push(i) } } as any
  const e = (id: string) => aplicarEventoPagamento({ supabase: createAdminClient(), gateway: 'pagarme', adapter, event: { type: 'subscription.activated', eventId: id, paymentId: 'fat1', gatewaySubscriptionId: 'gw', raw: {} } as any })
  await e('charge'); await e('invoice')
  expect([sub().status, cancels, falhas()]).toEqual(['cancelled', ['gw'], ['payment_after_cancel']])
  expect(new Date(sub().current_period_end).getTime()).toBeGreaterThan(Date.now() + 27 * 864e5)
})

it('duas abas subindo de plano: a diferença sai uma vez só', async () => {
  assinante('pagarme', 'pro'); rede()
  let soltar: any, chegar: any; const solta = new Promise<void>(r => { soltar = r }), chegou = new Promise<void>(r => { chegar = r })
  const cli = await import('@/lib/supabase-admin'), original = cli.createAdminClient; let segura = true
  const esp = vi.spyOn(cli, 'createAdminClient').mockImplementation((() => {
    const b: any = original(), minha = segura
    return { ...b, from: (t: string) => { const q = b.from(t), ins = q.insert
      if (minha && t === 'subscriptions') q.insert = (x: any) => { const r = ins(x), s = r.single; r.single = async () => { chegar(); await solta; return s() }; return r }
      return q } }
  }) as any)
  const aba2 = comprar({ planId: 'm', diferenca: 35, checkoutId: 'c2' })
  await chegou; segura = false
  const aba1 = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })
  naOperadora = [paga('c1')]; soltar()
  const r2 = await corpo(await aba2); esp.mockRestore()
  expect([aba1.status, r2, pedidos.length]).toEqual([200, [409, expect.stringContaining('Sua assinatura mudou')], 1])
  expect(h.db.subscriptions.some((s: any) => s.id === 'c2')).toBe(false)
})

describe('contestação e estorno', () => {
  const estorno = (o: any) => evento('pagarme', { type: 'payment.refunded', ...o })
  it('contestação de um ciclo antigo mantém o plano e avisa a equipe; estorno comum não avisa', async () => {
    assinante('pagarme', 'pro'); rede()
    await estorno({ paidAt: dias(-46) }); expect(falhas()).toEqual([])
    await estorno({ eventId: 'cb', paidAt: dias(-46), contestacao: true })
    expect([sub().status, acesso(), falhas()]).toEqual(['active', 'pro', ['chargeback_past_cycle']])
  })
  const comDiferenca = async (diferencasPagas: any, e: any = {}, linha: any = {}) => {
    assinante('pagarme', 'premium', linha); rede()
    await aplicarEventoPagamento({ supabase: createAdminClient(), gateway: 'pagarme', adapter: { cancelSubscription: async () => {}, diferencasPagas } as any, event: { type: 'payment.refunded', eventId: 'x', gatewaySubscriptionId: 'gw', paidAt: dias(-15), raw: {}, ...e } as any })
    return falhas()
  }
  it('mensalidade estornada com diferença paga no ciclo: a equipe é avisada', async () => {
    expect(await comDiferenca(async () => [{ chave: 'c', destino: 'x', valor: 35, em: dias(-5) }])).toEqual(['plan_difference_to_refund'])
    expect(acesso()).toBe('free')
  })
  it('não dá para conferir: avisa por garantia', async () => {
    expect(await comDiferenca(async () => { throw new Error('fora') })).toEqual(['plan_difference_to_refund'])
  })
  it('na Stripe, a data da última troca paga serve de sinal', async () => {
    expect(await comDiferenca(undefined, {}, { plan_changed_event_created_at: Date.now() / 1000 - 5 * 86400 })).toEqual(['plan_difference_to_refund'])
  })
  it('sem diferença, diferença de ciclo antigo ou desistência: nenhum aviso', async () => {
    expect(await comDiferenca(async () => [])).toEqual([])
    expect(await comDiferenca(async () => [{ chave: 'c', destino: 'x', valor: 35, em: dias(-60) }])).toEqual([])
    expect(await comDiferenca(async () => [{ chave: 'c', destino: 'x', valor: 35, em: dias(-5) }], { desistencia: true })).toEqual([])
  })
  it('as duas operadoras marcam a contestação', async () => {
    const pg = await pagarmeAdapter('k').validateWebhook(JSON.stringify({ id: 'e', type: 'charge.chargedback', data: { id: 'ch', paid_at: dias(-40), invoice: { subscriptionId: 'gw' } } }), { authorization: 'Basic ' + Buffer.from('u:s').toString('base64') }, 'u:s')
    expect(pg).toMatchObject({ type: 'payment.refunded', contestacao: true })
    const corpoStripe = JSON.stringify({ id: 'e', type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_1', status: 'needs_response' } } }), t = Math.floor(Date.now() / 1000)
    vi.stubGlobal('fetch', async (u: string) => new Response(JSON.stringify(u.includes('invoice_payments') ? { data: [{ invoice: 'in_1' }] } : { id: 'in_1', billing_reason: 'subscription_cycle', created: 1, parent: { subscription_details: { subscription: 'sub_1' } } })))
    const st = await stripeAdapter('k').validateWebhook(corpoStripe, { 'stripe-signature': `t=${t},v1=${crypto.createHmac('sha256', 'w').update(`${t}.${corpoStripe}`).digest('hex')}` }, 'w')
    expect(st).toMatchObject({ type: 'payment.refunded', contestacao: true })
  })
})
