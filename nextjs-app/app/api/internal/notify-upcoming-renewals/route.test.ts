import { describe, it, expect, vi, beforeEach } from 'vitest';

const DIA = 86_400_000;
let subs: any[] = [];
let chaves = new Set<string>();
let envios: { email: string; dados: any }[] = [];
let envioOk = true;

vi.mock('@/lib/supabase-admin', () => ({
  createAdminClient: () => ({
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@teste` } } }) } },
    from: (tabela: string) => {
      const q: any = {}; let id = '';
      for (const m of ['select', 'not']) q[m] = () => q;
      q.eq = (_c: string, v: string) => { id = v; return q; };
      q.limit = async () => ({ data: subs, error: null });
      q.maybeSingle = async () => ({ data: { country: id === 'ar' ? 'Argentina' : 'Brasil' } });
      q.insert = async (l: { id: string }) => { if (chaves.has(l.id)) return { error: { code: '23505' } }; chaves.add(l.id); return { error: null }; };
      q.delete = () => ({ eq: async (_c: string, v: string) => { if (tabela === 'webhook_events') chaves.delete(v); return { error: null }; } });
      return q;
    },
  }),
}));
vi.mock('@/lib/subscription-emails', () => ({
  idiomaPorPais: (p: string) => (p === 'Brasil' ? 'pt' : 'es'),
  montarEmailAvisoRenovacao: (d: any) => d,
  enviarSemBloquear: async (email: string, dados: any) => { envios.push({ email, dados }); return envioOk; },
}));

import { GET } from './route';
const rodar = async () => (await GET(new Request('http://x', { headers: { authorization: 'Bearer s' } }))).json();
function assinatura(user_id: string) {
  const fim = new Date(Date.now() + 3 * DIA);
  const criada = new Date(fim); criada.setMonth(criada.getMonth() - 1);
  return { id: `sub-${user_id}`, user_id, plan: 'pro', billing_cycle: 'monthly', currency: 'BRL', created_at: criada.toISOString(), current_period_end: fim.toISOString(), promo_full_price: 79 };
}

describe('aviso de renovação', () => {
  beforeEach(() => { process.env.CRON_SECRET = 's'; subs = [assinatura('br'), assinatura('ar')]; chaves = new Set(); envios = []; envioOk = true; });

  it('cada assinante recebe no próprio e-mail e no idioma do seu país', async () => {
    expect(await rodar()).toMatchObject({ candidatos: 2, enviados: 2, falhas: 0 });
    expect(envios.map((e) => [e.email, e.dados.idioma])).toEqual([['br@teste', 'pt'], ['ar@teste', 'es']]);
  });
  it('segunda execução não reenvia', async () => {
    await rodar();
    expect(await rodar()).toMatchObject({ enviados: 0, jaAvisados: 2 });
    expect(envios).toHaveLength(2);
  });
  it('envio falhou: libera a chave para tentar de novo', async () => {
    envioOk = false;
    expect(await rodar()).toMatchObject({ enviados: 0, falhas: 2 });
    expect(chaves.size).toBe(0);
  });
});
