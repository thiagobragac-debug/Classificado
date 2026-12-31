import type { createAdminClient } from '@/lib/supabase-admin'
import { sendEmail } from '@/lib/emails/send-email'
import { formatPrice } from '@/lib/currency'
import { SITE_URL } from '@/lib/idioma/locale'

// E-mails transacionais do ciclo de assinatura -- F11 da auditoria de 12/out/2026.
// Não existia NENHUM: sem confirmação de compra e sem aviso antes da 1ª cobrança
// cheia (o fluxo clássico de chargeback/Procon: cliente paga R$39,50, esquece e é
// cobrado R$79,00 -- ou, no anual, R$379,20 e depois R$758,40 -- sem nenhum aviso do
// app). Texto simples, PT/ES, sem dependência de configuração de Dashboard do
// gateway (nenhum gateway garante aviso pré-renovação).

export type Idioma = 'pt' | 'es'

// profiles.country guarda o NOME do país ('Argentina'), não a sigla: só com as
// siglas, todo cliente hispânico recebia os e-mails de assinatura em português.
const PAISES_ES = new Set(['ARGENTINA', 'URUGUAI', 'URUGUAY', 'PARAGUAI', 'PARAGUAY', 'AR', 'UY', 'PY', 'BOLIVIA', 'BOLÍVIA', 'CL', 'BO', 'PE', 'CO', 'EC', 'VE', 'MX', 'ES'])

/** Português por padrão (Brasil/desconhecido); espanhol para os países hispânicos atendidos. */
export function idiomaPorPais(country?: string | null): Idioma {
  return country && PAISES_ES.has(country.trim().toUpperCase()) ? 'es' : 'pt'
}

export type CicloCobranca = 'monthly' | 'annual'

function dataLocal(d: Date, idioma: Idioma): string {
  return d.toLocaleDateString(idioma === 'es' ? 'es-AR' : 'pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' })
}

const LINK_PAINEL = () => `${SITE_URL}/painel#billing`
// Caminho próprio: o login descarta o que vem depois de ? e #.
const LINK_CARTAO = () => `${SITE_URL}/painel/cartao`

export interface DadosConfirmacao {
  plano: string
  ciclo: CicloCobranca
  /** Valor efetivamente cobrado agora. */
  valorPago: number
  moeda: string
  /** Preço cheio a restaurar depois do 1º ciclo (só quando a promoção de 50% valeu). */
  precoCheio?: number | null
  /** Data da próxima cobrança (fim do período concedido). */
  proximaCobranca?: Date | null
  /** Valor da próxima cobrança, quando difere do que foi pago agora. */
  proximoValor?: number | null
  idioma: Idioma
}

export function montarEmailConfirmacao(d: DadosConfirmacao): { subject: string; text: string } {
  const pago = formatPrice(d.valorPago, d.moeda, d.idioma)
  const mensal = d.ciclo === 'monthly'
  const proxima = d.proximaCobranca ? dataLocal(d.proximaCobranca, d.idioma) : null
  const promo = d.precoCheio != null && d.precoCheio > d.valorPago

  if (d.idioma === 'es') {
    const ciclo = mensal ? 'mensual' : 'anual'
    const periodo = mensal ? 'mes' : 'año'
    const linhas = [
      'Hola,',
      '',
      `Recibimos el pago de tu suscripción al plan ${d.plano} (${ciclo}).`,
      '',
      `Valor cobrado ahora: ${pago}`,
    ]
    if (promo) {
      linhas.push(
        `Este valor tiene 50% de descuento y vale solo para el 1.er ${periodo}.${proxima ? ` A partir del ${proxima},` : ' En el próximo cobro,'} el cobro pasa a ser de ${formatPrice(d.precoCheio!, d.moeda, 'es')} /${periodo}, automáticamente en la misma tarjeta.`,
      )
    } else if (proxima) {
      linhas.push(`Próximo cobro: ${proxima}${d.proximoValor ? `, por ${formatPrice(d.proximoValor, d.moeda, 'es')}` : ''}.`)
    }
    linhas.push('', `Puedes ver tu suscripción, cambiar de plan o cancelar cuando quieras en: ${LINK_PAINEL()}`, '', 'Tauze Class')
    return { subject: `Suscripción ${d.plano} confirmada — Tauze Class`, text: linhas.join('\n') }
  }

  const ciclo = mensal ? 'mensal' : 'anual'
  const periodo = mensal ? 'mês' : 'ano'
  const linhas = [
    'Olá,',
    '',
    `Recebemos o pagamento da sua assinatura do plano ${d.plano} (${ciclo}).`,
    '',
    `Valor cobrado agora: ${pago}`,
  ]
  if (promo) {
    linhas.push(
      `Este valor tem 50% de desconto e vale só para o 1º ${periodo}.${proxima ? ` A partir de ${proxima},` : ' Na próxima cobrança,'} a cobrança passa a ser de ${formatPrice(d.precoCheio!, d.moeda, 'pt')} /${periodo}, automaticamente no mesmo cartão.`,
    )
  } else if (proxima) {
    linhas.push(`Próxima cobrança: ${proxima}${d.proximoValor ? `, no valor de ${formatPrice(d.proximoValor, d.moeda, 'pt')}` : ''}.`)
  }
  linhas.push('', `Você pode acompanhar sua assinatura, trocar de plano ou cancelar quando quiser em: ${LINK_PAINEL()}`, '', 'Tauze Class')
  return { subject: `Assinatura ${d.plano} confirmada — Tauze Class`, text: linhas.join('\n') }
}

