import { isSafeExternalUrl } from '@/lib/seguranca/safe-url';

/**
 * `organizer` do schema.org Event. A `url` é a do próprio organizador e só
 * entra quando é um endereço válido: o contato da leiloeira também aceita
 * telefone ou e-mail. Sem nome, devolve undefined (o JSON omite o campo).
 */
export function organizadorJsonLd(nome?: string | null, site?: string | null) {
  const name = nome?.trim();
  if (!name) return undefined;
  const url = site?.trim();
  return {
    '@type': 'Organization' as const,
    name,
    ...(url && isSafeExternalUrl(url) ? { url } : {}),
  };
}
