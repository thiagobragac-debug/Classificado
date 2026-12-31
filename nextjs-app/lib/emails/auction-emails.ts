import type { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/emails/send-email'
import { createAdminClient } from '@/lib/supabase-admin'
import { SITE_URL, localizedPath } from '@/lib/idioma/locale'
import { formatPrice } from '@/lib/currency'
import { rotuloLote } from '@/lib/leiloes/rotulo-lote'
import { idiomaDoDestinatario, trechoDaMensagem, type Idioma } from '@/lib/emails/message-emails'

// Avisos de leilão por e-mail: "seu lance foi superado" e "seu lance foi o
// maior". Nenhuma destas funções lança: lance e encerramento já aconteceram.

/** Chave em auth.users.user_metadata. Ausente = avisos ligados. Vale só para o lance superado. */
export const PREFERENCIA_AVISO_LANCE = 'notify_bid_email'

/** Numa disputa rápida, um aviso por lote a cada 30 minutos. */
export const JANELA_SUPERADO_MS = 30 * 60 * 1000

const umaLinha = (s: string, max = 100) => trechoDaMensagem(s, max)
const nomeDoLote = (l: { numero: string; titulo: string }) => `${rotuloLote(l.numero)} — ${umaLinha(l.titulo)}`

export function montarEmailSuperado(d: { idioma: Idioma; leilao: string; slug: string; loteId: string; numero: string; titulo: string; meuLance: number; lanceAtual: number }) {
  const lote = nomeDoLote(d)
  const brl = (v: number) => formatPrice(v, 'BRL', d.idioma)
  const link = `${SITE_URL}${localizedPath(`/leiloes/${d.slug}/${d.loteId}`, d.idioma)}`
  const perfil = `${SITE_URL}/painel#profile`
  if (d.idioma === 'es') {
    return {
      subject: `Superaron tu puja en el ${lote}`,
      text: ['Hola,', '', `Otra persona hizo una puja mayor en el ${lote}.`, '', `Remate: ${umaLinha(d.leilao)}`, `Tu puja: ${brl(d.meuLance)}`, `Puja actual: ${brl(d.lanceAtual)}`, '',
        `Para ver el lote o volver a pujar: ${link}`, '', 'Mientras el remate siga en vivo, el valor puede cambiar. Enviamos como máximo un aviso por lote cada 30 minutos.', '',
        `Si no quieres recibir estos avisos, desactívalos en: ${perfil}`, '', 'Tauze Class'].join('\n'),
    }
  }
  return {
    subject: `Seu lance foi superado no ${lote}`,
    text: ['Olá,', '', `Outra pessoa deu um lance maior no ${lote}.`, '', `Leilão: ${umaLinha(d.leilao)}`, `Seu lance: ${brl(d.meuLance)}`, `Lance atual: ${brl(d.lanceAtual)}`, '',
      `Para ver o lote ou dar outro lance: ${link}`, '', 'Enquanto o leilão estiver ao vivo, o valor pode mudar. Enviamos no máximo um aviso por lote a cada 30 minutos.', '',
      `Se não quiser receber estes avisos, desligue em: ${perfil}`, '', 'Tauze Class'].join('\n'),
  }
}

export function montarEmailMaiorLance(d: { idioma: Idioma; leilao: string; organizador?: string | null; contato?: string | null; lotes: { numero: string; titulo: string; valor: number }[] }) {
  const es = d.idioma === 'es'
  const linhas = d.lotes.map(l => `- ${nomeDoLote(l)}: ${formatPrice(l.valor, 'BRL', d.idioma)}`)
  const leilao = umaLinha(d.leilao)
  const org = d.organizador ? umaLinha(d.organizador) : ''
  const contato = d.contato ? umaLinha(d.contato, 200) : ''
  const painel = `${SITE_URL}/painel#bids`
  const perfil = `${SITE_URL}/painel#profile`
  if (es) {
    return {
      subject: d.lotes.length === 1 ? `Tu puja fue la más alta en el ${nomeDoLote(d.lotes[0])}` : `Tus pujas fueron las más altas en ${d.lotes.length} lotes`,
      text: ['Hola,', '', `El remate "${leilao}" terminó y la puja más alta registrada en el sitio fue la tuya:`, '', ...linhas, '',
        `Esto todavía no garantiza la compra. ${org || 'La casa de remates'} confirma el resultado y coordina el pago y la entrega contigo.`,
        ...(contato ? [`Contacto: ${contato}`] : []), '',
        `Verifica que tu teléfono esté actualizado: ${perfil}`, `Tus pujas: ${painel}`, '',
        'Tauze Class no es la casa de remates y nunca pide el pago de un lote.', '', 'Tauze Class'].join('\n'),
    }
  }
  return {
    subject: d.lotes.length === 1 ? `Seu lance foi o maior no ${nomeDoLote(d.lotes[0])}` : `Seus lances foram os maiores em ${d.lotes.length} lotes`,
    text: ['Olá,', '', `O leilão "${leilao}" terminou e o maior lance registrado no site foi o seu:`, '', ...linhas, '',
      `Isso ainda não garante a compra. ${org || 'A leiloeira'} confirma o resultado e combina pagamento e entrega com você.`,
      ...(contato ? [`Contato: ${contato}`] : []), '',
      `Confira se o seu telefone está atualizado: ${perfil}`, `Seus lances: ${painel}`, '',
      'O Tauze Class não é a leiloeira e nunca pede o pagamento de um lote.', '', 'Tauze Class'].join('\n'),
  }
}

export function montarEmailCancelado(d: { idioma: Idioma; leilao: string; organizador?: string | null; contato?: string | null }) {
  const leilao = umaLinha(d.leilao)
  const org = d.organizador ? umaLinha(d.organizador) : ''
  const contato = d.contato ? umaLinha(d.contato, 200) : ''
  const lances = `${SITE_URL}/painel#bids`
  if (d.idioma === 'es') {
    return {
      subject: `Remate cancelado: ${leilao}`,
      text: ['Hola,', '', `El remate "${leilao}" fue cancelado. Tus pujas en él ya no valen y no tienes que hacer nada.`, '',
        ...(contato ? [`Dudas con ${org || 'la casa de remates'}: ${contato}`, ''] : []),
        `Tus pujas: ${lances}`, '', 'Tauze Class nunca pide el pago de un lote.', '', 'Tauze Class'].join('\n'),
    }
  }
  return {
    subject: `Leilão cancelado: ${leilao}`,
    text: ['Olá,', '', `O leilão "${leilao}" foi cancelado. Seus lances nele não valem mais e você não precisa fazer nada.`, '',
      ...(contato ? [`Dúvidas com ${org || 'a leiloeira'}: ${contato}`, ''] : []),
      `Seus lances: ${lances}`, '', 'O Tauze Class nunca pede o pagamento de um lote.', '', 'Tauze Class'].join('\n'),
  }
}

async function destinatario(admin: SupabaseClient, userId: string) {
  const [auth, conta, perfil] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from('user_secrets').select('is_blocked').eq('id', userId).maybeSingle(),
    admin.from('profiles').select('country').eq('id', userId).maybeSingle(),
  ])
  if (auth.error) throw new Error(`conta ${userId}: ${auth.error.message}`)
  if (conta.error) throw new Error(`conta ${userId}: ${conta.error.message}`)
  // Conta bloqueada não recebe aviso de lance nem de vitória.
  return { email: conta.data?.is_blocked ? undefined : auth.data?.user?.email, meta: auth.data?.user?.user_metadata, idioma: idiomaDoDestinatario(perfil.data?.country) }
}

