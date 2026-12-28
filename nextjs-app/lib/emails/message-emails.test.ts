import { describe, it, expect } from 'vitest';
import {
  deveAvisar,
  trechoDaMensagem,
  idiomaDoDestinatario,
  montarEmailNovaMensagem,
  urlDaImagem,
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
  const vend = montarEmailNovaMensagem({ idioma: 'pt', papel: 'vendedor', ...base, precoFormatado: 'R$ 12.000,00', local: 'Uberaba, Minas Gerais' });
  const comp = montarEmailNovaMensagem({ idioma: 'pt', papel: 'comprador', ...base });

  it('vendedor: assunto, etiqueta e botão dizem que ele está VENDENDO', () => {
    expect(vend.subject).toBe('Vendendo · João da Fazenda escreveu sobre o seu anúncio "Touro Nelore PO"');
    for (const corpo of [vend.text, vend.html]) {
      expect(corpo).toContain('VOCÊ ESTÁ VENDENDO');
      expect(corpo).toContain('Seu anúncio recebeu uma mensagem');
    }
    expect(vend.html).toContain('Responder ao comprador');
    expect(vend.html).toContain('SEU ANÚNCIO');
  });

  it('comprador: assunto, etiqueta e botão dizem que ele está COMPRANDO', () => {
    expect(comp.subject).toBe('Comprando · João da Fazenda respondeu sobre "Touro Nelore PO"');
    for (const corpo of [comp.text, comp.html]) {
      expect(corpo).toContain('VOCÊ ESTÁ COMPRANDO');
      expect(corpo).toContain('O vendedor respondeu a você');
    }
    expect(comp.html).toContain('Responder ao vendedor');
    expect(comp.html).toContain('ANÚNCIO QUE VOCÊ CONSULTOU');
  });

  it('os dois layouts não se confundem: cor e etiqueta de um nunca aparecem no outro', () => {
    expect(vend.html).toContain('#15803D');
    expect(vend.html).not.toContain('#D97706');
    expect(vend.html).not.toContain('COMPRANDO');
    expect(comp.html).toContain('#D97706');
    expect(comp.html).not.toContain('#15803D');
    expect(comp.html).not.toContain('VENDENDO');
  });

  it('mostra o trecho, preço/local quando há, e leva pra aba Mensagens', () => {
    expect(vend.text).toContain('"Ainda está disponível?"');
    expect(vend.html).toContain('R$ 12.000,00 · Uberaba, Minas Gerais');
    expect(vend.html).toContain('/painel#messages');
    expect(vend.text).toContain('/painel#messages');
  });

  it('avisa que responder ao e-mail não funciona e mostra onde desligar os avisos', () => {
    for (const m of [vend, comp]) {
      expect(m.text).toContain('Não responda a este e-mail');
      expect(m.text).toContain('/painel#profile');
      expect(m.html).toContain('/painel#profile');
    }
  });

  it('ES: os dois papéis em espanhol', () => {
    const v = montarEmailNovaMensagem({ idioma: 'es', papel: 'vendedor', ...base });
    const c = montarEmailNovaMensagem({ idioma: 'es', papel: 'comprador', ...base });
    expect(v.subject).toBe('Vendiendo · João da Fazenda escribió sobre tu anuncio "Touro Nelore PO"');
    expect(v.html).toContain('ESTÁS VENDIENDO');
    expect(c.subject).toBe('Comprando · João da Fazenda respondió sobre "Touro Nelore PO"');
    expect(c.html).toContain('ESTÁS COMPRANDO');
    expect(c.text).toContain('No respondas a este correo');
  });

  it('texto do usuário nunca entra cru no HTML (nome, título e mensagem são escapados)', () => {
    const m = montarEmailNovaMensagem({ idioma: 'pt', papel: 'vendedor', remetente: '<b>x</b>', tituloAnuncio: 'A "B" <script>alert(1)</script>', trecho: '<img src=x onerror=alert(1)>' });
    expect(m.html).not.toContain('<script>');
    expect(m.html).not.toContain('<img src=x');
    expect(m.html).not.toContain('<b>x</b>');
    expect(m.html).toContain('&lt;script&gt;');
  });

  it('nunca inclui endereço de e-mail de ninguém', () => {
    for (const m of [vend, comp]) expect(m.text + m.html).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  });
});

describe('urlDaImagem', () => {
  it('aceita só URL https do Storage do Supabase; recusa o resto', () => {
    expect(urlDaImagem('https://rfzuzuobwuanmbrcthqe.supabase.co/storage/v1/object/public/ad-images/x.jpg')).toContain('/x.jpg');
    expect(urlDaImagem('https://site-externo.example/x.jpg')).toBeNull();
    expect(urlDaImagem('javascript:alert(1)')).toBeNull();
    expect(urlDaImagem(null)).toBeNull();
    expect(urlDaImagem('')).toBeNull();
  });
});
