'use client'

import { formatPrice } from '@/lib/currency'
import { rotuloLote } from '@/lib/leiloes/rotulo-lote'

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): componente inteiro
// (toasts, avisos, labels, aria-labels) ficava fixo em português mesmo com
// ES selecionado — nunca importava useLang(). Strings novas que não existem
// no dicionário global (lib/constants.ts) seguem o mesmo padrão local já
// usado em components/ads/AdsSidebar.tsx.
export const TEXTO_LANCE = {
  pt: {
    closeModal: 'Fechar modal',
    noMedia: 'Sem mídia',
    currentBid: 'LANCE ATUAL',
    lastBid: 'ÚLTIMO LANCE',
    initialBid: 'LANCE INICIAL',
    winning: 'Você está vencendo!',
    won: 'Seu lance foi o maior',
    winningNotice: 'O maior lance é seu. Se alguém superar, avisamos aqui.',
    wonNotice: (org: string) => `O maior lance registrado foi o seu. O resultado depende de confirmação ${org ? `de ${org}` : 'da leiloeira'}, que combina pagamento e entrega com você.`,
    raised: (amount: string) => `O lance subiu. Agora o mínimo é ${amount}.`,
    highBid: (amount: string) => `Confira o valor: o lance mínimo agora é ${amount}.`,
    responsibility: (org: string) => `O Tauze Class divulga o leilão e registra os lances. O leilão, os lotes, o pagamento e a entrega são de responsabilidade ${org ? `de ${org}` : 'da leiloeira e do vendedor'}.`,
    commitment: 'Ao confirmar, você se compromete com este valor e concorda com os',
    terms: 'Termos de Uso',
    contactNotice: (org: string) => `Se o seu lance for o maior, seu nome, telefone e e-mail serão passados ${org ? `a ${org}` : 'à leiloeira'} para combinar pagamento e entrega.`,
    loginLink: 'Entrar para dar lances',
    confirmBidQuestion: (amount: string) => `Confirmar lance de ${amount}?`,
    sending: 'Enviando…',
    confirm: 'Confirmar',
    cancel: 'Cancelar',
    cancelledNotice: 'Este leilão foi cancelado. Não é possível dar lances.',
    noBidsNotice: 'Este leilão não recebe lances pelo site.',
    notLiveNotice: 'Este leilão ainda não está ao vivo. Lances abrem quando a transmissão iniciar.',
    closedNotice: 'Este leilão já foi encerrado. Não é mais possível dar lances.',
    quickBids: 'Lances Rápidos',
    orManualBid: 'Ou dê um lance manual',
    manualBidLabel: 'Valor do lance manual',
    minLabel: (amount: string) => `Mínimo: ${amount}`,
    placeBid: 'Dar Lance',
    minValidBid: (amount: string) => `Lance mínimo válido: ${amount}`,
    lotTitle: (num: string, title: string) => `${rotuloLote(num)} — ${title}`,
    lotVideoTitle: (num: string) => `Vídeo do lote ${num}`,
    lotPhotoAlt: (num: string, title: string) => `Foto do lote ${num}: ${title}`,
    // Avisos antecipados de UI (o RPC continua sendo a validação real)
    cancelledToast: 'Este leilão foi cancelado — não é possível dar lances.',
    notLiveToast: 'Este leilão ainda não está ao vivo — lances abrem quando a transmissão iniciar.',
    semTelefone: 'Para dar lances, cadastre antes o seu telefone. A leiloeira usa esse número para falar com quem vence.', cadastrarTelefone: 'Cadastrar telefone',
    loginRequired: 'Você precisa estar logado para dar lances.',
    minBidToast: (amount: string) => `O lance deve ser de pelo menos ${amount}.`,
    maxBidToast: (amount: string) => `Valor muito alto. Agora o lance máximo é ${amount}. Confira se não digitou um zero a mais.`,
    emptyBid: 'Informe um valor de lance.',
    bidSuccess: (amount: string) => `Lance de ${amount} registrado com sucesso!`,
    bidGenericError: 'Erro ao registrar lance.',
  },
  es: {
    closeModal: 'Cerrar modal',
    noMedia: 'Sin contenido multimedia',
    currentBid: 'PUJA ACTUAL',
    lastBid: 'ÚLTIMA PUJA',
    initialBid: 'PUJA INICIAL',
    winning: '¡Estás ganando!',
    won: 'Tu puja fue la más alta',
    winningNotice: 'La puja más alta es tuya. Si alguien la supera, te avisamos aquí.',
    wonNotice: (org: string) => `La puja más alta registrada fue la tuya. El resultado depende de la confirmación ${org ? `de ${org}` : 'de la casa de remates'}, que coordina el pago y la entrega contigo.`,
    raised: (amount: string) => `La puja subió. Ahora el mínimo es ${amount}.`,
    highBid: (amount: string) => `Revisa el valor: la puja mínima ahora es ${amount}.`,
    responsibility: (org: string) => `Tauze Class publica el remate y registra las pujas. El remate, los lotes, el pago y la entrega son responsabilidad ${org ? `de ${org}` : 'de la casa de remates y del vendedor'}.`,
    commitment: 'Al confirmar, te comprometes con este valor y aceptas los',
    terms: 'Términos de Uso',
    contactNotice: (org: string) => `Si tu puja es la más alta, tu nombre, teléfono y correo se le pasarán a ${org || 'la casa de remates'} para coordinar el pago y la entrega.`,
    loginLink: 'Ingresar para pujar',
    confirmBidQuestion: (amount: string) => `¿Confirmar puja de ${amount}?`,
    sending: 'Enviando…',
    confirm: 'Confirmar',
    cancel: 'Cancelar',
    cancelledNotice: 'Este remate fue cancelado. No es posible pujar.',
    noBidsNotice: 'Este remate no recibe pujas por el sitio.',
    notLiveNotice: 'Este remate todavía no está en vivo. Las pujas abren cuando comience la transmisión.',
    closedNotice: 'Este remate ya fue finalizado. Ya no es posible pujar.',
    quickBids: 'Pujas Rápidas',
    orManualBid: 'O haz una puja manual',
    manualBidLabel: 'Valor de la puja manual',
    minLabel: (amount: string) => `Mínimo: ${amount}`,
    placeBid: 'Pujar',
    minValidBid: (amount: string) => `Puja mínima válida: ${amount}`,
    lotTitle: (num: string, title: string) => `${rotuloLote(num)} — ${title}`,
    lotVideoTitle: (num: string) => `Video del lote ${num}`,
    lotPhotoAlt: (num: string, title: string) => `Foto del lote ${num}: ${title}`,
    cancelledToast: 'Este remate fue cancelado — no es posible pujar.',
    notLiveToast: 'Este remate todavía no está en vivo — las pujas abren cuando comience la transmisión.',
    semTelefone: 'Para pujar, registra antes tu teléfono. La casa de remates usa ese número para hablar con quien gana.', cadastrarTelefone: 'Registrar teléfono',
    loginRequired: 'Necesitas iniciar sesión para pujar.',
    minBidToast: (amount: string) => `La puja debe ser de al menos ${amount}.`,
    maxBidToast: (amount: string) => `Valor muy alto. Ahora la puja máxima es ${amount}. Fíjate si no escribiste un cero de más.`,
    emptyBid: 'Ingresa un valor de puja.',
    bidSuccess: (amount: string) => `¡Puja de ${amount} registrada con éxito!`,
    bidGenericError: 'Error al registrar la puja.',
  },
} as const;

