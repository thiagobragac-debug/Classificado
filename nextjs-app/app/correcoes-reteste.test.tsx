// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const m = vi.hoisted(() => ({ signup: vi.fn(), rpcAdmin: vi.fn() }));
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('@/components/TurnstileWidget', () => ({ verificacaoPendente: () => null, TurnstileWidget: () => null }));
vi.mock('next/navigation', () => ({ usePathname: () => '/anuncio/touro-nelore', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/script', () => ({ default: ({ src, id }: { src?: string; id?: string }) => <i data-testid="script" data-src={src ?? id} /> }));
vi.mock('@/lib/supabase', () => ({
  signupWithEmail: m.signup,
  updateProfile: vi.fn(),
  sendMessage: vi.fn(),
  SendMessageError: class extends Error {},
  getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}));

import { CookieConsent } from '@/components/CookieConsent';
import { abrirPreferenciasDeCookies, lerConsentimento } from '@/lib/seguranca/cookie-consent';
import { AdMessageForm } from '@/components/ads/AdMessageForm';
import { RegisterForm } from '@/app/(public)/login/components/RegisterForm';

afterEach(cleanup);

describe('aviso de cookies', () => {
  beforeEach(() => { document.cookie = 'tc_cookies=; Max-Age=0; Path=/'; });
  const abrir = () => render(<CookieConsent adsenseClientId="ca-pub-1" gaId="G-1" escolhaInicial={lerConsentimento()} />);

  it('já sai no HTML do servidor para quem não escolheu, e não sai para quem escolheu', () => {
    expect(renderToString(<CookieConsent />)).toContain('Aceitar todos');
    expect(renderToString(<CookieConsent escolhaInicial="essenciais" />)).not.toContain('Aceitar todos');
  });

  it('nada do Google carrega antes da escolha', () => {
    abrir();
    expect(screen.getByText('Só os necessários')).toBeInTheDocument();
    expect(screen.queryAllByTestId('script')).toHaveLength(0);
  });
  it('recusar fecha o aviso, continua sem Google e é lembrado', () => {
    abrir();
    fireEvent.click(screen.getByText('Só os necessários'));
    expect(screen.queryByText('Aceitar todos')).toBeNull();
    expect(screen.queryAllByTestId('script')).toHaveLength(0);
    cleanup();
    abrir();
    expect(screen.queryByText('Aceitar todos')).toBeNull();
  });
  it('aceitar carrega medição e publicidade, e dá para reabrir a escolha', async () => {
    abrir();
    fireEvent.click(screen.getByText('Aceitar todos'));
    expect(screen.getAllByTestId('script').map(s => s.dataset.src).join()).toMatch(/adsbygoogle.*gtag/);
    abrirPreferenciasDeCookies();
    expect(await screen.findByText('Só os necessários')).toBeInTheDocument();
  });
});

describe('aceite dos Termos no cadastro', () => {
  const preencher = () => {
    const { container } = render(<RegisterForm onSetAlert={() => {}} onSuccess={() => {}} />);
    const v = { name: 'Jose Teste', display: 'Fazenda', doc: '52998224725', phone: '31999998888', cep: '1', email: 'a@b.com', password: 'Senha123!', 'confirm-password': 'Senha123!' };
    for (const [k, x] of Object.entries({ ...v, cep: '30130-010' })) fireEvent.input(container.querySelector(`#reg-${k}`)!, { target: { value: x } });
    return container;
  };
  it('sem marcar a caixa, não cria a conta e explica', async () => {
    const c = preencher();
    fireEvent.submit(c.querySelector('form')!);
    expect(await screen.findByText(/é preciso aceitar os Termos/)).toBeInTheDocument();
    expect(m.signup).not.toHaveBeenCalled();
  });
  it('marcando a caixa, cria', async () => {
    m.signup.mockResolvedValue(undefined);
    const c = preencher();
    fireEvent.click(c.querySelector('#reg-terms')!);
    fireEvent.submit(c.querySelector('form')!);
    await waitFor(() => expect(m.signup).toHaveBeenCalledTimes(1), { timeout: 4000 });
  });
});

it('"Fazer login" no anúncio volta para o anúncio', async () => {
  render(<AdMessageForm adId="a" receiverId="v" />);
  expect(await screen.findByText('Fazer login')).toHaveAttribute('href', '/login?redirectTo=%2Fanuncio%2Ftouro-nelore');
});