export type ResultadoSuperado = 'enviado' | 'nao-se-aplica' | 'avisado-ha-pouco' | 'desligado' | 'falhou'

/** Avisa quem tinha o maior lance antes de `bidId`. `autorId` precisa ser o dono desse lance. */
export async function avisarLanceSuperado(bidId: string, autorId: string): Promise<ResultadoSuperado> {
  const admin = createAdminClient()
  let marcado: string | null = null
  try {
    const { data: novo, error } = await admin.from('auction_lot_bids').select('id, lot_id, user_id, amount').eq('id', bidId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!novo || novo.user_id !== autorId) return 'nao-se-aplica'

    const { data: anteriores, error: e2 } = await admin.from('auction_lot_bids').select('id, user_id, amount')
      .eq('lot_id', novo.lot_id).lt('amount', novo.amount).order('amount', { ascending: false }).limit(1)
    if (e2) throw new Error(e2.message)
    const anterior = anteriores?.[0]
    if (!anterior || anterior.user_id === autorId) return 'nao-se-aplica'

    const { data: dele, error: e3 } = await admin.from('auction_lot_bids').select('amount, outbid_notified_at')
      .eq('lot_id', novo.lot_id).eq('user_id', anterior.user_id)
    if (e3) throw new Error(e3.message)
    // Já cobriu enquanto este aviso era preparado.
    if (dele?.some(b => Number(b.amount) > Number(novo.amount))) return 'nao-se-aplica'
    const limite = Date.now() - JANELA_SUPERADO_MS
    if (dele?.some(b => b.outbid_notified_at && new Date(b.outbid_notified_at).getTime() > limite)) return 'avisado-ha-pouco'

    const { data: lote } = await admin.from('auction_lots').select('lot_number, title, title_es, current_bid, auction_id').eq('id', novo.lot_id).maybeSingle()
    const { data: leilao } = lote ? await admin.from('auction_events').select('slug, title, title_es, status').eq('id', lote.auction_id).maybeSingle() : { data: null }
    if (!lote || !leilao || leilao.status !== 'live') return 'nao-se-aplica'

    const { email, meta, idioma } = await destinatario(admin, anterior.user_id)
    if (!email) return 'nao-se-aplica'
    if (meta?.[PREFERENCIA_AVISO_LANCE] === false) return 'desligado'

    const { data: reserva, error: e4 } = await admin.from('auction_lot_bids').update({ outbid_notified_at: new Date().toISOString() })
      .eq('id', anterior.id).is('outbid_notified_at', null).select('id')
    if (e4) throw new Error(e4.message)
    if (!reserva?.length) return 'avisado-ha-pouco'
    marcado = anterior.id

    const es = idioma === 'es'
    await sendEmail({ to: email, ...montarEmailSuperado({
      idioma, slug: leilao.slug, loteId: novo.lot_id, leilao: (es && leilao.title_es) || leilao.title,
      numero: lote.lot_number, titulo: (es && lote.title_es) || lote.title,
      meuLance: Number(anterior.amount), lanceAtual: Math.max(Number(lote.current_bid) || 0, Number(novo.amount)),
    }) })
    return 'enviado'
  } catch (err) {
    console.warn(`[auction-emails] aviso de lance superado NÃO enviado (${err instanceof Error ? err.message : err})`)
    // Sem desfazer a marca, o próximo lance também não o avisaria.
    if (marcado) await admin.from('auction_lot_bids').update({ outbid_notified_at: null }).eq('id', marcado)
    return 'falhou'
  }
}