export interface DadosDiasExtras {
  plano: string
  ciclo: CicloCobranca
  dias: number
  valor: number
  moeda: string
  dataCobranca: Date
  idioma: Idioma
  /** Desceu de plano: segue no atual até a data da cobrança. */
  planoMenor?: boolean
}

/** Plano novo pago com os dias do anterior: na ativação e perto da primeira cobrança. */
export function montarEmailDiasExtras(d: DadosDiasExtras, momento: 'confirmacao' | 'aviso'): { subject: string; text: string } {
  const es = d.idioma === 'es'
  const valor = formatPrice(d.valor, d.moeda, d.idioma)
  const data = dataLocal(d.dataCobranca, d.idioma)
  const periodo = d.ciclo === 'monthly' ? (es ? 'mes' : 'mês') : (es ? 'año' : 'ano')
  const dias = es ? (d.dias === 1 ? '1 día' : `${d.dias} días`) : (d.dias === 1 ? '1 dia' : `${d.dias} dias`)
  const cobranca = es
    ? `El ${data} se hará el primer cobro, de ${valor} /${periodo}, automáticamente en la tarjeta registrada, y así en cada ${periodo} hasta que canceles.`
    : `Em ${data} será feita a primeira cobrança, de ${valor} /${periodo}, automaticamente no cartão cadastrado, e assim a cada ${periodo} até você cancelar.`
  const cancelar = es
    ? `Si no quieres continuar, cancela antes de esa fecha en: ${LINK_PAINEL()}`
    : `Se não quiser continuar, cancele antes dessa data em: ${LINK_PAINEL()}`
  if (d.planoMenor && momento === 'confirmacao') {
    return {
      subject: es ? `Cambio al plan ${d.plano} programado para el ${data} — Tauze Class` : `Troca para o plano ${d.plano} marcada para ${data} — Tauze Class`,
      text: [es ? 'Hola,' : 'Olá,', '',
        es ? `Sigues con tu plan actual hasta el ${data}. Después empieza el plan ${d.plano}, con sus límites. Hoy no se cobró nada.`
          : `Você continua com o plano atual até ${data}. Depois começa o plano ${d.plano}, com os limites dele. Nada foi cobrado hoje.`,
        cobranca, '', cancelar, '', 'Tauze Class'].join('\n'),
    }
  }
  const inicio = momento === 'aviso'
    ? [es ? `Los días que trajiste a tu plan ${d.plano} están por terminar.` : `Os dias que você trouxe para o plano ${d.plano} estão acabando.`]
    : es
      ? [`Tu plan ${d.plano} ya está activo.`, `Lo que quedaba pagado de tu plan anterior vale ${dias} en el plan nuevo, así que hoy no se cobró nada.`]
      : [`Seu plano ${d.plano} já está ativo.`, `O que restava pago do plano anterior vale ${dias} no plano novo, então nada foi cobrado hoje.`]
  const subject = momento === 'aviso'
    ? (es ? `Primer cobro del plan ${d.plano} el ${data}: ${valor}` : `Primeira cobrança do plano ${d.plano} em ${data}: ${valor}`)
    : (es ? `Plan ${d.plano} activo con ${dias} ya pagados — Tauze Class` : `Plano ${d.plano} ativo com ${dias} já pagos — Tauze Class`)
  return { subject, text: [es ? 'Hola,' : 'Olá,', '', ...inicio, cobranca, '', cancelar, '', 'Tauze Class'].join('\n') }
}

export interface DadosAvisoRenovacao {
  plano: string
  ciclo: CicloCobranca
  valorCheio: number
  /** Renovação comum: não fala em fim de desconto. */
  semPromo?: boolean
  moeda: string
  dataCobranca: Date
  idioma: Idioma
}

