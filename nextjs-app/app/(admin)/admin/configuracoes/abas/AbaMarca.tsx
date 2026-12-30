'use client'

import { documentoValido } from '@/lib/contas/documento'
import { FieldGroup } from '../campos'

export default function AbaMarca({ logoUrl, logoPreviewError, setLogoPreviewError, primaryColor, get, set }: {
  logoUrl: string
  logoPreviewError: boolean
  setLogoPreviewError: (v: boolean) => void
  primaryColor: string
  get: (key: string, fallback?: string) => string
  set: (key: string, value: string) => void
}) {
  return (
    <div className="cfg-fields">
      <p className="cfg-section-title">🎨 Identidade Visual</p>

      {/* Logo */}
      <FieldGroup
        label="URL do Logotipo"
        hint="Cole a URL pública da imagem do logo (PNG, SVG ou base64)."
      >
        <div className="cfg-logo-row">
          <div className="cfg-logo-preview">
            {logoUrl && !logoPreviewError ? (
              <img
                src={logoUrl}
                alt="Logo preview"
                onError={() => setLogoPreviewError(true)}
              />
            ) : (
              <span>Prévia</span>
            )}
          </div>
          <input
            type="text"
            className="adm-input"
            style={{ flex: 1 }}
            value={logoUrl}
            onChange={e => {
              setLogoPreviewError(false)
              set('tc_logo_url', e.target.value)
            }}
            aria-label="Endereço da imagem" placeholder="https://... ou data:image/..."
          />
        </div>
      </FieldGroup>

      {/* Cor primária */}
      <FieldGroup
        label="Cor Primária"
        hint="Cor principal usada em botões, destaques e ícones ativos."
      >
        <div className="cfg-color-row">
          <input
            type="color"
            aria-label="Cor primária"
            className="cfg-color-picker"
            value={primaryColor}
            onChange={e => set('primary_color', e.target.value)}
            title="Selecionar cor"
          />
          <input
            type="text"
            className="adm-input cfg-color-hex"
            value={primaryColor}
            onChange={e => {
              const v = e.target.value
              if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) set('primary_color', v)
            }}
            maxLength={7}
            aria-label="Cor em hexadecimal" placeholder="#16A34A"
          />
          <div
            className="cfg-color-preview"
            style={{ backgroundColor: primaryColor }}
            title="Pré-visualização"
          />
        </div>
      </FieldGroup>

      {/* GAP CORRIGIDO (achado ao vivo pelo usuário): os 3 ícones
          sociais no rodapé (Footer.tsx) foram removidos antes por
          apontarem pra href="#" — reintroduzidos aqui, condicionados
          a existir uma URL real configurada (ícone só aparece
          quando preenchido, nunca mais um link morto). Chaves
          simples em platform_settings (URL pública, não é
          segredo) — sincronizam pro rodapé via o mesmo mecanismo
          de localStorage que Header.tsx já usa pra tc_logo_url. */}
      <p className="cfg-section-title" style={{ marginTop: '2rem' }}>Dados da empresa</p>
      <p className="cfg-hint" style={{ marginTop: '-0.5rem', marginBottom: '1rem' }}>
        Aparecem no rodapé do site, nos Termos, na Privacidade e no Contato. Só entram no ar com razão social e CNPJ válido.
      </p>
      {([
        ['empresa_razao_social', 'Razão social', 'Nome da empresa como está no CNPJ'],
        ['empresa_cnpj', 'CNPJ', '00.000.000/0000-00'],
        ['empresa_endereco', 'Endereço completo', 'Rua, número, bairro, cidade, estado e CEP'],
        ['empresa_email', 'E-mail de atendimento', 'contato@seusite.com.br'],
        ['empresa_telefone', 'Telefone (opcional)', '(00) 0000-0000'],
      ] as const).map(([chave, rotulo, exemplo]) => (
        <FieldGroup key={chave} label={rotulo}
          hint={chave === 'empresa_cnpj' && get(chave) && (get(chave).replace(/\D/g, '').length !== 14 || !documentoValido(get(chave))) ? 'CNPJ inválido: os dados não aparecem no site até ele ser corrigido.' : undefined}>
          <input type="text" className="adm-input" maxLength={200} aria-label={rotulo} placeholder={exemplo}
            value={get(chave)} onChange={e => set(chave, e.target.value)} />
        </FieldGroup>
      ))}

      <p className="cfg-section-title" style={{ marginTop: '2rem' }}>📱 Redes Sociais</p>
      <p className="cfg-hint" style={{ marginTop: '-0.5rem', marginBottom: '1rem' }}>
        O ícone só aparece no rodapé do site quando o campo está preenchido.
      </p>

      <FieldGroup label="Instagram">
        <input
          type="url"
          className="adm-input"
          value={get('social_instagram')}
          onChange={e => set('social_instagram', e.target.value)}
          aria-label="Instagram" placeholder="https://instagram.com/seuusuario"
        />
      </FieldGroup>

      <FieldGroup label="Facebook">
        <input
          type="url"
          className="adm-input"
          value={get('social_facebook')}
          onChange={e => set('social_facebook', e.target.value)}
          aria-label="Facebook" placeholder="https://facebook.com/suapagina"
        />
      </FieldGroup>

      <FieldGroup label="WhatsApp" hint="Link direto, ex: https://wa.me/5511999999999">
        <input
          type="url"
          className="adm-input"
          value={get('social_whatsapp')}
          onChange={e => set('social_whatsapp', e.target.value)}
          aria-label="WhatsApp" placeholder="https://wa.me/5511999999999"
        />
      </FieldGroup>
    </div>
  )
}