/** O lance vencedor de cada lote dos leilões ENCERRADOS pedidos (o de valor igual a current_bid). */
export async function lancesVencedores(admin: SupabaseClient, auctionIds: string[]) {
  const { data: leiloes, error } = await admin.from('auction_events')
    .select('id, slug, title, title_es, organizer, organizer_contact, organizer_site').in('id', auctionIds).eq('status', 'closed')
  if (error) throw new Error(error.message)
  if (!leiloes?.length) return []
  const { data: lotes, error: e2 } = await admin.from('auction_lots')
    .select('id, auction_id, lot_number, title, title_es, current_bid').in('auction_id', leiloes.map(l => l.id)).gt('current_bid', 0)
  if (e2) throw new Error(e2.message)
  const lances: { id: string; lot_id: string; user_id: string; amount: number; winner_notified_at: string | null }[] = []
  // Em blocos, para a URL da consulta não estourar em leilões grandes.
  for (let i = 0; i < (lotes ?? []).length; i += 50) {
    const filtro = lotes!.slice(i, i + 50).map(l => `and(lot_id.eq.${l.id},amount.eq.${Number(l.current_bid)})`).join(',')
    const { data, error: e3 } = await admin.from('auction_lot_bids').select('id, lot_id, user_id, amount, winner_notified_at').or(filtro)
    if (e3) throw new Error(e3.message)
    lances.push(...(data ?? []))
  }
  return lances.map(b => {
    const lote = lotes!.find(l => l.id === b.lot_id)!
    return { ...b, lote, leilao: leiloes.find(e => e.id === lote.auction_id)! }
  })
}

/**
 * Avisa quem deu o maior lance em cada lote dos leilões encerrados: um e-mail
 * por pessoa e leilão. Pode ser chamada quantas vezes for preciso; o que falhar
 * fica sem marca e sai na próxima (cron diário).
 */
