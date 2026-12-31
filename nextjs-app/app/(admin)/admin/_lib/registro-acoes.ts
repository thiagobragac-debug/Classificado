// Traduz o registro de ações (admin_audit_log) para quem usa o painel. Há dois formatos:
//  - ação escrita pelo site ("block_user"), com detalhes livres;
//  - mudança percebida pelo banco ("ads.update"), com detalhes { campo: [antes, depois] }.

export type Registro = {
  id: string
  admin_id: string | null
  action: string
  target_type: string
  target_id: string | null
  details: Record<string, unknown> | null
  created_at: string
}

export const ACOES: Record<string, string> = {
  block_user: 'Bloqueou conta',
  unblock_user: 'Desbloqueou conta',
  delete_account: 'Excluiu conta',
  invite_user: 'Convidou pessoa',
  export_users: 'Baixou a lista de usuários',
  kyc_view: 'Abriu documentos de verificação',
  kyc_approve: 'Aprovou verificação (selo)',
  kyc_reject: 'Recusou verificação (selo)',
  ban_ad: 'Removeu anúncio denunciado',
  report_resolve: 'Encerrou denúncia',
  report_dismiss: 'Dispensou denúncia',
  report_revert: 'Reabriu denúncia',
  subscription_cancel: 'Cancelou assinatura',
  subscription_reactivate: 'Reativou assinatura',
  subscription_release: 'Liberou nova assinatura',
  subscription_refuse: 'Recusou nova assinatura',
  view_winner_contacts: 'Viu contatos de quem ganhou o leilão',
  void_bid: 'Anulou lance',
  void_bids_of_account: 'Anulou lances de uma conta',
  update_platform_settings: 'Salvou configurações',
  enable_maintenance_mode: 'Ligou o modo de manutenção',
  disable_maintenance_mode: 'Desligou o modo de manutenção',
  restart_render_service: 'Reiniciou o servidor',
}

/** Cadastros que o banco acompanha sozinho: [nome na frase, nome no filtro]. */
export const CADASTROS: Record<string, [string, string]> = {
  ads: ['anúncio', 'Anúncios'],
  auction_events: ['leilão', 'Leilões'],
  auction_lots: ['lote de leilão', 'Lotes de leilão'],
  eventos: ['evento', 'Eventos e feiras'],
  seller_reviews: ['avaliação de vendedor', 'Avaliações de vendedores'],
  reports: ['denúncia', 'Denúncias'],
  contact_messages: ['mensagem de contato', 'Mensagens de contato'],
  profiles: ['perfil de usuário', 'Perfis de usuários'],
  verification_requests: ['pedido de verificação', 'Pedidos de verificação'],
  subscriptions: ['assinatura', 'Assinaturas'],
  banners: ['banner', 'Banners'],
  plans: ['plano', 'Planos'],
  coupons: ['cupom', 'Cupons'],
  categories: ['categoria', 'Categorias'],
  subcategories: ['subcategoria', 'Subcategorias'],
  api_keys: ['chave API', 'Chaves API'],
  testimonials: ['depoimento', 'Depoimentos'],
  institutional_pages: ['página institucional', 'Páginas institucionais'],
  platform_settings: ['configuração', 'Configurações'],
}

const VERBOS: Record<string, string> = { insert: 'Criou', update: 'Alterou', delete: 'Apagou' }

export function nomeDaAcao(acao: string): string {
  const [tabela, operacao] = acao.split('.')
  if (operacao && VERBOS[operacao]) return `${VERBOS[operacao]} ${CADASTROS[tabela]?.[0] ?? `registro de ${tabela}`}`
  return ACOES[acao] ?? acao.replace(/_/g, ' ')
}

