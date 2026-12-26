/**
 * Lê o corpo da requisição como texto, desistindo assim que passar de
 * `maxBytes`. Devolve null quando passa. Os bytes são preservados exatamente
 * (assinatura de webhook é calculada sobre o texto cru).
 */
export async function lerCorpoLimitado(req: Request, maxBytes: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > maxBytes) return null;
  if (!req.body) return '';
  const leitor = req.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await leitor.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  // Mesma decodificação de Request.text() (UTF-8).
  return new TextDecoder().decode(Buffer.concat(partes));
}
