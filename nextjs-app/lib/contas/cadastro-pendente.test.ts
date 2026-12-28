import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ getSession: vi.fn(), updateProfile: vi.fn() }));
vi.mock('../supabase', () => m);
import { aplicarCadastroPendente, guardarCadastroPendente } from './cadastro-pendente';

const dados = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => dados.get(k) ?? null,
  setItem: (k: string, v: string) => void dados.set(k, v),
  removeItem: (k: string) => void dados.delete(k),
});
const sessao = (email: string) => m.getSession.mockResolvedValue({ user: { id: 'u1', email } });

describe('cadastro pendente', () => {
  beforeEach(() => { dados.clear(); vi.clearAllMocks(); vi.useRealTimers(); });
  it('grava uma vez e limpa', async () => {
    guardarCadastroPendente(' Ana@x.com ', { city: 'Uberaba' });
    sessao('ana@x.com');
    expect(await aplicarCadastroPendente()).toBe(true);
    expect(m.updateProfile).toHaveBeenCalledWith('u1', { city: 'Uberaba' });
    expect(await aplicarCadastroPendente()).toBe(false);
  });
  it('não mistura contas', async () => {
    guardarCadastroPendente('ana@x.com', { city: 'Uberaba' });
    sessao('bia@x.com');
    expect(await aplicarCadastroPendente()).toBe(false);
    expect(m.updateProfile).not.toHaveBeenCalled();
    expect(dados.size).toBe(1);
  });
  it('falha ao gravar mantém para a próxima', async () => {
    guardarCadastroPendente('ana@x.com', { city: 'Uberaba' });
    sessao('ana@x.com');
    m.updateProfile.mockRejectedValueOnce(new Error('rede'));
    expect(await aplicarCadastroPendente()).toBe(false);
    expect(dados.size).toBe(1);
  });
  it('expira em 7 dias', async () => {
    guardarCadastroPendente('ana@x.com', { city: 'Uberaba' });
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 8 * 86400000);
    expect(await aplicarCadastroPendente()).toBe(false);
    expect(dados.size).toBe(0);
  });
});
