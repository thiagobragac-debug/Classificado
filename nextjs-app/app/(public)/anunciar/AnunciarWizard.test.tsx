// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { useFormContext } from 'react-hook-form';

// Rascunho automático x publicação: gravações lentas não podem duplicar o
// anúncio nem devolvê-lo a 'draft' depois de enviado.
const h = vi.hoisted(() => ({ log: [] as string[], logado: true, conta: 'maria', soltar: [] as Array<() => void>, lento: true, naConta: null as any }));
const gravar = (nome: string, ret?: any) => new Promise(ok => {
  h.log.push(nome);
  const fim = () => { h.log.push('fim ' + nome); ok(ret); };
  if (h.lento) h.soltar.push(fim); else fim();
});
vi.mock('@/lib/supabase', () => ({
  createAd: (p: any) => gravar('criar ' + p.status + ' ' + p.title_pt, { id: 'novo' }),
  updateAd: (id: string, p: any) => gravar('atualizar ' + id + ' ' + p.status),
  deleteAdImages: vi.fn(), deleteAdVideo: vi.fn(),
  getSupabase: () => ({ from: () => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.naConta, error: null }) }; return q; }, auth: { getSession: async () => ({ data: { session: h.logado ? { user: { id: h.conta } } : null } }) } }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/dynamic', () => ({ default: () => ({ onNext }: any) => onNext ? <button type="button" data-proxima-etapa="" onClick={onNext}>avançar</button> : <button type="submit">publicar</button> }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => ({ confirm: async () => true }) }));
vi.mock('framer-motion', () => { const P = ({ children }: any) => <>{children}</>; return { m: { div: P }, LazyMotion: P, AnimatePresence: P, domAnimation: {} }; });
vi.mock('@/lib/toast', () => ({ showToast: vi.fn() }));
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('./_components/schema', async () => { const { z } = await import('zod'); return { createAnuncioSchema: () => z.any() }; });
vi.mock('./_components/StepData', () => ({ StepData: ({ onNext }: any) => { const { register } = useFormContext(); return <><input data-testid="titulo" {...register('titulo')} /><button type="button" data-proxima-etapa="" onClick={onNext}>avançar</button></>; } }));
import { AnunciarWizard } from './AnunciarWizard';
import '@/lib/seguranca/sanitize'; // o assistente os importa sob demanda; aquecidos, os tempos do teste valem
import '@/lib/supabase';

const base = { category_id: 'c', title_pt: '', images: [] };
const montar = (props: any = {}) => render(<AnunciarWizard initialData={null} userProfile={null} {...props} />);
const digitar = (r: any, v: string) => fireEvent.input(r.getByTestId('titulo'), { target: { value: v } });
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const soltar = () => act(async () => { h.soltar.shift()?.(); await vi.advanceTimersByTimeAsync(50); });

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); localStorage.clear(); Object.assign(h, { log: [], logado: true, conta: 'maria', soltar: [], lento: true, naConta: null }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const rascunhoLocal = (extra = {}) => localStorage.setItem('tc_draft_ad', JSON.stringify({ expires: Date.now() + 1e6, data: { ...base, title_pt: 'Do visitante', ...extra } }));

describe('troca de etapa', () => {
  it('rola para o topo da etapa nova só quando ele já saiu da tela', async () => {
    const rolar = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const caixa = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 40 } as DOMRect);
    const r = montar(); await passar(100);
    fireEvent.click(r.getByText('avançar')); await passar(100);
    expect(rolar).not.toHaveBeenCalled();
    caixa.mockReturnValue({ top: -600 } as DOMRect);
    fireEvent.click(r.getByText('avançar')); await passar(100);
    expect(rolar).toHaveBeenCalledTimes(1);
    rolar.mockRestore(); caixa.mockRestore();
  });
});