export async function avisarVencedores(auctionIds: string[]): Promise<{ enviados: number; falhas: number }> {
  let enviados = 0, falhas = 0
  if (!auctionIds.length) return { enviados, falhas }
  const admin = createAdminClient()
  try {
    const pendentes = (await lancesVencedores(admin, auctionIds)).filter(b => !b.winner_notified_at)
    const grupos = new Map<string, typeof pendentes>()
    for (const b of pendentes) {
      const k = `${b.leilao.id}|${b.user_id}`
      grupos.set(k, [...(grupos.get(k) ?? []), b])
    }
    // Um por vez: o provedor de e-mail limita envios por segundo.
    for (const grupo of grupos.values()) {
      let reservados: string[] = []
      try {
        const { email, idioma } = await destinatario(admin, grupo[0].user_id)
        if (!email) continue
        const { data, error } = await admin.from('auction_lot_bids').update({ winner_notified_at: new Date().toISOString() })
          .in('id', grupo.map(b => b.id)).is('winner_notified_at', null).select('id')
        if (error) throw new Error(error.message)
        reservados = (data ?? []).map(r => r.id)
        const meus = grupo.filter(b => reservados.includes(b.id))
        if (!meus.length) continue
        const es = idioma === 'es', { leilao } = grupo[0]
        await sendEmail({ to: email, ...montarEmailMaiorLance({
          idioma, leilao: (es && leilao.title_es) || leilao.title, organizador: leilao.organizer, contato: leilao.organizer_contact || leilao.organizer_site,
          lotes: meus.map(b => ({ numero: b.lote.lot_number, titulo: (es && b.lote.title_es) || b.lote.title, valor: Number(b.amount) })),
        }) })
        enviados++
      } catch (err) {
        falhas++
        console.error('[auction-emails] aviso de maior lance:', err instanceof Error ? err.message : err)
        if (reservados.length) await admin.from('auction_lot_bids').update({ winner_notified_at: null }).in('id', reservados)
      }
    }
  } catch (err) {
    falhas++
    console.error('[auction-emails] vencedores:', err instanceof Error ? err.message : err)
  }
  return { enviados, falhas }
}

/** Avisa quem deu lance em leilão cancelado: um e-mail por pessoa e leilão. Pode repetir: quem já recebeu não recebe de novo. */
export async function avisarCancelamento(auctionIds: string[]): Promise<{ enviados: number; falhas: number }> {
  let enviados = 0, falhas = 0
  if (!auctionIds.length) return { enviados, falhas }
  const admin = createAdminClient()
  const ler = async <T>(q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const { data, error } = await q
    if (error) throw new Error(error.message)
    return data ?? []
  }
  try {
    const leiloes = await ler(admin.from('auction_events').select('id, title, title_es, organizer, organizer_contact, organizer_site').in('id', auctionIds).eq('status', 'cancelled'))
    for (const leilao of leiloes) {
      const lotes = (await ler(admin.from('auction_lots').select('id').eq('auction_id', leilao.id))).map(l => l.id)
      const pessoas = new Set<string>()
      for (let i = 0; i < lotes.length; i += 50) {
        for (const b of await ler(admin.from('auction_lot_bids').select('user_id').in('lot_id', lotes.slice(i, i + 50)).is('cancel_notified_at', null).limit(1000))) pessoas.add(b.user_id)
      }
      for (const pessoa of pessoas) {
        const marcar = async (quando: string | null) => {
          let n = 0
          for (let i = 0; i < lotes.length; i += 50) {
            const q = admin.from('auction_lot_bids').update({ cancel_notified_at: quando }).eq('user_id', pessoa).in('lot_id', lotes.slice(i, i + 50))
            n += (await ler((quando ? q.is('cancel_notified_at', null) : q).select('id'))).length
          }
          return n
        }
        let reservado = false
        try {
          const { email, idioma } = await destinatario(admin, pessoa)
          if (!email) continue
          reservado = (await marcar(new Date().toISOString())) > 0
          if (!reservado) continue
          await sendEmail({ to: email, ...montarEmailCancelado({
            idioma, leilao: (idioma === 'es' && leilao.title_es) || leilao.title, organizador: leilao.organizer, contato: leilao.organizer_contact || leilao.organizer_site,
          }) })
          enviados++
        } catch (err) {
          falhas++
          console.error('[auction-emails] aviso de cancelamento:', err instanceof Error ? err.message : err)
          if (reservado) await marcar(null).catch(() => {})
        }
      }
    }
  } catch (err) {
    falhas++
    console.error('[auction-emails] cancelamento:', err instanceof Error ? err.message : err)
  }
  return { enviados, falhas }
}