export function montarEmailAvisoRenovacao(d: DadosAvisoRenovacao): { subject: string; text: string } {
  const cheio = formatPrice(d.valorCheio, d.moeda, d.idioma)
  const data = dataLocal(d.dataCobranca, d.idioma)
  const mensal = d.ciclo === 'monthly'

  if (d.idioma === 'es') {
    const periodo = mensal ? 'mes' : 'año'
    return {
      subject: `Tu suscripción ${d.plano} se renueva el ${data} por ${cheio}`,
      text: [
        'Hola,',
        '',
        d.semPromo ? `Tu suscripción al plan ${d.plano} se renueva pronto.` : `El descuento de 50% de tu suscripción al plan ${d.plano} fue solo para el 1.er ${periodo}.`,
        `El ${data} se cobrará ${cheio} /${periodo}, automáticamente en la misma tarjeta, y así en cada ${periodo} hasta que canceles.`,
        '',
        `Si no quieres continuar, cancela antes de esa fecha en: ${LINK_PAINEL()} (tu plan sigue activo hasta el final del período ya pagado).`,
        '',
        'Tauze Class',
      ].join('\n'),
    }
  }
  const periodo = mensal ? 'mês' : 'ano'
  return {
    subject: `Sua assinatura ${d.plano} renova em ${data} por ${cheio}`,
    text: [
      'Olá,',
      '',
      d.semPromo ? `Sua assinatura do plano ${d.plano} será renovada em breve.` : `O desconto de 50% da sua assinatura do plano ${d.plano} valeu só para o 1º ${periodo}.`,
      `Em ${data} será cobrado ${cheio} /${periodo}, automaticamente no mesmo cartão, e assim a cada ${periodo} até você cancelar.`,
      '',
      `Se não quiser continuar, cancele antes dessa data em: ${LINK_PAINEL()} (seu plano segue ativo até o fim do período já pago).`,
      '',
      'Tauze Class',
    ].join('\n'),
  }
}