const CAMPOS: Record<string, string> = {
  title: 'Título', title_pt: 'Título', title_es: 'Título em espanhol', name: 'Nome', name_pt: 'Nome', name_es: 'Nome em espanhol',
  description: 'Descrição', description_pt: 'Descrição', description_es: 'Descrição em espanhol', content: 'Texto', content_pt: 'Texto', content_es: 'Texto em espanhol',
  status: 'Situação', price: 'Preço', price_usd: 'Preço em dólar', currency: 'Moeda', price_unit_pt: 'Unidade do preço', price_unit_es: 'Unidade do preço em espanhol', negotiable: 'Negociável',
  images: 'Fotos', image: 'Imagem', image_url: 'Imagem', cover: 'Capa', video_url: 'Vídeo', youtube: 'Vídeo do YouTube', catalog: 'Catálogo', link_url: 'Endereço do link',
  category_id: 'Categoria', subcategory_id: 'Subcategoria', country: 'País', state: 'Estado', city: 'Cidade', loc: 'Local', location_str: 'Local', location_text: 'Local',
  featured: 'Destaque', expires_at: 'Validade', rejection_reason: 'Motivo da recusa', pausado_pela_equipe: 'Pausado pela equipe', tags_pt: 'Palavras-chave', tags_es: 'Palavras-chave em espanhol', ficha_animal: 'Ficha do animal',
  date: 'Data', ends_at: 'Término', min_bid: 'Lance mínimo', step: 'Diferença entre lances', accepts_bids: 'Aceita lances', organizer: 'Leiloeira', organizer_contact: 'Contato da leiloeira', organizer_whatsapp: 'WhatsApp da leiloeira', organizer_site: 'Site da leiloeira',
  auction_id: 'Leilão', lot_number: 'Número do lote', amount: 'Valor do lance', bid_at: 'Hora do lance', current_bid_before: 'Maior lance antes', current_bid_after: 'Maior lance depois', bid_id: 'Lance', winner_notified_at: 'Vencedor avisado em',
  slug: 'Endereço da página', active: 'Ativo', is_active: 'Ativo', sort_order: 'Ordem', color: 'Cor', icon: 'Ícone', position: 'Posição', target_type: 'Para quem aparece', target_location: 'Local onde aparece',
  code: 'Código', max_uses: 'Limite de usos', partner_name: 'Parceiro', author: 'Autor', text: 'Texto', rating: 'Nota', comment: 'Comentário', reason: 'Motivo', severity: 'Gravidade', resolved_at: 'Encerrada em',
  seller_id: 'Vendedor', reviewer_id: 'Quem avaliou', reporter_id: 'Quem denunciou', user_id: 'Conta', user_ids: 'Contas', ad_id: 'Anúncio', report_ids: 'Denúncias', request_id: 'Pedido de verificação',
  email: 'E-mail', phone: 'Telefone', message: 'Mensagem', subject: 'Assunto', admin_reply: 'Resposta', replied_at: 'Respondida em', replied_by: 'Quem respondeu', gateway: 'Operadora', plan: 'Plano',
  quantidade: 'Quantidade', contatos: 'Contatos vistos', arquivos: 'Arquivos apagados', arquivos_falharam: 'Arquivos que não foram apagados', keys: 'Configurações salvas',
  commission: 'Comissão', video: 'Vídeo', sire: 'Pai', sire_es: 'Pai em espanhol', dam: 'Mãe', dam_es: 'Mãe em espanhol', winner_id: 'Vencedor', condition: 'Estado de conservação', purpose: 'Finalidade', lat: 'Latitude', lng: 'Longitude',
  interval: 'Cobrança a cada', max_ads: 'Limite de anúncios', max_photos: 'Limite de fotos', highlight_count: 'Limite de destaques', features: 'Vantagens', features_es: 'Vantagens em espanhol', has_video: 'Permite vídeo', has_banner: 'Permite banner', promotional_price: 'Preço promocional', promotional_price_usd: 'Preço promocional em dólar',
  discount_type: 'Tipo de desconto', discount_value: 'Desconto', discount_value_usd: 'Desconto em dólar', valid_until: 'Válido até', usage_count: 'Usos', permissions: 'Permissões', rate_limit: 'Limite de consultas', environment: 'Ambiente', metadata: 'Outros dados',
  link: 'Link', location_str_es: 'Local em espanhol', organizer_es: 'Organizador em espanhol', text_es: 'Texto em espanhol', subtitle: 'Subtítulo', subtitle_es: 'Subtítulo em espanhol', icon_name: 'Ícone', order_idx: 'Ordem', group_name_es: 'Grupo em espanhol', lang: 'Idioma',
  display_name: 'Nome público', bio: 'Apresentação', avatar_url: 'Foto do perfil', banner_url: 'Capa do perfil', verified: 'Selo de verificado', kyc_status: 'Verificação', is_blocked: 'Bloqueado', type: 'Tipo', cpf_cnpj: 'CPF ou CNPJ',
  document_front: 'Documento (frente)', document_back: 'Documento (verso)', selfie: 'Foto com o documento',
  billing_cycle: 'Ciclo de cobrança', next_billing_at: 'Próxima cobrança', current_period_start: 'Início do período', current_period_end: 'Fim do período', cancel_at_period_end: 'Cancela no fim do período', gateway_subscription_id: 'Assinatura na operadora', gateway_customer_id: 'Cliente na operadora',
  cobranca: 'Cobrança', canceladas: 'Assinaturas canceladas', falhas: 'Assinaturas que não foram canceladas', value: 'Valor', group_name: 'Grupo',
}

