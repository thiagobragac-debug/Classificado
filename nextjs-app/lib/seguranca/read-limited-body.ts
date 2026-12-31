/**
 * Lê o corpo da requisição como texto, desistindo assim que passar de
 * `maxBytes`. Devolve null quando passa. Os bytes são preservados exatamente
 * (assinatura de webhook é calculada sobre o texto cru).
 */
export async function lerCorpoLimitado(req: Request, maxBytes: number): Promise<string | null> {
  const bytes = await lerBytesLimitados(req, maxBytes);
  // Mesma decodificação de Request.text() (UTF-8).
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

export class EnvioLento extends Error {}

/** Igual a lerCorpoLimitado, para corpos binários (envio de arquivo). Com `prazoMs`, lança EnvioLento se demorar mais. */
export async function lerBytesLimitados(req: Request, maxBytes: number, prazoMs?: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) return null;
  if (!req.body) return new Uint8Array(0);
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0, lento = false;
  const relogio = prazoMs ? setTimeout(() => { lento = true; leitor.cancel().catch(() => {}); }, prazoMs) : undefined;
  for (;;) {
    const { done, value } = await leitor.read().catch(e => { clearTimeout(relogio); throw e; });
    if (lento) throw new EnvioLento();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      clearTimeout(relogio);
      await leitor.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  clearTimeout(relogio);
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { tudo.set(p, pos); pos += p.byteLength; }
  return tudo;
}

/** Teto dos corpos JSON comuns (formulários): bem acima do maior uso real. */
export const MAX_CORPO_JSON = 64 * 1024;

/**
 * Substitui req.json() nas rotas públicas: req.json() guarda o corpo inteiro na
 * memória antes de qualquer verificação, então poucas requisições gigantes
 * derrubariam o servidor. Lança SyntaxError quando o corpo é grande demais ou
 * não é JSON: o mesmo caminho de erro que req.json() já tinha.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- igual ao Request.json(): cada rota valida o que recebeu
export async function lerJsonLimitado(req: Request, maxBytes = MAX_CORPO_JSON): Promise<any> {
  const texto = await lerCorpoLimitado(req, maxBytes);
  if (texto === null) throw new SyntaxError('corpo grande demais');
  return JSON.parse(texto);
}
