import { describe, it, expect } from 'vitest';
import {
  deveAvisar,
  trechoDaMensagem,
  idiomaDoDestinatario,
  montarEmailNovaMensagem,
} from './message-emails';

// Aviso por e-mail de nova mensagem no chat (2026-12-24). Estes testes travam
// as duas coisas que importam pro usuário: QUANDO ele é avisado (uma vez por
// rajada, nunca enquanto está conversando) e O QUE o e-mail diz.

const COMPRADOR = '11111111-1111-4111-8111-111111111111';
const VENDEDOR = '22222222-2222-4222-8222-222222222222';
const t = (minutosAtras: number) => new Date(Date.UTC(2026, 11, 24, 12, 0, 0) - minutosAtras * 60_000).toISOString();
const nova = { sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: t(0) };

describe('deveAvisar', () => {
  it('primeira mensagem da conversa: avisa', () => {
    expect(deveAvisar(nova, [])).toBe(true);
  });

  it('o mesmo remetente já escreveu há 5 min: NÃO avisa de novo (uma rajada = um e-mail)', () => {
    expect(deveAvisar(nova, [{ sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: t(5) }])).toBe(false);
  });

  it('o mesmo remetente escreveu há 29 min: ainda é a mesma rajada', () => {
    expect(deveAvisar(nova, [{ sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: t(29) }])).toBe(false);
  });

  it('o mesmo remetente escreveu há 31 min: conversa retomada, avisa de novo', () => {
    expect(deveAvisar(nova, [{ sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: t(31) }])).toBe(true);
  });

  it('o destinatário respondeu há 3 min: está com o chat aberto, NÃO avisa', () => {
    expect(deveAvisar(nova, [{ sender_id: VENDEDOR, receiver_id: COMPRADOR, created_at: t(3) }])).toBe(false);
  });

  it('o destinatário respondeu há 20 min e sumiu: avisa', () => {
    expect(deveAvisar(nova, [{ sender_id: VENDEDOR, receiver_id: COMPRADOR, created_at: t(20) }])).toBe(true);
  });

  it('nunca avisa quem escreve pra si mesmo', () => {
    expect(deveAvisar({ sender_id: VENDEDOR, receiver_id: VENDEDOR, created_at: t(0) }, [])).toBe(false);
  });

  it('mensagem com data futura ou inválida na lista é ignorada, não bloqueia o aviso', () => {
    expect(deveAvisar(nova, [
      { sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: t(-10) },
      { sender_id: COMPRADOR, receiver_id: VENDEDOR, created_at: 'não é data' },
    ])).toBe(true);
  });
});

describe('trechoDaMensagem', () => {
  it('vira uma linha só, sem quebras nem espaços repetidos', () => {
    expect(trechoDaMensagem('  Olá!\n\nTenho   interesse\r\nno touro. ')).toBe('Olá! Tenho interesse no touro.');
  });

  it('corta mensagem longa com reticências, sem passar do limite', () => {
    const r = trechoDaMensagem('a'.repeat(1000), 280);
    expect(r.length).toBe(280);
    expect(r.endsWith('…')).toBe(true);
  });
});

describe('idiomaDoDestinatario', () => {
  it('Brasil, vazio e desconhecidos => pt; Argentina/Uruguai/Paraguai (nome em PT ou ES) => es', () => {
    expect(idiomaDoDestinatario('Brasil')).toBe('pt');
    expect(idiomaDoDestinatario(null)).toBe('pt');
    expect(idiomaDoDestinatario('')).toBe('pt');
    expect(idiomaDoDestinatario('Argentina')).toBe('es');
    expect(idiomaDoDestinatario(' uruguai ')).toBe('es');
    expect(idiomaDoDestinatario('Paraguay')).toBe('es');
  });
});

describe('montarEmailNovaMensagem', () => {
  const base = { remetente: 'João da Fazenda', tituloAnuncio: 'Touro Nelore PO', trecho: 'Ainda está disponível?' };

  it('PT: diz quem escreveu, sobre qual anúncio, mostra o trecho e leva pra aba Mensagens', () => {
    const m = montarEmailNovaMensagem({ idioma: 'pt', ...base });
    expect(m.subject).toBe('Nova mensagem sobre "Touro Nelore PO"');
    expect(m.text).toContain('João da Fazenda enviou uma mensagem para você');
    expect(m.text).toContain('"Ainda está disponível?"');
    expect(m.text).toContain('/painel#messages');
  });

  it('PT: avisa que responder ao e-mail não funciona e mostra onde desligar os avisos', () => {
    const m = montarEmailNovaMensagem({ idioma: 'pt', ...base });
    expect(m.text).toContain('Não responda a este e-mail');
    expect(m.text).toContain('/painel#profile');
  });

  it('ES: mesmo conteúdo em espanhol', () => {
    const m = montarEmailNovaMensagem({ idioma: 'es', ...base });
    expect(m.subject).toBe('Nuevo mensaje sobre "Touro Nelore PO"');
    expect(m.text).toContain('João da Fazenda te envió un mensaje');
    expect(m.text).toContain('/painel#messages');
    expect(m.text).toContain('No respondas a este correo');
    expect(m.text).toContain('/painel#profile');
  });

  it('nunca inclui endereço de e-mail de ninguém no corpo', () => {
    const m = montarEmailNovaMensagem({ idioma: 'pt', ...base });
    expect(m.text).not.toMatch(/[^\s"]+@[^\s"]+\.[a-z]{2,}/i);
  });
});