const VALORES: Record<string, string> = {
  true: 'Sim', false: 'Não', active: 'Ativo', inactive: 'Inativo', pending: 'Pendente', rejected: 'Recusado', paused: 'Pausado', expired: 'Vencido', draft: 'Rascunho', deleted: 'Excluído',
  scheduled: 'Agendado', live: 'Ao vivo', closed: 'Finalizado', cancelled: 'Cancelado', resolved: 'Resolvida', dismissed: 'Falso positivo', high: 'Alta', medium: 'Média', low: 'Baixa',
  approved: 'Aprovado', global: 'Todos', country: 'País', state: 'Estado', city: 'Cidade', mercosul: 'Mercosul',
}

// O banco já mascara os segredos; aqui é a segunda barreira, para o que o site escreve.
const SEGREDO = /hash|token|secret|senha|password|api_?key|access_?key|private|cpf|document|selfie/i
const OCULTO = 'alterado (valor não exibido)'
const VAZIO = '(vazio)'
// Índice de busca do banco, e contas que já aparecem como alvo da ação.
const IGNORADOS = ['fts', 'search_vector', 'userIds']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const emSnake = (campo: string) => campo.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
export function nomeDoCampo(campo: string): string {
  const chave = emSnake(campo)
  const nome = CAMPOS[chave] ?? chave.replace(/_/g, ' ')
  return nome.charAt(0).toUpperCase() + nome.slice(1)
}

function valor(v: unknown): string {
  if (v === null || v === undefined || v === '') return VAZIO
  if (v === '***') return OCULTO
  if (Array.isArray(v)) return v.length ? v.map(valor).join(', ') : 'nenhum'
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    // Configurações: { key: 'site_name', secret: false }. Só o nome interessa.
    if (typeof o.key === 'string') return o.key
    return Object.entries(o).map(([c, x]) => `${nomeDoCampo(c)}: ${SEGREDO.test(c) ? OCULTO : valor(x)}`).join('; ')
  }
  const s = String(v)
  if (Object.hasOwn(VALORES, s)) return VALORES[s]
  if (UUID.test(s)) return `código ${s.slice(0, 8)}`
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const d = new Date(s)
    if (!isNaN(d.getTime())) return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  }
  // Lista gravada pelo banco como texto ('["a.webp", "b.webp"]').
  if (/^[[{]/.test(s)) {
    try { return valor(JSON.parse(s)) } catch { return s.replace(/[[\]{}"]/g, '') + '…' }
  }
  // O banco guarda só o começo dos textos longos.
  return s.length === 200 ? s + '…' : s
}

/** Detalhes em pares campo/valor, prontos para a tela. */
export function detalhesDoRegistro(r: Pick<Registro, 'action' | 'details'>): { campo: string; valor: string }[] {
  if (!r.details || typeof r.details !== 'object') return []
  const doBanco = r.action.includes('.')
  return Object.entries(r.details).filter(([campo]) => !IGNORADOS.includes(campo)).map(([campo, v]) => {
    const nome = nomeDoCampo(campo)
    if (SEGREDO.test(campo)) return { campo: nome, valor: OCULTO }
    if (doBanco && Array.isArray(v) && v.length === 2) {
      const [antes, depois] = v
      if (r.action.endsWith('.insert')) return { campo: nome, valor: valor(depois) }
      if (r.action.endsWith('.delete')) return { campo: nome, valor: valor(antes) }
      return { campo: nome, valor: `${valor(antes)} → ${valor(depois)}` }
    }
    return { campo: nome, valor: valor(v) }
  })
}

/** De que tabela sai o nome do alvo (conta, anúncio, leilão). */
const TABELA_DO_ALVO: Record<string, 'profiles' | 'ads' | 'auction_events'> = { user: 'profiles', ad: 'ads', ads: 'ads', auction_events: 'auction_events', profiles: 'profiles' }

/** Identificadores do alvo que dá para trocar por nome. O registro guarda vários separados por vírgula. */
export function alvosDoRegistro(r: Pick<Registro, 'target_type' | 'target_id'>): { tabela: 'profiles' | 'ads' | 'auction_events'; ids: string[] } | null {
  const tabela = TABELA_DO_ALVO[r.target_type]
  const ids = (r.target_id ?? '').split(',').filter(id => UUID.test(id))
  return tabela && ids.length ? { tabela, ids } : null
}
