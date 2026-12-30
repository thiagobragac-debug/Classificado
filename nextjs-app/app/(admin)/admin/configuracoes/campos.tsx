'use client'

import React, { useState } from 'react'

/* ─── Mapeamento correto de chaves (UI → banco) ─────────────────── */
// Chaves existentes no banco: stripe_pub_key, stripe_secret_key, stripe_webhook_secret,
// mp_access_token, mp_public_key, pagarme_api_key, pagarme_pub_key, payment_gateway,
// tc_logo_url

export type Settings = Record<string, string>

export const TABS = [
  { id: 'brand',    icon: '🎨', label: 'Aparência da Marca' },
  { id: 'features', icon: '⚙️', label: 'Recursos Extras' },
  { id: 'gateways', icon: '💳', label: 'Gateways de Pagamento' },
  { id: 'email',    icon: '✉️', label: 'E-mail' },
  { id: 'adsense',  icon: '📢', label: 'Publicidade (AdSense)' },
  { id: 'storage',  icon: '🗄️', label: 'Armazenamento' },
]

/* ─── Sub-componentes ───────────────────────────────────────────── */

export function FieldGroup({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="cfg-field">
      <label className="cfg-label">{label}</label>
      {hint && <p className="cfg-hint">{hint}</p>}
      {children}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  description?: string
}) {
  return (
    <div className="cfg-toggle-row">
      <div className="cfg-toggle-info">
        <span className="cfg-toggle-label">{label}</span>
        {description && <span className="cfg-toggle-desc">{description}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`cfg-toggle ${checked ? 'cfg-toggle--on' : ''}`}
      >
        <span className="cfg-toggle-thumb" />
      </button>
    </div>
  )
}

export function PasswordField({
  label,
  hint,
  value,
  onChange,
  placeholder,
  jaConfigurado,
}: {
  label: string
  hint?: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  // Segredo já gravado no banco. O valor não é enviado ao navegador, então o
  // campo aparece vazio — sem este aviso pareceria configuração perdida.
  jaConfigurado?: boolean
}) {
  const [show, setShow] = useState(false)
  const dica = jaConfigurado
    ? `${hint ? hint + ' ' : ''}Já configurado — deixe em branco para manter, ou digite um valor novo para substituir.`
    : hint
  return (
    <FieldGroup label={label} hint={dica}>
      <div className="cfg-password-wrap">
        <input
          type={show ? 'text' : 'password'}
          className="adm-input cfg-password-input"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={jaConfigurado ? '•••••••• (mantém o valor atual)' : placeholder || '••••••••••••••••••••••'}
          autoComplete="off"
        />
        <button
          type="button"
          className="cfg-password-toggle"
          onClick={() => setShow(s => !s)}
          title={show ? 'Ocultar' : 'Mostrar'}
        >
          {show ? (
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
          ) : (
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          )}
        </button>
      </div>
    </FieldGroup>
  )
}
