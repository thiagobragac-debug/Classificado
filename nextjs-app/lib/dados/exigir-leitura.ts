/**
 * Banco fora do ar não é "página não existe": o 404 tirava o anúncio do Google. Lançar vira erro
 * 500, que o buscador tenta de novo, e o Next segue servindo a última versão boa quando a tem.
 */
export function exigirLeitura(oQue: string, erro: { message: string } | null | undefined): void {
  if (erro) throw new Error(`falha ao ler ${oQue}: ${erro.message}`);
}
