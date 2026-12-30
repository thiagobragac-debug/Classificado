'use client'

import { FieldGroup, PasswordField } from '../campos'

export default function AbaPagamentos({ get, set, estaPreenchido }: {
  get: (key: string, fallback?: string) => string
  set: (key: string, value: string) => void
  estaPreenchido: (key: string) => boolean
}) {
  return (
    <div className="cfg-fields">
      <p className="cfg-section-title">🌍 Roteamento de Gateway</p>

      <FieldGroup
        label="Gateway Padrão Nacional"
        hint="Usado para assinantes com endereço no Brasil"
      >
        <select
          className="adm-select"
          value={get('gateway_nacional_padrao', 'stripe')}
          onChange={e => set('gateway_nacional_padrao', e.target.value)}
        >
          <option value="stripe">Stripe</option>
          <option value="mercadopago">Mercado Pago</option>
          <option value="pagarme">Pagar.me</option>
          <option value="asaas">Asaas</option>
        </select>
      </FieldGroup>

      <FieldGroup
        label="Gateway Padrão Internacional"
        hint="Usado para assinantes fora do Brasil. Pagar.me e Asaas não suportam internacional."
      >
        <select
          className="adm-select"
          value={get('gateway_internacional_padrao', 'stripe')}
          onChange={e => set('gateway_internacional_padrao', e.target.value)}
        >
          <option value="stripe">Stripe</option>
          <option value="mercadopago">Mercado Pago</option>
        </select>
      </FieldGroup>

      {[get('gateway_nacional_padrao', 'stripe'), get('gateway_internacional_padrao', 'stripe')].includes('mercadopago') && (
        <div className="cfg-gw-info-box" role="alert">
          <strong>Atenção:</strong> o cartão do Mercado Pago só funciona com a variável CSP_MERCADOPAGO_BRICK=true definida no servidor.
        </div>
      )}

      <div className="cfg-gw-info-box">
        <strong>🌐 Regra de seleção automática:</strong>
        Brasil → Gateway Nacional Padrão | Internacional → Gateway Internacional Padrão
      </div>

      <p className="cfg-section-title" style={{ marginTop: '20px' }}>💳 Credenciais dos Gateways</p>

      {/* Stripe */}
      <div className="cfg-gateway-block">
        <div className="cfg-gateway-header">
          <span>Stripe</span>
          <span className="cfg-gateway-badge cfg-gateway-badge--stripe">stripe</span>
          <div style={{ flex: 1 }} />
          {estaPreenchido('stripe_secret_key') ? (
            <span className="cfg-gateway-status cfg-gateway-status--ok">🟢 Configurado</span>
          ) : (
            <span className="cfg-gateway-status cfg-gateway-status--missing">🔴 Não configurado</span>
          )}
        </div>

        <PasswordField
          label="Publishable Key (pk_...)"
          value={get('stripe_pub_key')}
          onChange={v => set('stripe_pub_key', v)}
          placeholder="pk_test_..."
        />
        <PasswordField
          label="Secret Key (sk_...)"
          hint="Nunca compartilhe — usada somente no servidor."
          value={get('stripe_secret_key')}
          onChange={v => set('stripe_secret_key', v)}
          jaConfigurado={estaPreenchido('stripe_secret_key')}
          placeholder="sk_test_..."
        />
        <PasswordField
          label="Webhook Secret (whsec_...)"
          hint="Gerado no painel do Stripe em Webhooks."
          value={get('stripe_webhook_secret')}
          onChange={v => set('stripe_webhook_secret', v)}
          jaConfigurado={estaPreenchido('stripe_webhook_secret')}
          placeholder="whsec_..."
        />
      </div>

      {/* Mercado Pago */}
      <div className="cfg-gateway-block">
        <div className="cfg-gateway-header">
          <span>Mercado Pago</span>
          <span className="cfg-gateway-badge cfg-gateway-badge--mp">mercadopago</span>
          <div style={{ flex: 1 }} />
          {estaPreenchido('mp_access_token') ? (
            <span className="cfg-gateway-status cfg-gateway-status--ok">🟢 Configurado</span>
          ) : (
            <span className="cfg-gateway-status cfg-gateway-status--missing">🔴 Não configurado</span>
          )}
        </div>

        <PasswordField
          label="Public Key"
          value={get('mp_public_key')}
          onChange={v => set('mp_public_key', v)}
          placeholder="TEST-xxxxxxxx-..."
        />
        <PasswordField
          label="Access Token"
          hint="Chave privada — nunca exponha no front-end."
          value={get('mp_access_token')}
          onChange={v => set('mp_access_token', v)}
          jaConfigurado={estaPreenchido('mp_access_token')}
          placeholder="TEST-xxxxxx..."
        />
        <PasswordField
          label="Webhook Secret"
          hint="Mercado Pago Dashboard → Suas Integrações → Configuração de Notificações → Chave secreta"
          value={get('mp_webhook_secret')}
          onChange={v => set('mp_webhook_secret', v)}
          jaConfigurado={estaPreenchido('mp_webhook_secret')}
          placeholder=""
        />
      </div>

      {/* Pagar.me */}
      <div className="cfg-gateway-block">
        <div className="cfg-gateway-header">
          <span>Pagar.me</span>
          <span className="cfg-gateway-badge cfg-gateway-badge--pagarme">pagar.me</span>
          <div style={{ flex: 1 }} />
          {estaPreenchido('pagarme_api_key') ? (
            <span className="cfg-gateway-status cfg-gateway-status--ok">🟢 Configurado</span>
          ) : (
            <span className="cfg-gateway-status cfg-gateway-status--missing">🔴 Não configurado</span>
          )}
        </div>

        <PasswordField
          label="API Key (sk_...)"
          value={get('pagarme_api_key')}
          onChange={v => set('pagarme_api_key', v)}
          jaConfigurado={estaPreenchido('pagarme_api_key')}
          placeholder="sk_test_..."
        />
        <PasswordField
          label="Public Key (pk_...)"
          value={get('pagarme_pub_key')}
          onChange={v => set('pagarme_pub_key', v)}
          placeholder="pk_test_..."
        />
        <PasswordField
          label="Webhook Usuário:Senha"
          hint="Painel Pagar.me → Configurações → Webhooks → 'Habilitar autenticação' — cole aqui como usuario:senha (confirmado ao vivo, 2026-09-02: é Basic Auth simples, não HMAC)"
          value={get('pagarme_webhook_secret')}
          onChange={v => set('pagarme_webhook_secret', v)}
          jaConfigurado={estaPreenchido('pagarme_webhook_secret')}
          placeholder="usuario:senha"
        />
      </div>

      {/* Asaas */}
      <div className="cfg-gateway-block">
        <div className="cfg-gateway-header">
          <span>Asaas</span>
          <span className="cfg-gateway-badge" style={{ background: '#0047FF22', color: '#0047FF' }}>asaas</span>
          <div style={{ flex: 1 }} />
          {estaPreenchido('asaas_api_key') ? (
            <span className="cfg-gateway-status cfg-gateway-status--ok">🟢 Configurado</span>
          ) : (
            <span className="cfg-gateway-status cfg-gateway-status--missing">🔴 Não configurado</span>
          )}
        </div>

        <FieldGroup label="Ambiente" hint="Use sandbox para testes, production para cobranças reais">
          <select
            className="adm-select"
            value={get('asaas_environment', 'sandbox')}
            onChange={e => set('asaas_environment', e.target.value)}
          >
            <option value="sandbox">Sandbox (Teste)</option>
            <option value="production">Production (Real)</option>
          </select>
        </FieldGroup>
        <PasswordField
          label="API Key"
          hint="Dashboard Asaas → Minha Conta → Chaves de API"
          value={get('asaas_api_key')}
          onChange={v => set('asaas_api_key', v)}
          jaConfigurado={estaPreenchido('asaas_api_key')}
          placeholder=""
        />
        <PasswordField
          label="Webhook Token"
          hint="Token estático para validar notificações recebidas do Asaas"
          value={get('asaas_webhook_token')}
          onChange={v => set('asaas_webhook_token', v)}
          jaConfigurado={estaPreenchido('asaas_webhook_token')}
          placeholder=""
        />
      </div>
    </div>
  )
}
