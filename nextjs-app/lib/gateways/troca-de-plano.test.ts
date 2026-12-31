// Regra do dono (30/12/2026): descer só vale no fim do ciclo pago; subir cobra a diferença e vale na hora.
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
import { POST as INIT } from '@/app/api/checkout/init/route'
import { aplicarEventoPagamento } from '@/lib/gateways/webhook-handler'
import { createAdminClient } from '@/lib/supabase-admin'
import { montarResumo } from '@/components/ui/checkout-modal/resumo'
import { TRANSLATIONS } from '@/components/ui/checkout-textos'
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
const previsao = (planId: string, billingCycle = 'monthly') => INIT(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ planId, billingCycle }) })).then(r => r.json())
const acesso = () => h.db.user_secrets[0].plan
const falhas = () => (h.db.webhook_failures || []).map((f: any) => f.reason)
const renovar = (gateway: any) => aplicarEventoPagamento({ supabase: createAdminClient(), gateway, adapter: { cancelSubscription: async () => {} } as any, event: { type: 'subscription.renewed', eventId: 'e1', paymentId: 'f1', gatewaySubscriptionId: 'gw', raw: null } })

it.each(['pagarme', 'stripe'])('%s: descer mantém o plano atual, sem cobrar, e o menor começa na renovação', async g => {
  assinante(g, 'premium'); rede()
  expect(await previsao('p')).toMatchObject({ isNativePlanSwitch: true, planoMenor: true, descidaEm: sub().current_period_end, diferenca: null })
  expect((await comprar({ planId: 'p' })).status).toBe(200)
  expect([acesso(), sub().plan, sub().price, sub().paid_price, pedidos.length, h.quota]).toEqual(['premium', 'Produtor PRO', 79, 149, 0, []])
  await renovar(g)
  expect([acesso(), h.db.user_secrets[0].plan_id, sub().paid_price, h.quota]).toEqual(['pro', 'p', 79, ['p']])
})
it('descer com o plano atual em promoção mais barata que o menor também não cobra', async () => {
  assinante('pagarme', 'premium', { price: 74.5, paid_price: 74.5 }); rede()
  expect((await comprar({ planId: 'p' })).status).toBe(200)
  expect([acesso(), pedidos.length, sub().paid_price]).toEqual(['premium', 0, 74.5])
})
it('descer mudando para o anual: segue no atual até o fim e só então cobra', async () => {
  assinante('pagarme', 'premium'); rede()
  const p = await previsao('p', 'annual')
  expect([p.isNativePlanSwitch, p.credito.dias, !!p.descidaEm]).toEqual([false, 15, true])
  const r = await comprar({ planId: 'p', billingCycle: 'annual', gatewayToken: 't', billingData: { doc: '52998224725' }, billingAddress: { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' } })
  expect([r.status, acesso(), h.db.subscriptions[1].status, h.quota]).toEqual([200, 'premium', 'active', []])
  expect(h.emails[0]).toContain('marcada para')
})
it('Pagar.me: subir cobra só a diferença, libera na hora e atualiza as próximas cobranças', async () => {
  assinante('pagarme', 'pro'); rede()
  expect((await previsao('m')).diferenca).toMatchObject({ pagoNoCiclo: 79 })
  const r = await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })
  expect(r.status).toBe(200)
  // Faltam 15 de 30 dias: metade de 149 - 79.
  expect(pedidos).toMatchObject([{ chave: 'pagarme-dif-c1', code: 'dif_gw', customer_id: 'cus', items: [{ amount: 3500 }], payments: [{ credit_card: { card_id: 'card', installments: 1 } }] }])
  expect([acesso(), sub().plan, sub().price, sub().paid_price, h.quota]).toEqual(['premium', 'Premium', 149, 149, ['m']])
  expect(ch.some(x => x.startsWith('PUT') && x.includes('/subscriptions/gw/items/it'))).toBe(true)
  expect(h.emails).toHaveLength(1)
})
it('cobra a partir do que foi pago: promoção paga mais, descida desfeita não paga nada', async () => {
  assinante('pagarme', 'pro', { paid_price: 39.5 }); rede()
  await comprar({ planId: 'm', diferenca: 54.75 }); expect(pedidos[0].items[0].amount).toBe(5475)
  assinante('pagarme', 'premium', { plan: 'Produtor PRO', price: 79, paid_price: 149 }); rede()
  expect((await comprar({ planId: 'm' })).status).toBe(200)
  expect([pedidos.length, sub().plan, sub().price, acesso()]).toEqual([0, 'Premium', 149, 'premium'])
})
it.each(['pagarme', 'stripe'])('%s: comprou na promoção, marcou a descida e desistiu dela: não paga nada para voltar', async g => {
  assinante(g, 'premium', { plan: 'Produtor PRO', price: 79, paid_price: 74.5 }); rede()
  const corpos: string[] = []; const f = fetch
  vi.stubGlobal('fetch', (u: string, o: any = {}) => { if ((o.method || 'GET') !== 'GET') corpos.push(String(o.body)); return f(u, o) })
  expect(await previsao('m')).toMatchObject({ isNativePlanSwitch: true, planoMenor: false, descidaEm: null, cobrancaHoje: null, diferenca: { pagoNoCiclo: 0, fracao: 0 } })
  expect((await comprar({ planId: 'm', finalPrice: 149, displayCurrency: 'BRL' })).status).toBe(200)
  expect([pedidos.length, sub().plan, sub().price, sub().paid_price, acesso()]).toEqual([0, 'Premium', 149, 74.5, 'premium'])
  expect(corpos.join()).not.toContain('always_invoice')
})
it('não cobra valor que a tela não mostrou', async () => {
  assinante('pagarme', 'pro'); rede()
  for (const diferenca of [undefined, 20]) expect((await comprar({ planId: 'm', diferenca })).status).toBe(409)
  expect([pedidos.length, acesso(), sub().price]).toEqual([0, 'pro', 79])
})
it('cartão recusado ou em análise: nada muda e o plano atual continua', async () => {
  for (const s of ['failed', 'pending', 422]) {
    assinante('pagarme', 'pro'); rede([s]); h.db.subscriptions.length = 1
    const r = await comprar({ planId: 'm', diferenca: 35 })
    expect([s, r.status, acesso(), sub().plan, sub().price, ch.some(x => x.startsWith('PUT'))]).toEqual([s, 402, 'pro', 'Produtor PRO', 79, false])
  }
})
it('resposta perdida: repete com a mesma chave; sem certeza, não libera e avisa a equipe', async () => {
  assinante('pagarme', 'pro'); rede(['rede', 'paid'])
  expect((await comprar({ planId: 'm', diferenca: 35 })).status).toBe(200)
  expect(new Set(pedidos.map(p => p.chave)).size).toBe(1); expect(pedidos).toHaveLength(2)
  assinante('pagarme', 'pro'); h.db.subscriptions.length = 1; rede([500, 500])
  expect((await comprar({ planId: 'm', diferenca: 35 })).status).toBe(502)
  expect([acesso(), falhas()]).toEqual(['pro', ['plan_difference_unconfirmed']])
})
it('diferença paga e preço futuro não atualizado: libera o plano e avisa a equipe', async () => {
  assinante('pagarme', 'pro'); rede([], 500)
  expect((await comprar({ planId: 'm', diferenca: 35 })).status).toBe(200)
  expect([acesso(), falhas()]).toEqual(['premium', ['plan_price_update_failed']])
})
it('ciclo vencendo: espera a renovação em curso', async () => {
  assinante('pagarme', 'pro', { current_period_end: dias(-0.01) }); rede()
  expect([(await comprar({ planId: 'm', diferenca: 35 })).status, pedidos.length]).toEqual([409, 0])
})

const pagaPerdida = (chave: string, valor = 35, o: any = {}) => ({ code: 'dif_gw', status: 'paid', metadata: { checkout_id: chave, destino: 'Premium|monthly' }, charges: [{ id: 'ch_' + chave, status: 'paid', amount: valor * 100 }], ...o })
it('cobrou e a resposta se perdeu: outra janela usa o pagamento em vez de cobrar de novo', async () => {
  assinante('pagarme', 'pro'); rede([500, 500])
  expect((await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })).status).toBe(502)
  naOperadora = [pagaPerdida('c1')]
  rede()
  expect((await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c2' })).status).toBe(200)
  expect([pedidos.length, acesso(), sub().plan, sub().price]).toEqual([0, 'premium', 'Premium', 149])
  // O pagamento fica usado: não desconta de novo numa subida futura.
  expect(h.db.subscriptions.find((s: any) => s.id === 'c1').status).toBe('switch_applied')
  expect(h.db.subscriptions.find((s: any) => s.id === 'c1').user_id).toBe('u1')
})
it('a operadora confirma a cobrança cuja resposta se perdeu: libera na mesma tentativa', async () => {
  assinante('pagarme', 'pro'); rede([500, 500])
  const original = globalThis.fetch
  vi.stubGlobal('fetch', async (u: string, o: any) => { const r = await original(u, o); if (u.endsWith('/orders')) naOperadora = [pagaPerdida('c1')]; return r })
  expect((await comprar({ planId: 'm', diferenca: 35, checkoutId: 'c1' })).status).toBe(200)
  expect([acesso(), falhas()]).toEqual(['premium', []])
})
it('desconta só o que foi pago e não usado; devolvido, já usado ou de outra assinatura não conta', async () => {
  assinante('pagarme', 'pro'); rede()
  h.db.subscriptions.push({ id: 'usada', user_id: 'u1', status: 'switch_applied', created_at: dias(-9) })
  naOperadora = [pagaPerdida('usada'), pagaPerdida('devolvida', 35, { charges: [{ id: 'x', status: 'canceled', amount: 3500, canceled_amount: 3500 }] }),
    pagaPerdida('alheia', 35, { code: 'dif_outra' }), pagaPerdida('valeu', 35, { metadata: { checkout_id: 'valeu', destino: 'Produtor PRO|monthly' } }), pagaPerdida('parcial', 10)]
  expect((await comprar({ planId: 'm', diferenca: 35 })).status).toBe(200)
  expect(pedidos.map(p => p.items[0].amount)).toEqual([2500])
  expect(pedidos[0].metadata.destino).toBe('Premium|monthly')
})
it('sem conseguir conferir os pagamentos anteriores, não cobra', async () => {
  assinante('pagarme', 'pro'); rede(); buscaFora = true
  expect((await comprar({ planId: 'm', diferenca: 35 })).status).toBe(502)
  expect([pedidos.length, acesso()]).toEqual([0, 'pro'])
})
it('Stripe: antes de confirmar, a janela recebe quanto sai hoje do cartão', async () => {
  assinante('stripe', 'pro'); rede(); previa = { amount_due: 3512 }
  expect((await previsao('m')).cobrancaHoje).toEqual({ valor: 35.12, preco: 149, precoAtual: 79 })
  previa = null
  expect((await previsao('m')).cobrancaHoje).toMatchObject({ valor: null })
  assinante('stripe', 'premium')
  expect((await previsao('p')).cobrancaHoje).toBeNull()
})

const mesGratis = { price: 0, paid_price: null, gateway_subscription_id: null, created_at: dias(-10), current_period_end: dias(20) }
const pagar = (billingCycle: string, finalPrice: number, primeiraCobranca?: string) => comprar({ planId: 'm', billingCycle, finalPrice, displayCurrency: 'BRL', primeiraCobranca,
  gatewayToken: 't', billingData: { doc: '52998224725' }, billingAddress: { cep: '01310100', street: 'r', number: '1', neighborhood: 'b', city: 'c', state: 'SP' } })
it.each([['pagarme', 'monthly', 149], ['pagarme', 'annual', 1430.4], ['stripe', 'monthly', 149], ['stripe', 'annual', 1430.4]])('mês grátis do cupom, %s %s: a tela e a compra dão os mesmos dias', async (operadora, ciclo, preco) => {
  assinante(operadora, 'premium', mesGratis); rede()
  const p = await previsao('m', ciclo)
  expect(p.credito.dias).toBeGreaterThanOrEqual(20)
  expect((await pagar(ciclo, preco, p.credito.primeiraCobranca)).status).toBe(200)
  const nova = h.db.subscriptions.find((s: any) => s.status === 'active')
  expect(nova).toMatchObject({ billing_cycle: ciclo, credit_days: p.credito.dias })
  // Já pagando, mas ainda nos dias grátis: ir para o anual, ou cancelar e voltar, mantém a mesma data.
  Object.assign(nova, { status: 'cancelled', cancel_at_period_end: true })
  expect((await previsao('m', ciclo)).credito).toMatchObject({ primeiraCobranca: p.credito.primeiraCobranca })
})
it('mês grátis em operadora que cobra na hora: recusa em vez de tirar os dias', async () => {
  assinante('mercadopago', 'premium', mesGratis); h.settings.mp_access_token = 'k'; h.settings.mp_webhook_secret = 'w'; rede()
  expect((await pagar('monthly', 149)).status).toBe(409)
  expect(h.db.subscriptions.map((s: any) => s.status)).toEqual(['active'])
})

// Decisão do dono (31/12/2026): subir dentro do 1º ciclo da promoção leva a metade também no plano maior.
const naPromo = (g: string, o: any = {}) => { assinante(g, 'pro', { paid_price: 39.5, promo_full_price: 79, ...o }); h.settings.promo_primeiro_ciclo_ativo = '1' }
const textoDaTela = async (planId: string, coupon: any = null) => {
  const g = await previsao(planId)
  return montarResumo({ plan: { id: 'm', name: 'Premium', price: 149 }, planName: 'Premium', billingCycle: 'monthly', gatewayConfig: g, coupon, isNativePlanSwitch: g.isNativePlanSwitch, lang: 'pt', t: TRANSLATIONS.pt })
}
it('promoção na subida, Pagar.me: cobra a diferença até a metade do Premium, e a tela mostra o mesmo', async () => {
  naPromo('pagarme'); rede()
  const tela = await textoDaTela('m')
  expect([tela.diferenca, tela.finalPrice, tela.promoNaDiferenca, tela.promoVenceu]).toEqual([17.5, 149, true, false]) // (74,50 - 39,50) por 15 de 30 dias
  expect((await comprar({ planId: 'm', diferenca: tela.diferenca, finalPrice: tela.finalPrice, displayCurrency: 'BRL' })).status).toBe(200)
  expect(pedidos.map(p => p.items[0].amount)).toEqual([1750])
  expect([acesso(), sub().plan, sub().price, sub().paid_price, sub().promo_full_price]).toEqual(['premium', 'Premium', 149, 74.5, null])
  await renovar('pagarme'); expect(sub().paid_price).toBe(149)
})
it('promoção na subida, Stripe: os dias pagos rendem pelo preço da metade, sem cobrar agora', async () => {
  naPromo('stripe'); rede()
  const g = await previsao('m'); expect([g.isNativePlanSwitch, g.promoNaSubida, g.cobrancaHoje]).toEqual([false, true, null])
  expect(g.credito.dias).toBeGreaterThanOrEqual(7); expect(g.credito.dias).toBeLessThanOrEqual(8) // 19,75 de saldo / 74,50 por 30 dias
  h.settings.promo_primeiro_ciclo_ativo = '0'; expect((await previsao('m')).credito.dias).toBeLessThan(g.credito.dias)
})
it('promoção na subida, Stripe com o reajuste ainda pendente: não deixa a Stripe cobrar pelo preço cheio', async () => {
  naPromo('stripe', { price: 39.5, promo_first_cycle_pending: true }); rede()
  expect((await previsao('m')).isNativePlanSwitch).toBe(false)
  expect((await comprar({ planId: 'm', gatewayToken: 'pm', finalPrice: 149, displayCurrency: 'BRL', billingData: { name: 'A' } })).status).toBe(200)
  expect(ch.join()).not.toContain('/items/')
})
it.each([
  ['promoção desligada', {}, '0', 'monthly'], ['já renovou pelo preço cheio', { paid_price: 79 }, '1', 'monthly'],
  ['nunca teve a promoção', { promo_full_price: null }, '1', 'monthly'], ['muda para o anual', {}, '1', 'annual'], ['em atraso', { status: 'past_due' }, '1', 'monthly'],
])('sem a metade na subida: %s', async (_n, o, ligada, ciclo) => {
  naPromo('pagarme', o); h.settings.promo_primeiro_ciclo_ativo = ligada; rede()
  expect((await previsao('m', ciclo)).promoNaSubida).toBe(false)
})
it('cupom e promoção na subida não se somam: cupom fraco não é gasto, cupom forte vale no lugar', async () => {
  naPromo('pagarme'); rede()
  const c = (v: number) => ({ code: 'X', discount_type: 'percentage' as const, discount_value: v })
  const fraco = await textoDaTela('m', c(1)), forte = await textoDaTela('m', c(10))
  expect([fraco.diferenca, fraco.finalPrice, fraco.promoNaDiferenca]).toEqual([17.5, 149, true])
  expect([forte.diferenca, forte.finalPrice, forte.promoNaDiferenca]).toEqual([47.3, 134.1, false])
})
it('descer dentro da promoção continua sem cobrar', async () => {
  assinante('pagarme', 'premium', { paid_price: 74.5, promo_full_price: 149 }); h.settings.promo_primeiro_ciclo_ativo = '1'; rede()
  expect((await previsao('p')).promoNaSubida).toBe(false)
  expect((await comprar({ planId: 'p' })).status).toBe(200); expect([pedidos.length, sub().paid_price, acesso()]).toEqual([0, 74.5, 'premium'])
})

// ─── Rodada 14 (31/12/2026) ───
import { POST as CANCELAR } from '@/app/api/subscriptions/cancel/route'
import { POST as DESISTIR } from '@/app/api/subscriptions/withdraw/route'
const chamar = (rota: (r: Request) => Promise<Response>) => rota(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: '{}' }))

