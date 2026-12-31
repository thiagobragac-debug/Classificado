import { SITE_URL } from '@/lib/idioma/locale'

// E-mail para o administrador com cadastros novos e itens esperando decisão.
// Os dados vêm de pendencias_admin() (migration 20261228150000).

export type TipoAviso = 'cadastro' | 'anuncio' | 'denuncia' | 'verificacao' | 'contato' | 'desistencia' | 'assinatura' | 'cobranca'

export interface PendenciasAdmin {
  agora: string
  novos: { tipo: TipoAviso; titulo: string | null }[]
  total_novos: number
  pendentes: Partial<Record<TipoAviso, number>>
}

const TIPOS: Record<TipoAviso, { novo: string; um: string; varios: string; pagina: string }> = {
  anuncio: { novo: 'Anúncio para aprovar', um: 'anúncio para aprovar', varios: 'anúncios para aprovar', pagina: '/admin/anuncios' },
  denuncia: { novo: 'Denúncia', um: 'denúncia', varios: 'denúncias', pagina: '/admin/denuncias' },
  verificacao: { novo: 'Verificação de identidade', um: 'verificação de identidade', varios: 'verificações de identidade', pagina: '/admin/verificacoes' },
  contato: { novo: 'Mensagem de contato', um: 'mensagem de contato', varios: 'mensagens de contato', pagina: '/admin/mensagens-contato' },
  assinatura: { novo: 'Assinatura para liberar', um: 'assinatura para liberar', varios: 'assinaturas para liberar', pagina: '/admin/assinaturas' },
  desistencia: { novo: 'Desistiu de novo (valor já devolvido)', um: 'desistência repetida', varios: 'desistências repetidas', pagina: '/admin/assinaturas' },
  cobranca: { novo: 'Cobrança para conferir', um: 'cobrança para conferir', varios: 'cobranças para conferir', pagina: '/admin/assinaturas' },
  cadastro: { novo: 'Cadastro novo', um: 'cadastro', varios: 'cadastros', pagina: '/admin/usuarios' },
}

/** Tipo que o banco passou a mandar e este código ainda não conhece: o e-mail sai assim mesmo. */
const doTipo = (t: string) => TIPOS[t as TipoAviso] ?? { novo: 'Item para conferir', um: 'item para conferir', varios: 'itens para conferir', pagina: '/admin' }

/** null = nada a dizer. */
export function montarEmailAdmin(p: PendenciasAdmin): { subject: string; text: string } | null {
  const pendentes = ([...new Set([...Object.keys(TIPOS), ...Object.keys(p.pendentes)])] as TipoAviso[]).filter((t) => (p.pendentes[t] ?? 0) > 0)
  if (p.total_novos === 0 && pendentes.length === 0) return null

  const linhas: string[] = []
  if (p.novos.length > 0) {
    linhas.push('Novidades no Tauze Class:', '')
    for (const n of p.novos) linhas.push(`- ${doTipo(n.tipo).novo}: ${(n.titulo || 'sem título').replace(/\s+/g, ' ').trim()}`)
    if (p.total_novos > p.novos.length) linhas.push(`- e mais ${p.total_novos - p.novos.length}`)
    if (p.novos.some((n) => n.tipo === 'cadastro')) linhas.push('', `Ver cadastros: ${SITE_URL}${TIPOS.cadastro.pagina}`)
    linhas.push('')
  }
  if (pendentes.length > 0) {
    linhas.push('Esperando a sua decisão:', '')
    for (const t of pendentes) {
      const n = p.pendentes[t]!
      linhas.push(`- ${n} ${n === 1 ? doTipo(t).um : doTipo(t).varios}: ${SITE_URL}${doTipo(t).pagina}`)
    }
  }

  const unico = p.total_novos === 1 ? p.novos[0] : undefined
  const subject = unico
    ? `${doTipo(unico.tipo).novo} no Tauze Class`
    : p.total_novos > 1
      ? `${p.total_novos} novidades no Tauze Class`
      : 'Lembrete: há itens esperando a sua decisão no Tauze Class'
  return { subject, text: linhas.join('\n').trim() }
}