describe('rascunho automático', () => {
  it('dois salvamentos seguidos criam um só rascunho, e publicar espera e usa o mesmo', async () => {
    rascunhoLocal();
    const r = montar(); await passar(300);
    digitar(r, 'Touro 1'); await passar(1700);
    digitar(r, 'Touro 12'); await passar(1700);
    expect(h.log).toEqual(['criar draft Touro 1']);
    for (let i = 0; i < 2; i++) { fireEvent.click(r.getByText('avançar')); await passar(100); }
    fireEvent.click(r.getByText('publicar')); await passar(100);
    expect(h.log).toHaveLength(1);
    await soltar(); await passar(100); await soltar();
    expect(h.log.filter(l => l.startsWith('criar'))).toHaveLength(1);
    expect(h.log.filter(l => !l.startsWith('fim')).at(-1)).toBe('atualizar novo pending');
  });
  it('rascunho de visitante vale mais que o antigo da conta e não grava por cima dele', async () => {
    h.lento = false; rascunhoLocal();
    const r = montar({ initialData: { ...base, id: 'antigo', status: 'draft', title_pt: 'Antigo' } }); await passar(300);
    expect((r.getByTestId('titulo') as HTMLInputElement).value).toBe('Do visitante');
    expect(localStorage.getItem('tc_draft_ad')).not.toBeNull();
    digitar(r, 'Do visitante 2'); await passar(1700);
    expect(h.log[0]).toBe('criar draft Do visitante 2');
    expect(localStorage.getItem('tc_draft_ad')).toBeNull();
  });
  it('só o título, ainda sem categoria, fica guardado no aparelho', async () => {
    const r = montar(); await passar(300);
    digitar(r, 'Touro Nelore'); await passar(1700);
    expect(h.log).toEqual([]);
    expect(JSON.parse(localStorage.getItem('tc_draft_ad')!).data.title_pt).toBe('Touro Nelore');
  });
  it('título apagado não volta na próxima visita', async () => {
    const r = montar(); await passar(300);
    digitar(r, 'Touro Nelore'); await passar(1700);
    digitar(r, ''); await passar(1700);
    expect(localStorage.getItem('tc_draft_ad')).toBeNull();
  });
  it('rascunho de uma conta não aparece para outra no mesmo aparelho', async () => {
    let r = montar(); await passar(300);
    digitar(r, 'Da Maria'); await passar(1700); cleanup();
    h.conta = 'joao';
    r = montar(); await passar(300);
    expect((r.getByTestId('titulo') as HTMLInputElement).value).toBe('');
    cleanup(); h.conta = 'maria';
    r = montar(); await passar(300);
    expect((r.getByTestId('titulo') as HTMLInputElement).value).toBe('Da Maria');
  });
  it('Enter nas primeiras etapas avança em vez de publicar', async () => {
    h.lento = false;
    const r = montar(); await passar(300);
    digitar(r, 'Touro');
    for (let i = 0; i < 2; i++) { fireEvent.submit(r.container.querySelector('form')!); await passar(100); }
    expect(h.log.filter(l => l.includes('pending'))).toEqual([]);
    expect(r.getByText('publicar')).toBeTruthy();
  });
  it('visitante é convidado na 1ª etapa, e ir para o login guarda o que acabou de digitar', async () => {
    h.logado = false;
    const r = montar({ visitante: true }); await passar(300);
    digitar(r, 'Digitado agora');
    fireEvent.click(r.getByText('Entrar'));
    expect(JSON.parse(localStorage.getItem('tc_draft_ad')!).data.title_pt).toBe('Digitado agora');
    expect(h.log).toEqual([]);
  });
  it('quem tem conta não vê o convite', async () => {
    const r = montar(); await passar(300);
    expect(r.queryByText('Criar conta grátis')).toBeNull();
  });
  it('sem login guarda no navegador e não chama o banco', async () => {
    h.logado = false; rascunhoLocal();
    const r = montar(); await passar(300);
    digitar(r, 'Sem conta'); await passar(1700);
    expect([h.log, JSON.parse(localStorage.getItem('tc_draft_ad')!).data.title_pt]).toEqual([[], 'Sem conta']);
  });
  describe('a sessão acabou no meio', () => {
    // Maria tem o rascunho "r1" na conta; a sessão cai e ela toca em publicar.
    const cair = async () => {
      h.lento = false;
      const r = montar({ initialData: { ...base, id: 'r1', status: 'draft', title_pt: 'Da Maria', images: ['a.webp'] } }); await passar(300);
      h.logado = false;
      for (let i = 0; i < 2; i++) { fireEvent.click(r.getByText('avançar')); await passar(100); }
      fireEvent.click(r.getByText('publicar')); await passar(100); cleanup();
    };
    const titulo = (r: any) => (r.getByTestId('titulo') as HTMLInputElement).value;
    it('outra pessoa que entra no mesmo aparelho não vê nada', async () => {
      await cair(); Object.assign(h, { logado: true, conta: 'joao' });
      const r = montar(); await passar(300);
      expect(titulo(r)).toBe('');
    });
    it('sem ninguém ter entrado, também não aparece', async () => {
      await cair();
      const r = montar(); await passar(300);
      expect(titulo(r)).toBe('');
    });
    it('salvamento automático sem sessão guarda de quem é', async () => {
      const r = montar(); await passar(300);
      h.logado = false; digitar(r, 'Ainda da Maria'); await passar(1700);
      expect(JSON.parse(localStorage.getItem('tc_draft_ad')!).dono).toBe('maria');
    });
    it('a dona volta e continua o mesmo rascunho, sem criar outro', async () => {
      await cair(); Object.assign(h, { logado: true, log: [], naConta: { status: 'draft', images: ['a.webp'], video_url: null } });
      const r = montar(); await passar(300);
      expect(titulo(r)).toBe('Da Maria');
      for (let i = 0; i < 2; i++) { fireEvent.click(r.getByText('avançar')); await passar(100); }
      fireEvent.click(r.getByText('publicar')); await passar(100);
      expect(h.log.filter(l => !l.startsWith('fim'))).toEqual(['atualizar r1 pending']);
    });
    it('já enviado por outro aparelho: não reabre', async () => {
      await cair(); Object.assign(h, { logado: true, naConta: { status: 'pending', images: ['a.webp'], video_url: null } });
      const r = montar(); await passar(300);
      expect([titulo(r), localStorage.getItem('tc_draft_ad')]).toEqual(['', null]);
    });
    it('alterar anúncio publicado: avisa, fica na tela e não vira rascunho', async () => {
      h.lento = false;
      const r = montar({ isEditMode: true, initialData: { ...base, id: 'p1', status: 'active', title_pt: 'Publicado' } }); await passar(300);
      h.logado = false; digitar(r, 'Publicado 2');
      for (let i = 0; i < 2; i++) { fireEvent.click(r.getByText('avançar')); await passar(100); }
      fireEvent.click(r.getByText('publicar')); await passar(100);
      expect([h.log, localStorage.getItem('tc_draft_ad')]).toEqual([[], null]);
    });
  });
});
