import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'

/** Mensagem do banco em palavras de quem usa o painel. O que não for conhecido aparece como veio. */
export function erroDoBanco(erro: { message?: string } | null | undefined): string {
  const m = erro?.message || ''
  if (semConexao({ message: m })) return TEXTO_SEM_CONEXAO.pt
  if (/duplicate key value/i.test(m)) {
    if (/coupons/i.test(m)) return 'já existe um cupom com este código.'
    if (/_pkey/i.test(m)) return 'o número interno já estava em uso. Tente de novo.'
    return 'já existe um registro com estes dados.'
  }
  const destaques = /limite de (\d+) destaques/i.exec(m)
  if (destaques) return destaques[1] === '0'
    ? 'o plano deste vendedor não inclui destaque.'
    : `o plano deste vendedor permite ${destaques[1]} ${destaques[1] === '1' ? 'destaque' : 'destaques'} ao mesmo tempo, e o limite já está em uso.`
  if (/row-level security|permission denied/i.test(m)) return 'sua conta não tem permissão para isso.'
  if (/violates foreign key/i.test(m)) return 'outros registros ainda usam este item.'
  if (/violates check constraint|value too long|out of range|invalid input syntax/i.test(m)) return 'algum campo tem um valor fora do permitido.'
  if (/violates not-null/i.test(m)) return 'falta preencher um campo obrigatório.'
  return m || 'falha desconhecida. Tente de novo.'
}
