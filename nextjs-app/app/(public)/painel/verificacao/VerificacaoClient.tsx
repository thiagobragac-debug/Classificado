'use client'

import React, { useState, useEffect } from 'react'
import { getSupabase } from '@/lib/supabase'
import { documentoValido } from '@/lib/contas/documento'
import { useRouter } from 'next/navigation'
import { imagemAbre } from '@/lib/anuncios/imagem-abre'
import { showToast } from '@/lib/toast'
import { useLang } from '@/lib/idioma/lang-context'

const TRANSLATIONS = {
  pt: {
    title: 'Verificação de Identidade',
    subtitle: 'Obtenha o selo de verificado e mostre aos compradores que sua identidade foi conferida.',
    loadingData: 'Carregando dados de identidade...',
    verifiedTitle: 'Sua identidade está verificada!',
    verifiedDesc: 'O selo verde já está ativo no seu perfil e anúncios.',
    govbrSoon: '(em breve)',
    govbrDesc: 'A verificação automática por conta Ouro ou Prata do Gov.br ainda está em desenvolvimento. Por enquanto, use o envio de documentos.',
    manualTitle: 'Envio Manual de Documentos',
    manualDesc: 'Não quer usar o Gov.br? Envie fotos da sua CNH ou RG e uma Selfie. A análise demora até 2 dias úteis.',
    collapse: 'Recolher', attach: 'Anexar Documentos',
    pendingReview: '⚠️ Seus documentos estão em análise pela nossa equipe.',
    rejected: '❌ Sua última verificação foi recusada. Verifique a legibilidade dos arquivos e tente novamente.',
    docLabel: 'CPF ou CNPJ',
    docPh: '000.000.000-00 ou 00.000.000/0001-00',
    typeDetected: 'Tipo detectado: ',
    pessoaFisica: '👤 Pessoa Física (CPF)', pessoaJuridica: '🏢 Pessoa Jurídica (CNPJ)',
    docFront: 'Documento (Frente)', docBack: 'Documento (Verso)',
    selfieLabel: 'Selfie (Você segurando o documento)',
    sending: 'Enviando arquivos de forma segura...', submit: 'Enviar para Análise Manual',
    fillDocument: 'Informe um CPF ou CNPJ válido.',
    fillDocumentOther: 'Informe o número do seu documento.',
    docLabelOther: 'Documento (CUIT, RUC, RUT ou CI)', docPhOther: 'Número do documento',
    attach3Files: 'Por favor, anexe os 3 arquivos.',
    sendSuccess: 'Documentos enviados com sucesso! Aguarde a análise.',
    sendError: 'Erro ao enviar os documentos. Tente novamente em instantes.',
    notAuthenticated: 'Não autenticado',
    fileTypeError: 'Envie um arquivo de imagem (JPEG, PNG ou WebP).',
    fileSizeError: 'Cada arquivo deve ter no máximo 10 MB.',
    loadError: 'Não foi possível carregar seus dados de verificação. Verifique sua conexão e tente novamente.',
    retry: 'Tentar novamente',
  },
  es: {
    title: 'Verificación de Identidad',
    subtitle: 'Obtén el sello de verificado y muestra a los compradores que tu identidad fue comprobada.',
    loadingData: 'Cargando datos de identidad...',
    verifiedTitle: '¡Tu identidad está verificada!',
    verifiedDesc: 'El sello verde ya está activo en tu perfil y anuncios.',
    govbrSoon: '(próximamente)',
    govbrDesc: 'La verificación automática por cuenta Oro o Plata de Gov.br todavía está en desarrollo. Por ahora, usa el envío de documentos.',
    manualTitle: 'Envío Manual de Documentos',
    manualDesc: '¿No quieres usar Gov.br? Envía fotos de tu documento de identidad y una selfie. El análisis demora hasta 2 días hábiles.',
    collapse: 'Contraer', attach: 'Adjuntar Documentos',
    pendingReview: '⚠️ Tus documentos están en análisis por nuestro equipo.',
    rejected: '❌ Tu última verificación fue rechazada. Verifica la legibilidad de los archivos e intenta de nuevo.',
    docLabel: 'Documento de Identidad',
    docPh: 'Número de documento',
    typeDetected: 'Tipo detectado: ',
    pessoaFisica: '👤 Persona Física', pessoaJuridica: '🏢 Persona Jurídica',
    docFront: 'Documento (Frente)', docBack: 'Documento (Dorso)',
    selfieLabel: 'Selfie (Sosteniendo el documento)',
    sending: 'Enviando archivos de forma segura...', submit: 'Enviar para Análisis Manual',
    fillDocument: 'Indica un CPF o CNPJ válido.',
    fillDocumentOther: 'Indica el número de tu documento.',
    docLabelOther: 'Documento (CUIT, RUC, RUT o CI)', docPhOther: 'Número de documento',
    attach3Files: 'Por favor, adjunta los 3 archivos.',
    sendSuccess: '¡Documentos enviados con éxito! Espera el análisis.',
    sendError: 'Error al enviar los documentos. Intenta de nuevo en unos instantes.',
    notAuthenticated: 'No autenticado',
    fileTypeError: 'Envía un archivo de imagen (JPEG, PNG o WebP).',
    fileSizeError: 'Cada archivo debe tener un máximo de 10 MB.',
    loadError: 'No pudimos cargar tus datos de verificación. Verifica tu conexión e intenta de nuevo.',
    retry: 'Intentar de nuevo',
  },
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export default function VerificacaoClient() {
  const { lang } = useLang()
  const t = TRANSLATIONS[lang as keyof typeof TRANSLATIONS] || TRANSLATIONS.pt
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<{ verified?: boolean | null; country?: string | null } | null>(null)
  const [loadError, setLoadError] = useState(false)

  // States para o fluxo manual
  const [showManual, setShowManual] = useState(false)
  const [uploading, setUploading] = useState(false)
  // Arquivo recusado ou escolha cancelada: some também o anterior, que seria enviado sem aparecer.
  const escolher = async (campo: HTMLInputElement, guardar: (f: File | null) => void) => {
    const f = campo.files?.[0]
    const serve = !!f && validateFile(f)
    if (!serve) campo.value = ''
    guardar(serve ? f : null)
    // Um arquivo que não abre chegaria ao administrador como imagem quebrada.
    if (serve && !(await imagemAbre(f)) && campo.files?.[0] === f) {
      campo.value = ''
      guardar(null)
      showToast(t.fileTypeError, 'error')
    }
  }
  const [docFront, setDocFront] = useState<File | null>(null)
  const [docBack, setDocBack] = useState<File | null>(null)
  const [selfie, setSelfie] = useState<File | null>(null)
  const [cpfCnpj, setCpfCnpj] = useState('')

  const noBrasil = !user?.country || user.country === 'BR' || user.country === 'Brasil'

  // Detecta tipo pelo número de dígitos do CPF/CNPJ
  const docType = cpfCnpj.replace(/\D/g, '').length <= 11 ? 'pessoa_fisica' : 'pessoa_juridica'
  
  const [requestStatus, setRequestStatus] = useState<string | null>(null)
  // Motivo escrito pelo admin ao recusar — era gravado e nunca mostrado.
  const [rejectReason, setRejectReason] = useState<string | null>(null)
  
  const router = useRouter()

  useEffect(() => {
    checkUser()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- de propósito: não repetir quando só a função ou o texto muda
  }, [])

  // BUG CORRIGIDO (achado de teste E2E ao vivo, 2026-09-01): nenhuma chamada
  // aqui tinha tratamento de erro — se getSession()/select() falhasse (rede
  // instável, Supabase fora do ar), a promise rejeitava sem catch e o
  // componente ficava preso em "Carregando dados de identidade..." pra
  // sempre, sem nenhum aviso pro usuário. Mesmo padrão de try/catch com
  // estado de erro dedicado já usado em admin/verificacoes/page.tsx
  // (loadRequests) pro mesmo tipo de falha.
  async function checkUser() {
    setLoading(true)
    setLoadError(false)
    try {
      const supabase = getSupabase()
      const { data: { session } } = await supabase.auth.getSession()

      if (!session) {
        router.push('/login?next=/painel/verificacao')
        return
      }

      // Busca profile e verifica o status
      // select('*') quebrava aqui: is_admin/is_blocked deixaram de ter grant
      // público (achado de segurança 2026-08-24) e um select com * exige
      // acesso a toda coluna, mesmo que o valor nunca seja usado no render.
      const [{ data: profile, error: profileError }, { data: kycStatus, error: kycError }] = await Promise.all([
        supabase.from('profiles').select('id, name, verified, country').eq('id', session.user.id).single(),
        supabase.rpc('meu_kyc_status'),
      ])
      // supabase-js devolve { error } em vez de lançar: sem checar, uma falha
      // de leitura virava 'nunca enviou nada' e a pessoa mandava os documentos
      // de novo. Agora cai na tela de erro de carregamento (catch abaixo).
      if (profileError || kycError) throw profileError || kycError
      setUser({ ...profile, kyc_status: kycStatus })

      // Verifica se já tem request pendente
      const { data: req, error: reqError } = await supabase.from('verification_requests')
        .select('status, reason')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(1)

      if (reqError) throw reqError
      if (req && req.length > 0) {
        setRequestStatus(req[0].status)
        setRejectReason(typeof req[0].reason === 'string' && req[0].reason.trim() ? req[0].reason.trim() : null)
      }

      setLoading(false)
    } catch (err) {
      console.error('Erro ao carregar dados de verificação:', err)
      setLoadError(true)
      setLoading(false)
    }
  }

  // A integração com o Gov.br não existe. O que havia aqui era um setTimeout
  // seguido de `update profiles set verified = true` no próprio usuário — ou
  // seja, qualquer pessoa logada clicava no botão e saía com o selo, que é o
  // sinal de confiança que os compradores usam para decidir com quem negociar.
  //
  // Enquanto o OAuth do Gov.br não for realmente implementado, a tela só avisa que virá, e aponta
  // para o fluxo que existe de verdade: o envio manual de documentos, revisado
  // por um humano no painel administrativo.

  // BUG CORRIGIDO (varredura cruzada de cenários): os 3 <input type="file">
  // abaixo não tinham nenhuma validação de tipo/tamanho antes de aceitar o
  // arquivo — um PDF ou uma foto de 40MB só falhava lá na frente, no
  // upload pro Supabase Storage, com um erro cru em inglês concatenado
  // dentro do toast já traduzido (`t.sendError + err.message`).
  const validateFile = (file: File): boolean => {
    if (!file.type.startsWith('image/')) {
      showToast(t.fileTypeError, 'error')
      return false
    }
    if (file.size > MAX_FILE_BYTES) {
      showToast(t.fileSizeError, 'error')
      return false
    }
    return true
  }

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Fora do Brasil o documento é CUIT, RUC, RUT ou CI, com outros tamanhos.
    const documento = noBrasil ? cpfCnpj.replace(/\D/g, '') : cpfCnpj.trim().replace(/[^A-Za-z0-9-]/g, '')
    if (noBrasil ? !documentoValido(documento) : documento.length < 5 || documento.length > 20) {
      showToast(noBrasil ? t.fillDocument : t.fillDocumentOther, 'error')
      return
    }
    // Já existe uma análise em andamento: reenviar duplicava a fila do admin
    // e guardava mais cópias dos documentos.
    if (requestStatus === 'pending') return
    if (!docFront || !docBack || !selfie) {
      showToast(t.attach3Files, 'error')
      return
    }
    
    setUploading(true)
    const enviados: string[] = []
    try {
      const supabase = getSupabase()
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error(t.notAuthenticated)

      // Grava o PATH, não uma URL. O bucket é privado de propósito — documento
      // de identidade e selfie não podem ficar acessíveis por URL adivinhável.
      // O painel admin pede uma URL assinada de vida curta em /api/admin/kyc-url.
      //
      // Antes isto usava o bucket 'kyc-documents' e guardava getPublicUrl(),
      // que num bucket privado sempre responde 403: nenhum documento chegava a
      // ser visível para o admin. O bucket correto é 'kyc-docs', o mesmo que o
      // fluxo do ProfileTab já utilizava.
      const uploadFile = async (file: File, suffix: string) => {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
        const path = `${session.user.id}/${Date.now()}_${suffix}.${ext}`
        // BUG CORRIGIDO: faltava cacheControl — caía no default de ~1h do
        // Supabase Storage, diferente dos demais uploads do projeto (1 ano).
        // Sem risco de privacidade: o objeto só é lido via signed URL de
        // curta duração gerada por um admin autorizado (/api/admin/kyc-url),
        // nunca por URL pública — cachear os bytes imutáveis por mais tempo
        // não muda quem consegue acessá-los.
        const { error } = await supabase.storage.from('kyc-docs').upload(path, file, { cacheControl: '31536000', upsert: false })
        if (error) throw error
        return path
      }

      // Se o 2º/3º envio ou o registro falhar, os arquivos que já subiram
      // são apagados (ver catch) — não ficam documentos de identidade órfãos.
      const frontPath = await uploadFile(docFront, 'front'); enviados.push(frontPath)
      const backPath = await uploadFile(docBack, 'back'); enviados.push(backPath)
      const selfiePath = await uploadFile(selfie, 'selfie'); enviados.push(selfiePath)

      const { error } = await supabase.from('verification_requests').insert({
        user_id: session.user.id,
        document_front: frontPath,
        document_back: backPath,
        selfie: selfiePath,
        status: 'pending',
        cpf_cnpj: documento,
        type: docType,
      })

      if (error) throw error

      showToast(t.sendSuccess, 'success')
      setRequestStatus('pending')
      setShowManual(false)
    } catch (err) {
      console.error('Erro ao enviar documentos de verificação:', err)
      if (enviados.length > 0) {
        try { await getSupabase().storage.from('kyc-docs').remove(enviados) } catch { /* melhor esforço */ }
      }
      showToast(t.sendError, 'error')
    } finally {
      setUploading(false)
    }
  }

  // O cabeçalho do site é fixo: sem este recuo ele cobria o título.
  const recuoTopo = 'calc(var(--header-h) + 2rem)'

  if (loading) {
    return <div style={{ padding: `${recuoTopo} 1rem 3rem`, textAlign: 'center' }}>{t.loadingData}</div>
  }

  if (loadError) {
    return (
      <div style={{ padding: `${recuoTopo} 1rem 3rem`, textAlign: 'center' }}>
        <p style={{ color: '#b91c1c', marginBottom: '16px' }}>{t.loadError}</p>
        <button
          onClick={() => checkUser()}
          style={{ background: '#0f172a', color: 'white', border: 'none', padding: '10px 24px', borderRadius: '8px', fontWeight: 600, cursor: 'pointer' }}
        >
          {t.retry}
        </button>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: '832px', margin: '0 auto', padding: `${recuoTopo} 1rem 3rem`, fontFamily: 'Inter, sans-serif' }}>
      <h1 style={{ fontSize: 'clamp(1.5rem, 6vw, 2rem)', lineHeight: 1.2, marginBottom: '8px' }}>{t.title}</h1>
      <p style={{ color: '#64748b', marginBottom: '32px' }}>
        {t.subtitle}
      </p>

      {user?.verified ? (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '32px', borderRadius: '12px', textAlign: 'center' }}>
          <div style={{ width: '64px', height: '64px', background: '#22c55e', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
          </div>
          <h2 style={{ color: '#166534', margin: '0 0 8px 0' }}>{t.verifiedTitle}</h2>
          <p style={{ color: '#15803d', margin: 0 }}>{t.verifiedDesc}</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '24px', overflowWrap: 'anywhere' }}>
          {/* Opção 1: Gov.br */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', padding: '24px', borderRadius: '12px' }}>
            <div>
              <h3 style={{ margin: '0 0 8px 0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 8px' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                Gov.br <span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#64748b' }}>{t.govbrSoon}</span>
              </h3>
              <p style={{ color: '#64748b', margin: 0, fontSize: '0.95rem' }}>
                {t.govbrDesc}
              </p>
            </div>
          </div>

          {/* Opção 2: Manual */}
          <div id="verificacao-manual-card" style={{ background: 'white', border: '1px solid #e2e8f0', padding: '24px', borderRadius: '12px', scrollMarginTop: '90px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between', marginBottom: showManual ? '20px' : '0' }}>
              <div style={{ flex: '1 1 min(100%, 260px)' }}>
                <h3 style={{ margin: '0 0 8px 0', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 8px' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                  {t.manualTitle}
                </h3>
                <p style={{ color: '#64748b', margin: 0, fontSize: '0.95rem' }}>
                  {t.manualDesc}
                </p>
              </div>
              {requestStatus !== 'pending' && <button
                onClick={() => setShowManual(!showManual)}
                style={{ background: 'transparent', color: '#1e293b', border: '1px solid #cbd5e1', padding: '12px 24px', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
              >
                {showManual ? t.collapse : t.attach}
              </button>}
            </div>

            {requestStatus === 'pending' && !showManual && (
              <div style={{ marginTop: '16px', background: '#fffbeb', padding: '12px 16px', borderRadius: '8px', color: '#b45309', fontWeight: 500, fontSize: '0.9rem' }}>
                {t.pendingReview}
              </div>
            )}
            {requestStatus === 'rejected' && !showManual && (
              <div style={{ marginTop: '16px', background: '#fef2f2', padding: '12px 16px', borderRadius: '8px', color: '#b91c1c', fontWeight: 500, fontSize: '0.9rem' }}>
                {t.rejected}
                {rejectReason && <div style={{ marginTop: 6, fontWeight: 400 }}>{rejectReason}</div>}
              </div>
            )}

            {showManual && (
              <form onSubmit={handleManualSubmit} style={{ borderTop: '1px solid #e2e8f0', paddingTop: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* CPF / CNPJ */}
                <div>
                  <label htmlFor="kyc-documento" style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, marginBottom: '6px' }}>
                    {noBrasil ? t.docLabel : t.docLabelOther} <span style={{ color: '#ef4444' }}>*</span>
                  </label>
                  <input id="kyc-documento"
                    type="text"
                    placeholder={noBrasil ? t.docPh : t.docPhOther}
                    value={cpfCnpj}
                    onChange={e => setCpfCnpj(e.target.value)}
                    maxLength={18}
                    style={{ display: 'block', width: '100%', padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.95rem', boxSizing: 'border-box' }}
                  />
                  {noBrasil && cpfCnpj.replace(/\D/g, '').length > 0 && (
                    <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                      {t.typeDetected}<strong>{docType === 'pessoa_fisica' ? t.pessoaFisica : t.pessoaJuridica}</strong>
                    </p>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '16px' }}>
                  <div>
                    <label htmlFor="kyc-frente" style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, marginBottom: '6px' }}>{t.docFront}</label>
                    <input id="kyc-frente" type="file" accept="image/*" onChange={e => escolher(e.target, setDocFront)} style={{ display: 'block', width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                  </div>
                  <div>
                    <label htmlFor="kyc-verso" style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, marginBottom: '6px' }}>{t.docBack}</label>
                    <input id="kyc-verso" type="file" accept="image/*" onChange={e => escolher(e.target, setDocBack)} style={{ display: 'block', width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                  </div>
                </div>
                <div>
                  <label htmlFor="kyc-selfie" style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, marginBottom: '6px' }}>{t.selfieLabel}</label>
                  {/* BUG CORRIGIDO (achado de usabilidade): accept="image/*,capture=camera"
                      é sintaxe inválida — capture é um atributo próprio do
                      <input>, não um valor dentro de accept. Só a selfie
                      ganha capture="user" (abre a câmera frontal direto);
                      documentos frente/verso continuam sem capture. */}
                  <input id="kyc-selfie" type="file" accept="image/*" capture="user" onChange={e => escolher(e.target, setSelfie)} style={{ display: 'block', width: '100%', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                </div>

                <button
                  type="submit"
                  disabled={uploading || (!docFront || !docBack || !selfie)}
                  style={{ background: '#0f172a', color: 'white', border: 'none', padding: '14px', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', marginTop: '8px', opacity: uploading || (!docFront || !docBack || !selfie) ? 0.5 : 1 }}
                >
                  {uploading ? t.sending : t.submit}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
