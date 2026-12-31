// Regra do dono: duas desistências em 12 meses e a próxima assinatura espera a equipe.
import { it, expect, vi, beforeEach } from 'vitest'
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
   upsert:async(x:any)=>{h.db[t]=[...h.db[t].filter((r:any)=>r.user_id!==x.user_id),x];return{error:null}},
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
import { desistenciasRecentes, esperaLiberacao } from './desistencias-repetidas'
import { createAdminClient } from '@/lib/supabase-admin'

const dias = (n: number) => new Date(Date.now() + n * 86400000).toISOString()
/** Contratou há n dias e desistiu 2 dias depois. */
const desistiu = (id: string, n: number, o: any = {}) => ({ id, user_id: 'u1', status: 'cancelled', cancel_at_period_end: false, gateway_subscription_id: 'g' + id, gateway: 'pagarme', plan: 'Produtor PRO', price: 79, currency: 'BRL', billing_cycle: 'monthly', created_at: dias(-n), current_period_end: dias(2 - n), credit_from: null, ...o })
const pedido = () => h.db.liberacoes_assinatura?.[0]
const chamar = (rota: any) => rota(new Request('http://localhost/x', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify({ checkoutId: 'c', planId: 'p', billingCycle: 'monthly' }) }))
const espera = (doc: string | null = null) => esperaLiberacao(createAdminClient(), 'u1', doc)
beforeEach(() => {
  h.db = { plans: [{ id: 'p', name: 'Produtor PRO', price: 79, is_active: true, max_ads: 15 }], profiles: [{ id: 'u1', country: 'Brasil' }], user_secrets: [{ id: 'u1', plan: 'free' }], subscriptions: [desistiu('a', 100), desistiu('b', 10)] }
  h.settings = { gateway_nacional_padrao: 'pagarme', pagarme_api_key: 'k', pagarme_pub_key: 'p', gateway_internacional_padrao: 'stripe' }
  for (const m of ['info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})

it('conta só o que foi desistência nos últimos 12 meses', () => {
  const linhas = [desistiu('a', 10), desistiu('velha', 400),
    desistiu('cancelou depois', 60, { current_period_end: dias(-20) }), desistiu('cancelou a renovação', 10, { cancel_at_period_end: true }),
    desistiu('nunca cobrada', 10, { gateway_subscription_id: null }), desistiu('troca paga com os dias da primeira', 9, { credit_from: 'a' })]
  expect(desistenciasRecentes(linhas).map(l => l.id)).toEqual(['a'])
})
it('desistir da troca para o anual conta, meses depois da contratação', () => {
  const troca = (d: number) => new Date(dias(d)).getTime() / 1000
  const l = [desistiu('troca', 200, { gateway: 'stripe', current_period_end: dias(-3), plan_changed_event_created_at: troca(-6) }), desistiu('encerrou bem depois', 200, { current_period_end: dias(-3), plan_changed_event_created_at: troca(-90) })]
  expect(desistenciasRecentes(l).map(x => x.id)).toEqual(['troca'])
})
it('uma desistência não muda nada', async () => {
  h.db.subscriptions.length = 1
  expect([await espera(), pedido()]).toEqual([false, undefined])
})
it('duas: as duas rotas recusam antes de cobrar e o pedido é registrado uma vez', async () => {
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
  const i = await chamar(INIT); const quando = pedido().pedido_em; const r = await chamar(POST)
  expect([i.status, r.status, (await r.json()).code, fetch.mock.calls.length]).toEqual([409, 409, 'withdraw_approval', 0])
  expect([pedido().decisao, pedido().desistencias, pedido().pedido_em]).toEqual([null, 2, quando])
  vi.unstubAllGlobals()
})
it('liberada passa; recusada continua esperando sem novo pedido', async () => {
  h.db.liberacoes_assinatura = [{ user_id: 'u1', decisao: 'liberada', decidido_em: dias(-1) }]
  expect(await espera()).toBe(false)
  h.db.liberacoes_assinatura = [{ user_id: 'u1', decisao: 'recusada', decidido_em: dias(-1) }]
  expect([await espera(), pedido().decisao]).toEqual([true, 'recusada'])
})
it('desistiu de novo depois de liberada: pede outra vez', async () => {
  h.db.liberacoes_assinatura = [{ user_id: 'u1', decisao: 'liberada', decidido_em: dias(-30) }]
  expect([await espera(), pedido().decisao]).toEqual([true, null])
})
it('mesmo CPF em outra conta também conta', async () => {
  h.db.subscriptions = [desistiu('a', 100, { user_id: 'outro', payer_doc_hash: 'x' }), desistiu('b', 10, { payer_doc_hash: 'x' })]
  expect([await espera(), await espera('x')]).toEqual([false, true])
})
it('quem já é assinante troca de plano sem esperar', async () => {
  h.db.subscriptions.push(desistiu('c', 5, { status: 'active', current_period_end: dias(25) })); h.db.plans.push({ id: 'm', name: 'Premium', price: 149, is_active: true })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
  await chamar(INIT); expect(pedido()).toBeUndefined(); vi.unstubAllGlobals()
})

it('trocar de plano perto do fim do período não conta como desistência', () => {
  // Assinou há 3 dias com 5 dias de crédito e trocou hoje: a antiga guarda o fim original.
  const trocada = desistiu('trocada', 3, { current_period_end: dias(2), updated_at: dias(0) })
  const devolvida = desistiu('devolvida', 3, { current_period_end: dias(-1), updated_at: dias(-1) })
  expect(desistenciasRecentes([trocada, devolvida]).map(l => l.id)).toEqual(['devolvida'])
  // Dias depois, com o fim já passado, continua não contando.
  expect(desistenciasRecentes([desistiu('trocada', 30, { current_period_end: dias(-25), updated_at: dias(-27) })])).toEqual([])
})
