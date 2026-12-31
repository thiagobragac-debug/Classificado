// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';

vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('@/lib/supabase', async orig => ({ ...(await orig<object>()), getSession: async () => null, getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }));

import AvisoTermos from './AvisoTermos';
import { StepPhotos } from '@/app/(public)/anunciar/_components/StepPhotos';
import { useEnvioDeMidia } from '@/app/(public)/anunciar/_components/useEnvioDeMidia'

afterEach(() => { cleanup(); localStorage.clear(); });

it('o aviso dos Termos some depois de fechado e não volta', () => {
  render(<AvisoTermos />);
  fireEvent.click(screen.getByText('Entendi'));
  expect(screen.queryByText('Ler os Termos')).toBeNull();
  cleanup();
  render(<AvisoTermos />);
  expect(screen.queryByText('Ler os Termos')).toBeNull();
});

it('conta criada depois dos Termos atuais não recebe o aviso de mudança', () => {
  render(<AvisoTermos contaCriadaEm="2026-12-30T20:00:00Z" />);
  expect(screen.queryByText('Ler os Termos')).toBeNull();
  cleanup();
  render(<AvisoTermos contaCriadaEm="2026-07-04T12:00:00Z" />);
  expect(screen.getByText('Ler os Termos')).toBeTruthy();
});

it('só publica depois de marcar a declaração', () => {
  const enviar = vi.fn((e: React.FormEvent) => e.preventDefault());
  const Tela = () => {
    const m = useForm({ defaultValues: { fotos: [] } });
    return <FormProvider {...m}><form onSubmit={enviar}><StepPhotos onPrev={() => {}} isSubmitting={false} envio={useEnvioDeMidia()} /></form></FormProvider>;
  };
  render(<Tela />);
  const botao = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  fireEvent.click(botao);
  expect(enviar).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toContain('Marque a declaração');
  fireEvent.click(document.querySelector('input[type="checkbox"]')!);
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(botao);
  expect(enviar).toHaveBeenCalledTimes(1);
});