// Nunca deixa um e-mail travar ou derrubar o fluxo que o chamou (webhook de
// pagamento / cron): timeout curto e qualquer erro vira só um log.
export async function enviarSemBloquear(to: string, mensagem: { subject: string; text: string }, contexto: string): Promise<boolean> {
  try {
    await Promise.race([
      sendEmail({ to, subject: mensagem.subject, text: mensagem.text }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout de 8s no envio do e-mail')), 8000)),
    ])
    return true
  } catch (err) {
    console.warn(`[subscription-emails] ${contexto}: e-mail NÃO enviado (${(err as Error | undefined)?.message || err}) -- o fluxo de pagamento continua normalmente.`)
    return false
  }
}

export type AvisoAssinatura = 'falha' | 'cancelada' | 'estorno' | 'desistencia'

/** Cobrança recusada, assinatura cancelada ou valor devolvido. */
export function montarEmailAviso(tipo: AvisoAssinatura, d: { plano: string; validoAte?: Date | null; idioma: Idioma }): { subject: string; text: string } {
  const es = d.idioma === 'es'
  const ate = d.validoAte && d.validoAte.getTime() > Date.now() ? dataLocal(d.validoAte, d.idioma) : null
  const painel = LINK_PAINEL()
  const textos: Record<AvisoAssinatura, { subject: string; linhas: string[] }> = es ? {
    falha: {
      subject: `No pudimos cobrar tu suscripción ${d.plano}`,
      linhas: [
        `El cobro de tu suscripción al plan ${d.plano} fue rechazado por la tarjeta.`,
        ate ? `Tu plan sigue activo hasta el ${ate}. El cobro puede intentarse de nuevo automáticamente.` : 'El cobro puede intentarse de nuevo automáticamente. Sin el pago, tu cuenta pasa al plan Gratis.',
        `Verifica el límite y la validez de la tarjeta. Para usar otra tarjeta: ${LINK_CARTAO()}`,
      ],
    },
    cancelada: {
      subject: `Tu suscripción ${d.plano} fue cancelada`,
      linhas: [
        `La suscripción al plan ${d.plano} fue cancelada y no habrá nuevos cobros.`,
        ate ? `El plan sigue activo hasta el ${ate}. Después, tu cuenta pasa al plan Gratis.` : 'Tu cuenta pasa al plan Gratis.',
        `Los detalles están en: ${painel}`,
      ],
    },
    desistencia: {
      subject: `Desistimiento confirmado: plan ${d.plano}`,
      linhas: [
        `Recibimos tu desistimiento del plan ${d.plano}, dentro del plazo de 7 días. Todo lo que pagaste se devolverá a la misma tarjeta, sin multa.`,
        'El plan finalizó y no habrá nuevos cobros. El plazo para que el valor aparezca en la factura depende del emisor de la tarjeta.',
        `Los detalles están en: ${painel}`,
      ],
    },
    estorno: {
      subject: `Pago devuelto: plan ${d.plano} finalizado`,
      linhas: [
        `El pago de tu suscripción al plan ${d.plano} fue devuelto o disputado. El plan finalizó y no habrá nuevos cobros.`,
        'El plazo para que el valor aparezca en la factura depende del emisor de la tarjeta.',
        `Los detalles están en: ${painel}`,
      ],
    },
  } : {
    falha: {
      subject: `Não conseguimos cobrar sua assinatura ${d.plano}`,
      linhas: [
        `A cobrança da sua assinatura do plano ${d.plano} foi recusada pelo cartão.`,
        ate ? `Seu plano continua ativo até ${ate}. A cobrança pode ser tentada de novo automaticamente.` : 'A cobrança pode ser tentada de novo automaticamente. Sem o pagamento, sua conta passa para o plano Grátis.',
        `Confira o limite e a validade do cartão. Para usar outro cartão: ${LINK_CARTAO()}`,
      ],
    },
    cancelada: {
      subject: `Sua assinatura ${d.plano} foi cancelada`,
      linhas: [
        `A assinatura do plano ${d.plano} foi cancelada e não haverá novas cobranças.`,
        ate ? `O plano continua ativo até ${ate}. Depois disso, sua conta passa para o plano Grátis.` : 'Sua conta passa para o plano Grátis.',
        `Os detalhes estão em: ${painel}`,
      ],
    },
    desistencia: {
      subject: `Desistência confirmada: plano ${d.plano}`,
      linhas: [
        `Recebemos sua desistência do plano ${d.plano}, dentro do prazo de 7 dias. Tudo o que você pagou será devolvido no mesmo cartão, sem multa.`,
        'O plano foi encerrado e não haverá novas cobranças. O prazo para o valor aparecer na fatura depende da operadora do cartão.',
        `Os detalhes estão em: ${painel}`,
      ],
    },
    estorno: {
      subject: `Pagamento devolvido: plano ${d.plano} encerrado`,
      linhas: [
        `O pagamento da sua assinatura do plano ${d.plano} foi devolvido ou contestado. O plano foi encerrado e não haverá novas cobranças.`,
        'O prazo para o valor aparecer na fatura depende da operadora do cartão.',
        `Os detalhes estão em: ${painel}`,
      ],
    },
  }
  const { subject, linhas } = textos[tipo]
  return { subject, text: [es ? 'Hola,' : 'Olá,', '', ...linhas, '', 'Tauze Class'].join('\n') }
}

/** Decisão da equipe sobre quem já desistiu duas vezes em 12 meses. */
export function montarEmailLiberacao(liberada: boolean, idioma: Idioma): { subject: string; text: string } {
  const es = idioma === 'es', link = `${SITE_URL}${es ? '/es' : ''}/planos`
  const [assunto, corpo] = liberada
    ? es ? ['Ya puedes suscribirte de nuevo', `Revisamos tu pedido y ya puedes elegir un plan: ${link}`] : ['Você já pode assinar de novo', `Analisamos o seu pedido e você já pode escolher um plano: ${link}`]
    : es ? ['Sobre tu pedido de suscripción', 'Revisamos tu pedido y, por ahora, no fue posible liberar una nueva suscripción. Tu cuenta sigue activa en el plan Gratis. Si tienes dudas, escribe a contato@tauzeclass.com.br.']
      : ['Sobre o seu pedido de assinatura', 'Analisamos o seu pedido e, por enquanto, não foi possível liberar uma nova assinatura. Sua conta continua ativa no plano Grátis. Se tiver dúvida, escreva para contato@tauzeclass.com.br.']
  return { subject: `${assunto} — Tauze Class`, text: [es ? 'Hola,' : 'Olá,', '', corpo, '', 'Tauze Class'].join('\n') }
}

/** Busca o e-mail e o país do cliente e envia o aviso. Nunca lança. */
export async function avisarCliente(
  supabase: ReturnType<typeof createAdminClient>,
  sub: { id: string; user_id: string; plan: string; current_period_end?: string | null },
  tipo: AvisoAssinatura,
): Promise<void> {
  try {
    const { data: conta } = await supabase.auth.admin.getUserById(sub.user_id)
    const email = conta?.user?.email
    if (!email) return
    const { data: perfil } = await supabase.from('profiles').select('country').eq('id', sub.user_id).maybeSingle()
    await enviarSemBloquear(email, montarEmailAviso(tipo, {
      plano: sub.plan,
      validoAte: sub.current_period_end ? new Date(sub.current_period_end) : null,
      idioma: idiomaPorPais(perfil?.country),
    }), `aviso '${tipo}' da assinatura ${sub.id}`)
  } catch (err) {
    console.warn(`[subscription-emails] aviso '${tipo}' da assinatura ${sub.id} não enviado: ${(err as Error | undefined)?.message || err}`)
  }
}
