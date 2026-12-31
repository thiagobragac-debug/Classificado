import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// POST /api/messages (2026-12-24). Trava o contrato da rota: quem pode enviar,
// o que volta em cada erro (as telas escolhem o texto pelo campo `error`) e
// que o aviso por e-mail só é disparado quando a mensagem foi gravada.

const ME = '11111111-1111-4111-8111-111111111111';
const OUTRO = '22222222-2222-4222-8222-222222222222';
const AD = '33333333-3333-4333-8333-333333333333';

const estado = vi.hoisted(() => ({
  user: null as { id: string } | null,
  insertResult: { data: null as unknown, error: null as { code?: string; message?: string } | null },
  inserido: null as Record<string, unknown> | null,
  avisos: [] as unknown[],
  foraDoAr: false,
}));

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  // Fora de uma requisição real o after() do Next lança; no teste roda na hora.
  after: (fn: () => unknown) => { void fn(); },
}));

vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: estado.user } }) },
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        estado.inserido = row;
        return { select: () => ({ single: async () => estado.insertResult }) };
      },
    }),
  }),
  createClientForToken: () => { throw new Error('não usado neste teste'); },
}));

vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({ rpc: async () => ({ data: estado.foraDoAr, error: null }) }) }));

vi.mock('@/lib/emails/message-emails', () => ({
  avisarNovaMensagemPorEmail: async (m: unknown) => { estado.avisos.push(m); return 'enviado'; },
}));

import { POST } from './route';

function req(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest('https://www.tauzeclass.com.br/api/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const valido = { adId: AD, receiverId: OUTRO, content: '  Olá, ainda está disponível?  ' };
const gravada = { id: 'm1', ad_id: AD, sender_id: ME, receiver_id: OUTRO, content: 'Olá, ainda está disponível?', status: 'sent', created_at: '2026-12-24T12:00:00Z' };

beforeEach(() => {
  estado.user = { id: ME };
  estado.insertResult = { data: gravada, error: null };
  estado.inserido = null;
  estado.avisos = [];
});

describe('POST /api/messages', () => {
  it('grava como o próprio usuário logado (sender_id vem da sessão, nunca do corpo), com o texto aparado, e dispara o aviso', async () => {
    const res = await POST(req({ ...valido, senderId: OUTRO, sender_id: OUTRO }));
    expect(res.status).toBe(201);
    expect(estado.inserido).toEqual({ ad_id: AD, sender_id: ME, receiver_id: OUTRO, content: 'Olá, ainda está disponível?' });
    expect((await res.json()).message.id).toBe('m1');
    expect(estado.avisos).toEqual([gravada]);
  });

  it('sem sessão: 401 e nada é gravado nem avisado', async () => {
    estado.user = null;
    const res = await POST(req(valido));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('unauthorized');
    expect(estado.inserido).toBeNull();
    expect(estado.avisos).toEqual([]);
  });

  it('origem de outro site: 403 (proteção CSRF)', async () => {
    const res = await POST(req(valido, { Origin: 'https://site-malicioso.example' }));
    expect(res.status).toBe(403);
    expect(estado.inserido).toBeNull();
  });

  it.each([
    ['JSON quebrado', '{nao-json'],
    ['adId inválido', { ...valido, adId: 'abc' }],
    ['receiverId inválido', { ...valido, receiverId: '' }],
    ['mensagem vazia', { ...valido, content: '   ' }],
    ['mensagem acima de 1000 caracteres', { ...valido, content: 'a'.repeat(1001) }],
    ['mensagem pra si mesmo', { ...valido, receiverId: ME }],
  ])('%s: 400 e nada é gravado', async (_nome, body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect(estado.inserido).toBeNull();
    expect(estado.avisos).toEqual([]);
  });

  it('limite de envio do banco (gatilho): 429 rate_limited, sem aviso', async () => {
    estado.insertResult = { data: null, error: { code: 'P0001', message: 'Rate limit exceeded: Você atingiu o limite...' } };
    const res = await POST(req(valido));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('rate_limited');
    expect(estado.avisos).toEqual([]);
  });

  it('regra do banco recusou (não é o dono do anúncio nem uma resposta): 403 not_allowed', async () => {
    estado.insertResult = { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
    const res = await POST(req(valido));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('not_allowed');
    expect(estado.avisos).toEqual([]);
  });

  it('erro inesperado do banco: 500 genérico, sem vazar o detalhe do Postgres', async () => {
    estado.insertResult = { data: null, error: { code: '42P17', message: 'infinite recursion detected in policy for relation "messages"' } };
    const res = await POST(req(valido));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({ error: 'internal' });
    expect(JSON.stringify(body)).not.toContain('recursion');
    expect(estado.avisos).toEqual([]);
  });
});

it('conta bloqueada ou excluída: diz que ela não recebe mensagens', async () => {
  estado.insertResult = { data: null, error: { code: '42501', message: 'rls' } };
  estado.foraDoAr = true;
  const r = await POST(req(valido));
  expect([r.status, (await r.json()).error, estado.avisos]).toEqual([403, 'receiver_unavailable', []]);
  estado.foraDoAr = false;
  expect((await (await POST(req(valido))).json()).error).toBe('not_allowed');
});
