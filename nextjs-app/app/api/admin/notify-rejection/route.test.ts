import { describe, it, expect, vi, beforeEach } from 'vitest';

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const h = vi.hoisted(() => ({ user: null as any, admin: true, mfa: true, ads: [] as any[], enviados: [] as any[], falhar: false }));
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: h.user } }) },
  from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { is_admin: h.admin } }) }) }) }),
}) }));
vi.mock('@/lib/admin-mfa', () => ({ sessaoComDuasEtapas: async () => h.mfa }));
vi.mock('@/lib/send-email', () => ({ sendEmail: async (m: any) => { if (h.falhar) throw new Error('x'); h.enviados.push(m); } }));
vi.mock('@/lib/supabase-admin', () => ({ createAdminClient: () => ({
  auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: id + '@x.y' } } }) } },
  from: (t: string) => ({ select: () => ({ in: (_c: string, ids: string[]) => t === 'profiles'
    ? Promise.resolve({ data: [{ id: 'br', country: 'Brasil' }, { id: 'ar', country: 'Argentina' }] })
    : { eq: async (_s: string, st: string) => ({ data: h.ads.filter(a => ids.includes(a.id) && a.status === st), error: null }) } }) }),
}) }));
import { POST } from './route';
const enviar = (corpo: unknown, origin = 'http://localhost:3000') => POST(new Request('http://localhost:3000/api/admin/notify-rejection', {
  method: 'POST', headers: { origin, host: 'localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify(corpo) }));

beforeEach(() => {
  Object.assign(h, { user: { id: 'adm' }, admin: true, mfa: true, enviados: [], falhar: false, ads: [
    { id: A, user_id: 'br', title_pt: 'Touro', title_es: 'Toro', rejection_reason: 'Foto ruim', status: 'rejected' },
    { id: B, user_id: 'ar', title_pt: 'Touro', title_es: 'Toro', rejection_reason: null, status: 'active' }] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('aviso de anúncio recusado', () => {
  it('só avisa sobre anúncio realmente recusado, com o motivo', async () => {
    expect(await (await enviar({ adIds: [A, B] })).json()).toEqual({ enviados: 1, falhas: 0 });
    expect(h.enviados[0].to).toBe('br@x.y');
    expect(h.enviados[0].text).toContain('Motivo: Foto ruim');
    expect(h.enviados[0].text).toContain('/anunciar?id=' + A);
  });
  it('escreve em espanhol para vendedor de fora', async () => {
    h.ads[1].status = 'rejected';
    await enviar({ adIds: [B] });
    expect(h.enviados[0].subject).toBe('Tu anuncio "Toro" no fue aprobado');
  });
  it('falha do e-mail é contada, não escondida', async () => {
    h.falhar = true;
    expect(await (await enviar({ adIds: [A] })).json()).toEqual({ enviados: 0, falhas: 1 });
  });
  it.each([['sem login', { user: null }, 401], ['não admin', { admin: false }, 403], ['sem duas etapas', { mfa: false }, 403]])('%s: recusado', async (_n, estado, status) => {
    Object.assign(h, estado);
    expect((await enviar({ adIds: [A] })).status).toBe(status);
    expect(h.enviados).toEqual([]);
  });
  it('recusa lista vazia, grande demais ou com id inválido', async () => {
    for (const adIds of [[], Array(51).fill(A), ['x'], 'x', undefined]) expect((await enviar({ adIds })).status).toBe(400);
  });
});