// BUG CORRIGIDO (auditoria de i18n, 2026-08-26/27): as mensagens de erro do
// RPC place_lot_bid_atomic (e do guard-clause equivalente em
// lib/supabase.ts:placeLotBid) vêm cruas em português direto do Postgres —
// não dá pra mudar a migration/RPC de leilão fora de coordenação com outras
// frentes, então mapeamos as strings conhecidas pra uma versão em espanhol
// aqui na UI antes de exibir no toast. Fallback: mostra a string crua se
// não reconhecer (nunca esconde o erro real do usuário).
const KNOWN_BID_ERRORS_ES: Record<string, string> = {
  'Não autenticado': 'No autenticado',
  'Lote não encontrado': 'Lote no encontrado',
  'Este leilão já terminou.': 'Este remate ya terminó.',
  'Cadastre seu telefone em Painel > Meu perfil antes de dar lances.': 'Registra tu teléfono en Panel > Mi perfil antes de pujar.',
  'Este leilão não está ao vivo': 'Este remate no está en vivo',
  'Este leilão não está aceitando lances no momento': 'Este remate no está aceptando pujas en este momento',
  'Erro ao processar o lance. Tente novamente.': 'Error al procesar la puja. Intenta de nuevo.',
  'Erro ao processar lance.': 'Error al procesar la puja.',
  'Valor do lance inválido.': 'Valor de la puja inválido.',
  'Confirme seu e-mail antes de dar lances.': 'Confirma tu correo antes de pujar.',
  'Sua conta está bloqueada e não pode dar lances.': 'Tu cuenta está bloqueada y no puede pujar.',
  'Você já tem o maior lance neste lote.': 'Ya tienes la puja más alta en este lote.',
};

export function translateBidError(msg: string, lang: string): string {
  const minimo = msg.match(/^Lance deve ser de pelo menos ([\d.]+)$/);
  if (minimo) {
    const valor = formatPrice(Number(minimo[1]), 'BRL', lang as 'pt' | 'es');
    return lang === 'es' ? `La puja debe ser de al menos ${valor}.` : `O lance deve ser de pelo menos ${valor}.`;
  }
  const freio = msg.match(/^O preço deste lote subiu muito em poucos minutos\. Lance deve ser de no máximo ([\d.]+)$/);
  if (freio) {
    const valor = formatPrice(Number(freio[1]), 'BRL', lang as 'pt' | 'es');
    return lang === 'es' ? `El precio de este lote subió mucho en pocos minutos. Por ahora la puja máxima es ${valor}.` : `O preço deste lote subiu muito em poucos minutos. Por enquanto o lance máximo é ${valor}.`;
  }
  const maximo = msg.match(/^Lance deve ser de no máximo ([\d.]+)$/);
  if (maximo) return TEXTO_LANCE[lang === 'es' ? 'es' : 'pt'].maxBidToast(formatPrice(Number(maximo[1]), 'BRL', lang as 'pt' | 'es'));
  if (lang !== 'es') return msg;
  if (KNOWN_BID_ERRORS_ES[msg]) return KNOWN_BID_ERRORS_ES[msg];
  return msg;
}
