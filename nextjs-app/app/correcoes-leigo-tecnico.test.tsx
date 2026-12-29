// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// Achados do teste de usuário leigo/técnico de 2026-12-26.
const m = vi.hoisted(() => ({ cobrancas: [] as any[], signup: vi.fn(), perfil: vi.fn() }));
const consulta: any = new Proxy({}, {
  get: (_, k) => k === 'then' ? (ok: any) => Promise.resolve({ data: null }).then(ok) : () => consulta,
});
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt', t: (k: string) => k }) }));
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't', user: { email: 'a@b.c' } } }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/TurnstileWidget', () => ({ verificacaoPendente: () => null, TurnstileWidget: () => null }));
vi.mock('@mercadopago/sdk-react', () => ({ initMercadoPago: vi.fn(), CardPayment: () => null }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => consulta, getMyBilling: async () => m.cobrancas,
  signupWithEmail: m.signup, updateProfile: m.perfil,
}));

import CheckoutModal from '@/components/ui/CheckoutModal';
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmProvider';
import { BillingTab } from '@/app/(public)/painel/_components/BillingTab';
import { RegisterForm } from '@/app/(public)/login/components/RegisterForm';
import SucessoPage from '@/app/(public)/sucesso/page';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
const sub = (x: any) => ({ id: 's', plan: 'Produtor PRO', status: 'pending', billing_cycle: 'monthly', price: '79', created_at: '2026-12-26T10:00:00Z', ...x });

describe('compra', () => {
  const preencher = async (doc: string) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ gateway: 'pagarme', publicKey: 'pk', currency: 'BRL', unitPrice: 79, fullPrice: 79 }) })));
    const { container } = render(<CheckoutModal plan={{ id: 'p', name: 'Produtor PRO', price: 79 }} onClose={() => {}} />);
    await screen.findByLabelText('CPF/CNPJ');
    const v: Record<string, string> = { name: 'Teste', doc, phone: '31999998888', cep: '30130-000', street: 'Rua A', num: '10', neigh: 'Centro', city: 'Belo Horizonte', state: 'MG' };
    for (const [k, x] of Object.entries(v)) fireEvent.change(container.querySelector(`#checkout-${k}`)!, { target: { value: x } });
    fireEvent.submit(container.querySelector('#checkout-name')!.closest('form')!);
    return container;
  };
  it('CPF inválido não passa para o cartão', async () => {
    const c = await preencher('111.111.111-11');
    expect(await screen.findByText(/CPF ou CNPJ inválido/)).toBeInTheDocument();
    expect(c.querySelector('#pg-card-number')).toBeNull();
  });
  it('CPF válido passa', async () => {
    const c = await preencher('529.982.247-25');
    await waitFor(() => expect(c.querySelector('#pg-card-number')).not.toBeNull());
  });
});

describe('assinatura no painel', () => {
  const abrir = (s: any) => {
    m.cobrancas = [s];
    render(<ConfirmProvider><BillingTab user={{ id: Math.random().toString(), profile: { plan: 'free' } }} planMeta={{ label: 'Grátis', desc: '' }} /></ConfirmProvider>);
  };
  it.each([['pagarme', 'sub_1'], ['stripe', 'sub_1']])('%s já cobrou: não oferece pagar de novo', async (gateway, id) => {
    abrir(sub({ gateway, gateway_subscription_id: id }));
    expect(await screen.findByText(/Confirmando pagamento/)).toBeInTheDocument();
    expect(screen.queryByText('Continuar pagamento')).toBeNull();
  });
  it.each([['pagarme', null], ['stripe', 'cs_1'], ['mercadopago', 'x']])('%s sem cobrança feita: continua oferecendo', async (gateway, id) => {
    abrir(sub({ gateway, gateway_subscription_id: id }));
    expect(await screen.findByText('Continuar pagamento')).toBeInTheDocument();
  });
});

describe('/sucesso', () => {
  it.each([[[], 'Nenhum pagamento encontrado'], [[sub({})], 'Confirmando seu pagamento'], [[sub({}), sub({ status: 'active' })], 'Assinatura ativa!']])('mostra o estado real', async (lista, titulo) => {
    m.cobrancas = lista as any[];
    render(<SucessoPage />);
    expect(await screen.findByText(titulo as string)).toBeInTheDocument();
  });
});

describe('cadastro', () => {
  const cadastrar = async () => {
    m.signup.mockResolvedValue(undefined);
    const pronto = vi.fn();
    const { container } = render(<RegisterForm onSetAlert={() => {}} onSuccess={pronto} />);
    const v: Record<string, string> = { name: 'Jose Teste', display: 'Fazenda', doc: '52998224725', phone: '31999998888', cep: '30130-010', email: 'a@b.com', password: 'Senha123!', 'confirm-password': 'Senha123!' };
    for (const [k, x] of Object.entries(v)) fireEvent.input(container.querySelector(`#reg-${k}`)!, { target: { value: x } });
    fireEvent.click(container.querySelector('#reg-terms')!);
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(pronto).toHaveBeenCalled());
    return m.signup.mock.calls[0][0].perfil;
  };
  it('preenche cidade e estado pelo CEP', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ localidade: 'Belo Horizonte', uf: 'MG', logradouro: '', bairro: 'Centro' }) })));
    expect(await cadastrar()).toMatchObject({ city: 'Belo Horizonte', state: 'MG', neighborhood: 'Centro', zip_code: '30130-010' });
  });
  it('ViaCEP fora do ar não impede o cadastro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fora'); }));
    expect(await cadastrar()).not.toHaveProperty('city');
  });
});

describe('diálogo de confirmação', () => {
  const Botao = ({ fim }: { fim: (v: boolean) => void }) => { const { confirm } = useConfirm(); return <button onClick={async () => fim(await confirm('Mesmo?'))}>abrir</button>; };
  it('é anunciado como diálogo, foca Cancelar e fecha com Esc', async () => {
    const fim = vi.fn();
    render(<ConfirmProvider><Botao fim={fim} /></ConfirmProvider>);
    fireEvent.click(screen.getByText('abrir'));
    const d = await screen.findByRole('alertdialog');
    expect(d).toHaveAccessibleDescription('Mesmo?');
    expect(screen.getByText('Cancelar')).toHaveFocus();
    fireEvent.keyDown(d, { key: 'Escape' });
    await waitFor(() => expect(fim).toHaveBeenCalledWith(false));
  });
});