it.each([['cancelar', CANCELAR], ['desistir', DESISTIR]] as const)('subir de plano e %s em outra aba: a segunda ação espera, e a diferença paga vira plano', async (_nome, rota) => {
  assinante('pagarme', 'pro', { gateway_subscription_id: 'gw', created_at: dias(-2) }); rede()
  const original = globalThis.fetch; let outra: Response | undefined
  vi.stubGlobal('fetch', async (u: string, o: any) => {
    // A outra aba chega no pior momento: o cartão acabou de ser cobrado.
    if (u.endsWith('/orders') && !outra) { const r = await original(u, o); outra = await chamar(rota); return r }
    return original(u, o)
  })
  const r = await comprar({ planId: 'm', diferenca: 35 })
  expect([r.status, outra!.status, acesso(), sub().status, sub().plan]).toEqual([200, 409, 'premium', 'active', 'Premium'])
  expect(ch.filter(c => c.startsWith('DELETE'))).toEqual([])
  // Terminou a troca: agora a pessoa consegue cancelar.
  expect((await chamar(CANCELAR)).status).toBe(200)
})

it('Stripe: a tela prometeu "nada hoje" e a promoção foi desligada: pede nova confirmação', async () => {
  assinante('stripe', 'pro', { price: 39.5, paid_price: 39.5, promo_full_price: 79, gateway_subscription_id: 'gw' }); rede()
  h.settings.promo_primeiro_ciclo_ativo = '1'
  expect((await previsao('m')).credito).toBeTruthy()
  h.settings.promo_primeiro_ciclo_ativo = '0'; ch = []
  const r = await comprar({ planId: 'm', finalPrice: 149, displayCurrency: 'BRL', primeiraCobranca: dias(15) })
  expect([r.status, (await r.json()).code, sub().plan]).toEqual([409, 'price_changed', 'Produtor PRO'])
  expect(ch).toEqual([])
})

