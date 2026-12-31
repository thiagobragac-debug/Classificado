// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// 2026-12-25: quem paga do exterior era barrado por CPF/CNPJ, CEP e UF.
const sessao = { session: { access_token: 't', user: { email: 'a@b.c', user_metadata: { full_name: 'Juan' } } } };
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => sessao }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/idioma/lang-context', () => ({ useLang: () => ({ lang: 'pt' }) }));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: async () => ({}) }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: any) => <div>{children}</div>, PaymentElement: () => <div>formulario-stripe</div>, useStripe: () => ({}), useElements: () => ({}),
}));
vi.mock('@mercadopago/sdk-react', () => ({ initMercadoPago: vi.fn(), CardPayment: () => null }));

import CheckoutModal from './CheckoutModal';

const abrir = (init: any) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ gateway: 'stripe', publicKey: 'pk', clientSecret: 'cs', currency: 'USD', unitPrice: 15, fullPrice: 15, ...init }) })));
  render(<CheckoutModal plan={{ id: 'p', name: 'Produtor PRO', price: 79 }} onClose={() => {}} />);
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('dados de cobrança', () => {
  it('exterior: sem CPF/CEP/UF, mas com cupom, e segue direto para o cartão', async () => {
    abrir({ exigeDadosBrasil: false });
    const continuar = await screen.findByText('Continuar para Pagamento');
    expect(screen.queryByLabelText('CPF/CNPJ')).toBeNull();
    expect(screen.queryByLabelText('CEP')).toBeNull();
    expect(screen.queryByLabelText('Estado (ex.: MG)')).toBeNull();
    expect(screen.getByLabelText('Possui cupom de desconto?')).toBeInTheDocument();
    fireEvent.click(continuar);
    await waitFor(() => expect(screen.getByText('formulario-stripe')).toBeInTheDocument());
  });
  it.each([[true], [undefined]])('Brasil (%s): continua exigindo tudo', async (v) => {
    abrir({ exigeDadosBrasil: v });
    expect(await screen.findByLabelText('CPF/CNPJ')).toBeRequired();
    expect(screen.getByLabelText('CEP')).toBeRequired();
    expect(screen.getByLabelText('Estado (ex.: MG)')).toBeRequired();
  });
  // 2026-12-27: o aviso de campo vazio era o do navegador; agora é o do site.
  it('Brasil: campo vazio mostra o aviso do site e não segue para o cartão', async () => {
    abrir({ exigeDadosBrasil: true });
    const doc = await screen.findByLabelText('CPF/CNPJ');
    fireEvent.submit(doc.closest('form')!);
    expect(await screen.findByText(/Preencha todos os campos.*Falta:.*CPF\/CNPJ, Celular, CEP.*Estado\./)).toBeInTheDocument();
    expect(screen.queryByText('formulario-stripe')).toBeNull();
  });
});

describe('troca nativa de plano', () => {
  it('permite usar outro cartão e voltar para a confirmação', async () => {
    abrir({ isNativePlanSwitch: true });
    fireEvent.click(await screen.findByText('Usar outro cartão'));
    expect(await screen.findByText('Trocar cartão')).toBeInTheDocument();
    expect(await screen.findByText('formulario-stripe')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(await screen.findByText('Confirmar Troca')).toBeInTheDocument();
  });
});
