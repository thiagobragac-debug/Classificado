import { semConexao, TEXTO_SEM_CONEXAO } from '@/lib/sem-conexao'
import React, { useEffect, useState, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { signupWithEmail } from '@/lib/supabase'
import { documentoValido } from '@/lib/contas/documento'
import { destinoDepoisDoLogin } from '@/lib/seguranca/safe-redirect'
import { useLang } from '@/lib/idioma/lang-context'
import { TurnstileWidget } from '@/components/TurnstileWidget'
import { reenviarFormulario, useVerificacao } from '@/components/useVerificacao'
import { BotaoGoogle } from './BotaoGoogle'

// Cidade/UF a partir do CEP, para o perfil não nascer sem localização. Qualquer
// falha devolve vazio: o cadastro nunca depende do ViaCEP.
async function enderecoDoCep(cep: string): Promise<Record<string, string>> {
  const digitos = cep.replace(/\D/g, '')
  if (digitos.length !== 8) return {}
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digitos}/json/`, { signal: AbortSignal.timeout(4000) })
    const d = await res.json()
    if (!res.ok || d.erro) return {}
    return Object.fromEntries(
      Object.entries({ city: d.localidade, state: d.uf, street: d.logradouro, neighborhood: d.bairro })
        .filter((par): par is [string, string] => typeof par[1] === 'string' && par[1] !== '')
    )
  } catch {
    return {}
  }
}

// Mesmos valores do perfil (ProfileTab).
const PAISES = [
  { id: 'BR', pt: 'Brasil', es: 'Brasil' },
  { id: 'AR', pt: 'Argentina', es: 'Argentina' },
  { id: 'PY', pt: 'Paraguai', es: 'Paraguay' },
  { id: 'UY', pt: 'Uruguai', es: 'Uruguay' },
  { id: 'BO', pt: 'Bolívia', es: 'Bolivia' },
] as const

interface RegisterFormProps {
  rascunho?: RascunhoCadastro
  aoDigitar?: (valores: RascunhoCadastro) => void
  onSetAlert: (msg: string, type: 'success' | 'error') => void
  onSuccess: (email: string) => void
}

// Mensagens de toast/resultado de submissão e aria-labels exclusivos deste
// formulário — padrão local de TRANSLATIONS (os labels de campo já usam o
// dicionário global I18N via t(), isso aqui cobre só o que faltava).
const TRANSLATIONS = {
  pt: {
    porQue: 'Pedimos o CPF ou CNPJ para identificar quem usa o site e o CEP para preencher sua cidade. O documento não aparece para outras pessoas.',
    porQueOutro: 'Pedimos o documento para identificar quem usa o site. Ele não aparece para outras pessoas.',
    senhaDepois: 'Você não cria a senha agora: enviamos um link para o seu e-mail e a senha é criada por ele.',
    country: 'País',
    docOther: 'Documento (CUIT, RUC, RUT ou CI)',
    docOtherPh: 'Número do documento',
    zipOther: 'Código postal (opcional)',
    createError: 'Não foi possível criar a conta. Verifique os dados e tente novamente.',
    termsPre: 'Li e aceito os',
    terms: 'Termos de Uso',
    termsAnd: 'e a',
    privacy: 'Política de Privacidade',
    termsError: 'Para criar a conta, é preciso aceitar os Termos e a Política de Privacidade.',
  },
  es: {
    porQue: 'Pedimos el CPF o CNPJ para identificar a quien usa el sitio y el CEP para completar tu ciudad. El documento no aparece para otras personas.',
    porQueOutro: 'Pedimos el documento para identificar a quien usa el sitio. No aparece para otras personas.',
    senhaDepois: 'No creas la contraseña ahora: te enviamos un enlace a tu correo y la contraseña se crea desde ahí.',
    country: 'País',
    docOther: 'Documento (CUIT, RUC, RUT o CI)',
    docOtherPh: 'Número de documento',
    zipOther: 'Código postal (opcional)',
    createError: 'No fue posible crear la cuenta. Verifica los datos e intenta de nuevo.',
    termsPre: 'Leí y acepto los',
    terms: 'Términos de Uso',
    termsAnd: 'y la',
    privacy: 'Política de Privacidad',
    termsError: 'Para crear la cuenta, debes aceptar los Términos y la Política de Privacidad.',
  },
} as const

export type RascunhoCadastro = Partial<Record<'name' | 'displayName' | 'doc' | 'phone' | 'cep' | 'email', string>> & { country?: 'BR' | 'AR' | 'PY' | 'UY' | 'BO'; terms?: boolean }

export function RegisterForm({ onSetAlert, onSuccess, rascunho, aoDigitar }: RegisterFormProps) {
  const { t, lang } = useLang()
  const searchParams = useSearchParams()
  const tr = TRANSLATIONS[lang]
  const [loading, setLoading] = useState(false)
  const verificacao = useVerificacao(lang, onSetAlert)

  const registerSchema = useMemo(() => z.object({
    name: z.string().trim().min(3, t('err_name')),
    displayName: z.string().trim().min(2, t('err_display')),
    country: z.enum(['BR', 'AR', 'PY', 'UY', 'BO']),
    doc: z.string().max(20, t('err_doc')),
    // Conta dígitos: "+598 9..." do Uruguai e do Paraguai tem menos que o do Brasil.
    phone: z.string().refine(v => { const n = v.replace(/\D/g, '').length; return n >= 8 && n <= 15 }, t('err_phone')),
    cep: z.string().max(12, t('err_cep')),
    email: z.string().email(t('err_email')),
    terms: z.boolean().refine(Boolean, tr.termsError),
  }).superRefine((d, ctx) => {
    // Exigir CPF e CEP de todos impedia o cadastro de argentinos, paraguaios e uruguaios.
    const doc = d.doc.trim()
    const docOk = d.country === 'BR' ? documentoValido(doc) : /^[A-Za-z0-9.\-/ ]+$/.test(doc) && doc.replace(/[^A-Za-z0-9]/g, '').length >= 5
    if (!docOk) ctx.addIssue({ code: 'custom', path: ['doc'], message: t('err_doc') })
    const digitosFone = d.phone.replace(/\D/g, '').length
    if (d.country === 'BR' && digitosFone < 10) ctx.addIssue({ code: 'custom', path: ['phone'], message: t('err_phone') })
    if (d.country === 'BR' && d.cep.replace(/\D/g, '').length !== 8) ctx.addIssue({ code: 'custom', path: ['cep'], message: t('err_cep') })
  }), [t, tr])

  type RegisterData = z.infer<typeof registerSchema>

  const { register, handleSubmit, watch, formState: { errors } } = useForm<RegisterData>({
    resolver: zodResolver(registerSchema),
    defaultValues: { country: 'BR', terms: false, ...rascunho },
  })
  useEffect(() => {
    if (!aoDigitar) return
    const inscricao = watch(valores => aoDigitar(valores))
    return () => inscricao.unsubscribe()
  }, [watch, aoDigitar])
  const noBrasil = watch('country') === 'BR'

  const onSubmit = async (data: RegisterData, e?: React.BaseSyntheticEvent) => {
    const form = e?.target as HTMLFormElement | undefined
    if (!verificacao.pronta(() => reenviarFormulario(form))) return
    onSetAlert('', 'success')
    setLoading(true)
    try {
      const perfil: Record<string, string> = {
        display_name: data.displayName,
        phone_whatsapp: data.phone,
        country: data.country,
        ...(data.cep.trim() ? { zip_code: data.cep.trim() } : {}),
        ...(data.country === 'BR' ? await enderecoDoCep(data.cep) : {}),
        document_number: data.country === 'BR' ? data.doc.replace(/\D/g, '') : data.doc.trim(),
      }

      // A resposta é a mesma quando o e-mail já tem conta, de propósito: a pessoa
      // fica sabendo pelo próprio e-mail.
      await signupWithEmail({ email: data.email, name: data.name, perfil, captchaToken: verificacao.token(), lang, destino: destinoDepoisDoLogin(searchParams) })
      onSuccess(data.email)
    } catch (err) {
      // Qualquer erro do Supabase vazava cru em inglês na UI — corrigido usando sempre a tradução
      // local.
      //
      // A mensagem "este e-mail já está cadastrado" era um oráculo de enumeração de usuário — permitia
      // testar uma lista de e-mails contra o cadastro e descobrir quais já têm conta na plataforma
      // (útil para phishing direcionado). Login e reset de senha já usam mensagem genérica; cadastro
      // agora segue o mesmo padrão.
      console.error('[Register] Erro ao criar conta:', (err as Error).message)
      onSetAlert(semConexao(err) ? TEXTO_SEM_CONEXAO[lang] : tr.createError, 'error')
    } finally {
      setLoading(false)
      verificacao.renovar()
    }
  }

  return (
    <>
    <BotaoGoogle onSetAlert={onSetAlert} aoComecar={verificacao.cancelar} />
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <div className="form-group">
        <label htmlFor="reg-name" className="form-label">{t('auth_name')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
          <input 
            id="reg-name"
            autoComplete="name"
            type="text" 
            className={`form-input ${errors.name ? 'is-invalid' : ''}`} 
            placeholder={t('auth_name_ph')}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "reg-name-error" : undefined}
            {...register('name')} maxLength={120}
          />
        </div>
        {errors.name && <span id="reg-name-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.name.message}</span>}
      </div>

      <div className="form-group">
        <label htmlFor="reg-display" className="form-label">{t('auth_display')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
          <input 
            id="reg-display"
            type="text" 
            className={`form-input ${errors.displayName ? 'is-invalid' : ''}`} 
            placeholder={t('auth_display_ph')}
            aria-invalid={!!errors.displayName}
            aria-describedby={errors.displayName ? "reg-display-error" : undefined}
            {...register('displayName')} maxLength={120}
          />
        </div>
        {errors.displayName && <span id="reg-display-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.displayName.message}</span>}
      </div>

      <div className="form-group">
        <label htmlFor="reg-country" className="form-label">{tr.country}</label>
        <select id="reg-country" className="form-input" {...register('country')}>
          {PAISES.map(p => <option key={p.id} value={p.id}>{p[lang]}</option>)}
        </select>
        <p style={{ fontSize: '0.82rem', lineHeight: 1.45, color: 'var(--clr-text-muted)', margin: '0.6rem 0 0' }}>{noBrasil ? tr.porQue : tr.porQueOutro}</p>
      </div>

      <div className="form-group">
        <label htmlFor="reg-doc" className="form-label">{noBrasil ? 'CPF / CNPJ' : tr.docOther}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2" ry="2"></rect><circle cx="8" cy="11" r="2"></circle><path d="M5 16c.6-1.6 5.4-1.6 6 0"></path><line x1="14" y1="10" x2="19" y2="10"></line><line x1="14" y1="14" x2="18" y2="14"></line></svg>
          <input 
            id="reg-doc"
            type="text" 
            className={`form-input ${errors.doc ? 'is-invalid' : ''}`} 
            placeholder={noBrasil ? '000.000.000-00' : tr.docOtherPh}
            maxLength={20}
            aria-invalid={!!errors.doc}
            aria-describedby={errors.doc ? "reg-doc-error reg-doc-hint" : "reg-doc-hint"}
            {...register('doc')}
          />
        </div>
        {/* Este hint repetia EXATAMENTE o mesmo texto do placeholder já visível dentro do campo —
            redundância visual ("muito embolado"), ainda mais com 3 desses empilhados
            (doc/telefone/cep). sr-only preserva o valor de acessibilidade (aria-describedby aponta
            pra cá; placeholder some ao digitar e nem todo leitor de tela anuncia esse atributo) sem
            duplicar o texto na tela pra quem enxerga. */}
        <small id="reg-doc-hint" className="sr-only">{noBrasil ? '000.000.000-00' : tr.docOtherPh}</small>
        {errors.doc && <span id="reg-doc-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.doc.message}</span>}
      </div>

      <div className="form-group">
        <label htmlFor="reg-phone" className="form-label">{t('auth_phone')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>
          <input 
            id="reg-phone"
            autoComplete="tel"
            type="tel" 
            className={`form-input ${errors.phone ? 'is-invalid' : ''}`} 
            placeholder={t('auth_phone_ph')}
            aria-invalid={!!errors.phone}
            aria-describedby={errors.phone ? "reg-phone-error reg-phone-hint" : "reg-phone-hint"}
            {...register('phone')}
          />
        </div>
        <small id="reg-phone-hint" className="sr-only">{t('auth_phone_ph')}</small>
        {errors.phone && <span id="reg-phone-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.phone.message}</span>}
      </div>

      <div className="form-group">
        <label htmlFor="reg-cep" className="form-label">{noBrasil ? 'CEP' : tr.zipOther}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
          <input 
            id="reg-cep"
            autoComplete="postal-code"
            type="text" 
            inputMode={noBrasil ? 'numeric' : undefined}
            className={`form-input ${errors.cep ? 'is-invalid' : ''}`} 
            placeholder={noBrasil ? '00000-000' : ''}
            aria-invalid={!!errors.cep}
            aria-describedby={errors.cep ? "reg-cep-error reg-cep-hint" : "reg-cep-hint"}
            {...register('cep')}
          />
        </div>
        <small id="reg-cep-hint" className="sr-only">{noBrasil ? '00000-000' : tr.zipOther}</small>
        {errors.cep && <span id="reg-cep-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.cep.message}</span>}
      </div>

      <div className="form-group">
        <label htmlFor="reg-email" className="form-label">{t('auth_email')}</label>
        <div className="input-with-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
          <input 
            id="reg-email"
            autoComplete="email"
            type="email" 
            className={`form-input ${errors.email ? 'is-invalid' : ''}`} 
            placeholder={t('auth_email_ph')}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "reg-email-error" : undefined}
            {...register('email')} 
          />
        </div>
        {errors.email && <span id="reg-email-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.email.message}</span>}
      </div>

      <div className="form-group">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', fontSize: '0.88rem', lineHeight: 1.45, marginTop: '1rem' }}>
          <input
            id="reg-terms"
            type="checkbox"
            style={{ width: 20, height: 20, flexShrink: 0, marginTop: 1 }}
            aria-invalid={!!errors.terms}
            aria-describedby={errors.terms ? "reg-terms-error" : undefined}
            {...register('terms')}
          />
          <label htmlFor="reg-terms">
            {tr.termsPre} <a href="/institucional?page=termos" target="_blank" rel="noopener" style={{ textDecoration: 'underline' }}>{tr.terms}</a> {tr.termsAnd} <a href="/institucional?page=privacidade" target="_blank" rel="noopener" style={{ textDecoration: 'underline' }}>{tr.privacy}</a>.
          </label>
        </div>
        {errors.terms && <span id="reg-terms-error" role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginTop: '0.2rem', display: 'block' }}>{errors.terms.message}</span>}
      </div>

      <p style={{ fontSize: '0.88rem', lineHeight: 1.45, color: 'var(--clr-text-muted)', margin: '0 0 1rem' }}>{tr.senhaDepois}</p>

      <TurnstileWidget key={verificacao.chave} {...verificacao.widget} />

      <button type="submit" className="btn btn--primary btn--lg" style={{ width: '100%', justifyContent: 'center', marginTop: '1.5rem' }} disabled={loading || verificacao.verificando}>
        {loading ? t('auth_register_ing') : verificacao.verificando ? t('auth_verificando') : t('auth_register_btn')}
      </button>
    </form>
    </>
  )
}