it('Stripe: cupom no lugar da promoção não ganha também os dias pela metade do preço', async () => {
  assinante('stripe', 'pro', { price: 39.5, paid_price: 39.5, promo_full_price: 79, gateway_subscription_id: 'gw' }); rede()
  h.settings.promo_primeiro_ciclo_ativo = '1'
  const c = await previsao('m')
  expect(c.credito.dias).toBeGreaterThan(c.creditoComCupom.dias)
  const tela = (coupon: any) => montarResumo({ plan: h.db.plans[2], planName: 'Premium', billingCycle: 'monthly', gatewayConfig: c, coupon, isNativePlanSwitch: false, lang: 'pt', t: TRANSLATIONS.pt as any })
  expect(tela(null).credito).toEqual(c.credito)
  expect(tela({ code: 'X', discount_type: 'percentage', discount_value: 60 }).credito).toEqual(c.creditoComCupom)
})

it('renovação já cobrada na Pagar.me e aviso a caminho: espera, em vez de somar um mês a mais', async () => {
  assinante('pagarme', 'pro', { gateway_subscription_id: 'gw', current_period_end: dias(0.5) }); rede()
  const original = globalThis.fetch
  vi.stubGlobal('fetch', async (u: string, o: any) => u.includes('/invoices?')
    ? new Response(JSON.stringify({ data: [{ id: 'in2', status: 'paid', subscription: { id: 'gw' }, charge: { paid_at: dias(-0.1) } }] })) : original(u, o))
  expect((await previsao('m')).error).toMatch(/renovação/)
  const r = await comprar({ planId: 'm', diferenca: 35 })
  expect([r.status, sub().plan, pedidos.length]).toEqual([409, 'Produtor PRO', 0])
})

it('plano pago com nome novo libera o acesso pago (não vira Grátis)', () => {
  expect(['Ouro', 'Produtor PRO', 'Premium', 'Grátis', 'Gratuito', 'Produtor Grátis', 'free', '', null].map(nivelDoPlano)).toEqual(['pro', 'pro', 'premium', 'free', 'free', 'free', 'free', 'free', 'free'])
})
import { nivelDoPlano } from '@/lib/pricing/diferenca-de-plano'
