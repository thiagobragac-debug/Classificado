'use client'

import React, { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useConfirm } from '@/components/ui/ConfirmProvider'
import { passoNoHistorico, segurarVoltar } from '@/lib/telas/segurar-saida'
import { showToast } from '@/lib/toast'
import { ESTILOS } from './estilos'
import AbaMarca from './abas/AbaMarca'
import AbaRecursos from './abas/AbaRecursos'
import AbaPagamentos from './abas/AbaPagamentos'
import AbaEmail from './abas/AbaEmail'
import AbaAnuncios from './abas/AbaAnuncios'
import AbaArmazenamento from './abas/AbaArmazenamento'
import { type Settings, TABS } from '@/app/(admin)/admin/configuracoes/campos'

/* ─── Componente principal ──────────────────────────────────────── */

export default function AdminConfiguracoes() {
  const [activeTab, setActiveTab] = useState('brand')
  const [settings, setSettings] = useState<Settings>({})
  // BUG CORRIGIDO (achado de usabilidade): formulário longo (várias abas,
  // incluindo segredos de gateway de pagamento) sem nenhum aviso de
  // alterações pendentes — fechar a aba ou trocar de página perdia tudo em
  // silêncio. `initialSettings` guarda o snapshot carregado do servidor
  // para comparação; mesmo padrão de proteção contra fechamento acidental
  // já usado no wizard de anúncio (AnunciarWizard.tsx).
  const [initialSettings, setInitialSettings] = useState<Settings>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [logoPreviewError, setLogoPreviewError] = useState(false)
  const [chavesSecretas, setChavesSecretas] = useState<Set<string>>(new Set())
  const [secretasPreenchidas, setSecretasPreenchidas] = useState<Set<string>>(new Set())
  const [testandoEmail, setTestandoEmail] = useState(false)

  const isDirty = JSON.stringify(settings) !== JSON.stringify(initialSettings)

  useEffect(() => { loadSettings() }, [])

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault()
        e.returnValue = '' // Required for legacy browsers
        return ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])

  // O aviso do navegador só vale ao fechar a aba: trocar de tela pelo menu ou voltar também perdia tudo.
  const { confirm } = useConfirm()
  const router = useRouter()
  const sairRef = useRef<() => Promise<boolean>>(async () => true)
  useEffect(() => { sairRef.current = () => confirm('As mudanças feitas aqui não foram salvas.', 'Sair sem salvar?') })
  useEffect(() => {
    if (!isDirty) return
    const pagina = window.location.pathname
    let desfazendo = false, saindo = false
    const aoClicar = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === pagina) return
      e.preventDefault()
      e.stopPropagation()
      void sairRef.current().then(sair => { if (sair) { saindo = true; router.push(url.pathname + url.search) } })
    }
    document.addEventListener('click', aoClicar, true)
    const soltar = segurarVoltar(e => {
      if (saindo) return
      if (desfazendo) { desfazendo = false; e.stopImmediatePropagation(); return }
      if (window.location.pathname === pagina) return
      e.stopImmediatePropagation()
      desfazendo = true
      const passo = passoNoHistorico()
      window.history.go(-passo)
      void sairRef.current().then(sair => { if (sair) { saindo = true; window.history.go(passo) } })
    })
    return () => { document.removeEventListener('click', aoClicar, true); soltar() }
  }, [isDirty, router])

  // Leitura e escrita passam por /api/admin/settings. Antes o painel falava
  // direto com o PostgREST usando a anon key, e como o admin autenticado
  // enxerga as chaves secretas, stripe_secret_key, mp_access_token e
  // pagarme_api_key vinham parar no navegador a cada abertura da tela.
  // A rota devolve os segredos em branco e informa apenas quais estão
  // preenchidos; campo em branco no salvamento significa "não mexi".
  async function loadSettings() {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/settings')
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || 'Falha ao carregar')
      setSettings(payload.settings)
      setInitialSettings(payload.settings)
      setChavesSecretas(new Set<string>(payload.chavesSecretas))
      setSecretasPreenchidas(new Set<string>(payload.secretasPreenchidas))
    } catch (err) {
      showToast('Erro ao carregar configurações: ' + (err as Error).message, 'error')
    }
    setLoading(false)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      // Só o que mudou: chave sem campo na tela não é regravada.
      const alteradas = Object.fromEntries(Object.entries(settings).filter(([k, v]) => v !== initialSettings[k]))
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: alteradas }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || 'Falha ao salvar')
      // O Header do site só re-sincroniza as configurações a cada 5 min por
      // aba; depois de salvar, força a próxima visita a buscar de novo.
      try { sessionStorage.removeItem('tc_settings_sync_em') } catch { /* indisponível */ }
      showToast('Configurações salvas com sucesso!', 'success')
      // Recarrega para refletir quais segredos passaram a estar preenchidos.
      await loadSettings()
    } catch (err) {
      showToast('Erro ao salvar: ' + (err as Error).message, 'error')
    }
    setSaving(false)
  }

  // Testa a config JÁ SALVA (não o que está no formulário e ainda não foi
  // salvo) — evita reenviar um segredo pro navegador só pra popular um
  // teste; se o admin mudou algo, precisa salvar antes de testar.
  const handleTestEmail = async () => {
    setTestandoEmail(true)
    try {
      const res = await fetch('/api/admin/settings/test-email', { method: 'POST' })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error || 'Falha ao enviar e-mail de teste')
      showToast('E-mail de teste enviado! Confira sua caixa de entrada.', 'success')
    } catch (err) {
      showToast('Erro: ' + (err as Error).message, 'error')
    }
    setTestandoEmail(false)
  }

  const set = useCallback((key: string, value: string) => {
    setSettings(prev => ({ ...prev, [key]: value }))
  }, [])

  const setBool = useCallback((key: string, value: boolean) => {
    setSettings(prev => ({ ...prev, [key]: value ? '1' : '0' }))
  }, [])

  const getBool = (key: string) => settings[key] === '1' || settings[key] === 'true'
  const get = (key: string, fallback = '') => settings[key] ?? fallback

  // Segredo nunca chega ao cliente: o servidor informa apenas se está gravado.
  // Para os demais campos, basta o valor em si.
  const estaPreenchido = (key: string) =>
    chavesSecretas.has(key) ? secretasPreenchidas.has(key) : !!get(key)

  const logoUrl = get('tc_logo_url')
  const primaryColor = get('primary_color', '#16A34A')

  return (
    <>
      <style>{ESTILOS}</style>

      <div className="adm-page-header">
        <h1 className="adm-page-title">Configurações Premium</h1>
        <p className="adm-page-sub">Gestão centralizada de aparência e comportamento do portal.</p>
      </div>

      <div className="adm-card" style={{ padding: '2rem' }}>
        <div className="cfg-layout">

          {/* ── Tabs laterais ── */}
          <nav className="cfg-tabs">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                className={`cfg-tab ${activeTab === tab.id ? 'cfg-tab--active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="cfg-tab-icon">{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </nav>

          {/* ── Painel do formulário ── */}
          {loading ? (
            <div className="cfg-skeleton">
              <div className="cfg-skel-line cfg-skel-line--short" />
              <div className="cfg-skel-line" />
              <div className="cfg-skel-line" />
              <div className="cfg-skel-line" style={{ height: 80 }} />
            </div>
          ) : (
            <form onSubmit={handleSave} className="cfg-panel">

              {/* ══ ABA: APARÊNCIA DA MARCA ══════════════════════════════ */}
              {activeTab === 'brand' && <AbaMarca logoUrl={logoUrl} logoPreviewError={logoPreviewError} setLogoPreviewError={setLogoPreviewError} primaryColor={primaryColor} get={get} set={set} />}

              {/* ══ ABA: RECURSOS EXTRAS ═════════════════════════════════ */}
              {activeTab === 'features' && <AbaRecursos getBool={getBool} setBool={setBool} />}

              {/* ══ ABA: GATEWAYS DE PAGAMENTO ═══════════════════════════ */}
              {activeTab === 'gateways' && <AbaPagamentos get={get} set={set} estaPreenchido={estaPreenchido} />}

              {/* ══ ABA: E-MAIL ══════════════════════════════════════════ */}
              {activeTab === 'email' && <AbaEmail get={get} set={set} getBool={getBool} setBool={setBool} estaPreenchido={estaPreenchido} isDirty={isDirty} testandoEmail={testandoEmail} handleTestEmail={handleTestEmail} />}

              {/* ══ ABA: PUBLICIDADE (ADSENSE) ═══════════════════════════ */}
              {activeTab === 'adsense' && <AbaAnuncios get={get} set={set} />}

              {/* ══ ABA: ARMAZENAMENTO ═══════════════════════════════════ */}
              {activeTab === 'storage' && <AbaArmazenamento get={get} set={set} />}

              {/* ── Botão Salvar ── */}
              <div className="cfg-save-bar">
                <button
                  type="submit"
                  className="adm-btn adm-btn--primary"
                  disabled={saving}
                  style={{ minWidth: 160 }}
                >
                  {saving ? (
                    <>
                      <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" style={{ animation: 'spin 1s linear infinite' }}>
                        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
                      </svg>
                      Salvando...
                    </>
                  ) : (
                    <>
                      <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                        <polyline points="17 21 17 13 7 13 7 21"/>
                        <polyline points="7 3 7 8 15 8"/>
                      </svg>
                      Salvar Alterações
                    </>
                  )}
                </button>
                {isDirty ? (
                  <span style={{ fontSize: '.8rem', fontWeight: 700, color: 'var(--adm-amber)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    Alterações não salvas
                  </span>
                ) : (
                  <span style={{ fontSize: '.8rem', color: 'var(--adm-text-light)' }}>
                    Alterações aplicadas imediatamente após salvar.
                  </span>
                )}
              </div>

            </form>
          )}

        </div>
      </div>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </>
  )
}
